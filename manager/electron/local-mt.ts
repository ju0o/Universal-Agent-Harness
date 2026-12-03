// Local AI translation engine: install/verify/run the ONNX model entirely on
// this machine. Loaded lazily so the app runs when the engine or its optional
// runtime is not installed. Never touches user harness files.
import { app } from 'electron';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, renameSync, writeFileSync, copyFileSync, statSync, cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LOCAL_MODEL_MANIFEST, validateLocalSampleOutput, targetTokenizerFiles,
  splitMarkdownPreserving, protectInline, restoreInline, assembleSegments,
  type LocalModelManifest, type LocalStatus,
} from './engines.js';
import { commitInstall } from './install-swap.js';

const MANIFEST = LOCAL_MODEL_MANIFEST;
const IDLE_DISPOSE_MS = 90_000;
const MAX_DOCUMENT_CHARS = 8000;
const MAX_CHUNK_CHARS = 480;

/** Attribution written next to the installed model so it ships with the data. */
export const LOCAL_MODEL_NOTICE = `# Local AI model attribution

Model: teamwon/opus-mt-en-ko-onnx (ONNX INT8 export of Helsinki-NLP/opus-mt-tc-big-en-ko)
Base model: Helsinki-NLP/opus-mt-tc-big-en-ko — University of Helsinki, Language Technology Research Group
ONNX export: teamwon on Hugging Face
License: Creative Commons Attribution 4.0 International (CC-BY-4.0)
  https://creativecommons.org/licenses/by/4.0/
Source: https://huggingface.co/teamwon/opus-mt-en-ko-onnx
Base source: https://huggingface.co/Helsinki-NLP/opus-mt-tc-big-en-ko

Runtime: Transformers.js (Apache-2.0), ONNX Runtime Node (MIT).
This file is installed with the model to preserve attribution when the app redistributes the model data.
`;

function writeNotice(root: string): void {
  try { writeFileSync(join(root, 'NOTICE.md'), LOCAL_MODEL_NOTICE, 'utf8'); } catch { /* non-fatal */ }
}


interface InstalledState {
  version: string;
  installedAt: string;
  files: { path: string; sha256: string; bytes: number }[];
}

interface LocalRuntime {
  sourceTok: unknown;
  targetTok: unknown;
  model: unknown;
  disposeTimer: ReturnType<typeof setTimeout> | null;
}

let runtime: LocalRuntime | null = null;
let loading: Promise<LocalRuntime> | null = null;
let modulePromise: Promise<typeof import('@huggingface/transformers')> | null = null;
let installing: Promise<LocalStatus> | null = null;

export function localModelRoot(): string {
  return join(app.getPath('userData'), 'translation-models', 'opus-mt-en-ko');
}

function statePath(root = localModelRoot()): string {
  return join(root, 'installed.json');
}

export function readLocalState(): InstalledState | null {
  try {
    const raw = JSON.parse(readFileSync(statePath(), 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object') return null;
    const value = raw as Record<string, unknown>;
    if (typeof value.version !== 'string') return null;
    return {
      version: value.version,
      installedAt: typeof value.installedAt === 'string' ? value.installedAt : '',
      files: Array.isArray(value.files) ? (value.files as InstalledState['files']) : [],
    };
  } catch { return null; }
}

export function localStatus(): LocalStatus {
  const state = readLocalState();
  const encoder = join(localModelRoot(), 'onnx', 'encoder_model_quantized.onnx');
  const installed = state !== null && existsSync(encoder);
  const intact = installed && installedFilesIntact(state);
  return {
    runtimeAvailable: true,
    installed,
    version: state?.version ?? null,
    versionMatches: intact && state?.version === MANIFEST.version,
    dir: localModelRoot(),
    approximateBytes: MANIFEST.approximateBytes,
    license: MANIFEST.license,
    sourceModel: MANIFEST.sourceModel,
    modelId: MANIFEST.id,
    minRamMb: MANIFEST.minRamMb,
  };
}

/** Cheap installed-tree check: every recorded file must still exist with the
 * recorded size. Full SHA-256 is verified during install; this detects deleted
 * or truncated files without hashing hundreds of MB on every status call. */
function installedFilesIntact(state: InstalledState | null): boolean {
  if (!state) return false;
  if (!state.files.length) return existsSync(join(localModelRoot(), 'onnx', 'encoder_model_quantized.onnx'));
  for (const file of state.files) {
    try { if (statSync(join(localModelRoot(), file.path)).size !== file.bytes) return false; }
    catch { return false; }
  }
  return true;
}

function sha256File(path: string): { sha256: string; bytes: number } {
  const buf = readFileSync(path);
  return { sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
}

async function downloadToFile(url: string, dest: string, expectedSha: string, expectedBytes: number): Promise<void> {
  mkdirSync(dirname(dest), { recursive: true });
  const res = await fetch(url, { signal: AbortSignal.timeout(600_000) });
  if (!res.ok || !res.body) throw new Error(`download-failed:${res.status}`);
  const hash = createHash('sha256');
  let bytes = 0;
  const out = createWriteStream(dest);
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      bytes += value.byteLength;
      hash.update(value);
      await new Promise<void>((resolve, reject) => out.write(Buffer.from(value), (err) => err ? reject(err) : resolve()));
    }
  } finally {
    await new Promise<void>((resolve) => out.end(resolve));
  }
  if (bytes !== expectedBytes) throw new Error(`size-mismatch:${bytes}/${expectedBytes}`);
  const actual = hash.digest('hex');
  if (actual !== expectedSha) throw new Error('integrity-mismatch');
}

function writeState(root: string, files: InstalledState['files']): void {
  const state: InstalledState = { version: MANIFEST.version, installedAt: new Date().toISOString(), files };
  writeFileSync(statePath(root), JSON.stringify(state, null, 2), 'utf8');
}

/** Install (or repair) the Local AI model: download + integrity + self-test
 * BEFORE activation, so a failed reinstall never touches the existing model. */
export function installLocalModel(): Promise<LocalStatus> {
  if (installing) return installing;
  installing = (async () => {
    const root = localModelRoot();
    const tmp = `${root}.tmp`;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    let testRuntime: LocalRuntime | null = null;
    try {
      const recorded: InstalledState['files'] = [];
      for (const file of MANIFEST.files) {
        const dest = join(tmp, file.path);
        await downloadToFile(file.url, dest, file.sha256, file.bytes);
        const check = sha256File(dest);
        if (check.sha256 !== file.sha256) throw new Error('integrity-mismatch');
        recorded.push({ path: file.path, sha256: check.sha256, bytes: check.bytes });
      }
      for (const entry of targetTokenizerFiles(MANIFEST)) {
        const from = join(tmp, entry.source);
        if (existsSync(from)) {
          const to = join(tmp, entry.path);
          mkdirSync(dirname(to), { recursive: true });
          copyFileSync(from, to);
        }
      }
      writeState(tmp, recorded);
      // Self-test a disposable copy. ONNX keeps Windows handles on loaded files,
      // so the activation tree itself must never be loaded by this process.
      const testDir = tmp + '-selftest';
      rmSync(testDir, { recursive: true, force: true });
      cpSync(tmp, testDir, { recursive: true });
      testRuntime = await createRuntime(testDir);
      const selfText = await translateChunkWith(testRuntime, MANIFEST.sample.input);
      const verdict = validateLocalSampleOutput(selfText, MANIFEST);
      if (!verdict.ok) throw new Error(`self-test-failed:${verdict.reason}`);
      await disposeRuntime(testRuntime);
      testRuntime = null;
      rmSync(testDir, { recursive: true, force: true });
      // Release any handles from the running install before swapping directories.
      await disposeLocalModel();
      commitInstall(tmp, root);
      writeNotice(root);
      return localStatus();
    } catch (e) {
      if (testRuntime) await disposeRuntime(testRuntime);
      rmSync(tmp + '-selftest', { recursive: true, force: true });
      rmSync(tmp, { recursive: true, force: true });
      throw e;
    }
  })();
  return installing.finally(() => { installing = null; });
}

export async function removeLocalModel(): Promise<LocalStatus> {
  await disposeLocalModel();
  rmSync(localModelRoot(), { recursive: true, force: true });
  return localStatus();
}

async function transformersModule(): Promise<typeof import('@huggingface/transformers')> {
  if (!modulePromise) modulePromise = import('@huggingface/transformers');
  return modulePromise;
}

function armIdleDispose(): void {
  if (!runtime) return;
  if (runtime.disposeTimer) clearTimeout(runtime.disposeTimer);
  runtime.disposeTimer = setTimeout(() => { void disposeLocalModel(); }, IDLE_DISPOSE_MS);
  runtime.disposeTimer.unref?.();
}

export async function disposeLocalModel(): Promise<void> {
  if (runtime?.disposeTimer) clearTimeout(runtime.disposeTimer);
  // Explicitly release ONNX sessions (native memory), not just the JS reference.
  const model = runtime?.model as { dispose?: () => Promise<unknown> | unknown } | undefined;
  if (model && typeof model.dispose === 'function') {
    try { await Promise.resolve(model.dispose()); } catch { /* already gone */ }
  }
  runtime = null;
  loading = null;
}

async function createRuntime(root: string): Promise<LocalRuntime> {
  const mod = await transformersModule();
  mod.env.allowRemoteModels = false;
  mod.env.allowLocalModels = true;
  const sourceTok = await mod.AutoTokenizer.from_pretrained(root);
  const targetTok = await mod.AutoTokenizer.from_pretrained(join(root, 'tgt'));
  const model = await mod.AutoModelForSeq2SeqLM.from_pretrained(root, { dtype: 'q8' });
  return { sourceTok, targetTok, model, disposeTimer: null };
}

async function ensureRuntime(): Promise<LocalRuntime> {
  if (runtime) { armIdleDispose(); return runtime; }
  if (loading) return loading;
  loading = (async () => {
    const next = await createRuntime(localModelRoot());
    runtime = next;
    armIdleDispose();
    return next;
  })();
  try { return await loading; } finally { loading = null; }
}

async function disposeRuntime(rt: LocalRuntime | null): Promise<void> {
  if (!rt) return;
  if (rt.disposeTimer) clearTimeout(rt.disposeTimer);
  const model = rt.model as { dispose?: () => Promise<unknown> | unknown };
  if (typeof model.dispose === 'function') {
    try { await Promise.resolve(model.dispose()); } catch { /* ignore */ }
  }
}

function cleanOutput(text: string): string {
  return text.replace(/^\s*<unk>\s*/i, '').trim();
}

async function translateChunkWith(rt: LocalRuntime, text: string): Promise<string> {
  const tok = rt.sourceTok as { (s: string): unknown };
  const target = rt.targetTok as { decode: (ids: unknown, opts?: { skip_special_tokens?: boolean }) => string };
  const model = rt.model as { generate: (input: unknown) => Promise<{ tolist: () => number[][] }> };
  const inputs = tok(text);
  const out = await model.generate({ ...(inputs as object), max_new_tokens: 256 });
  const ids = out.tolist()[0];
  return cleanOutput(target.decode(ids, { skip_special_tokens: true }));
}

async function translateChunk(text: string): Promise<string> {
  return translateChunkWith(await ensureRuntime(), text);
}

function chunkText(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const chunks: string[] = [];
  let buf = '';
  for (const line of text.split('\n')) {
    if (buf && (buf.length + line.length + 1) > max) { chunks.push(buf); buf = ''; }
    if (line.length > max) {
      if (buf) { chunks.push(buf); buf = ''; }
      for (let i = 0; i < line.length; i += max) chunks.push(line.slice(i, i + max));
      continue;
    }
    buf = buf ? `${buf}\n${line}` : line;
  }
  if (buf) chunks.push(buf);
  return chunks;
}

/**
 * Translate Markdown while preserving code fences, frontmatter, inline code,
 * link targets, and URLs. Prose is translated chunk by chunk with the Local AI
 * model; verbatim segments are passed through untouched.
 */
export async function translateDocumentLocal(content: string): Promise<{ text: string }> {
  if (content.length > MAX_DOCUMENT_CHARS) throw new Error('translation-too-large');
  const segments = splitMarkdownPreserving(content);
  const translatedProse: string[] = [];
  for (const seg of segments) {
    if (seg.kind !== 'prose') continue;
    const { protected: protectedText, values } = protectInline(seg.text);
    const parts: string[] = [];
    for (const chunk of chunkText(protectedText, MAX_CHUNK_CHARS)) {
      if (!chunk.trim()) { parts.push(chunk); continue; }
      parts.push(await translateChunk(chunk));
    }
    translatedProse.push(restoreInline(parts.join('\n'), values));
  }
  return { text: assembleSegments(segments, translatedProse) };
}

/** Run the model self-test against the manifest sample without reinstalling. */
export async function runLocalSelfTest(): Promise<{ ok: boolean; reason?: string; output?: string }> {
  try {
    const output = await translateChunk(MANIFEST.sample.input);
    const verdict = validateLocalSampleOutput(output, MANIFEST);
    return { ...verdict, output };
  } catch (e) {
    return { ok: false, reason: String(e).slice(0, 160) };
  }
}

export { MANIFEST as LOCAL_MANIFEST };
