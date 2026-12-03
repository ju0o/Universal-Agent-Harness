// Translation engine selection and Local AI model manifest.
// Pure logic only (no electron/node APIs) so it can be unit-tested directly.

export type TranslationEngine = 'local' | 'my-ai' | 'disabled';

export interface EngineSettings {
  engine: TranslationEngine;
  /** Installed Local AI model version, null when not installed. */
  localModelVersion: string | null;
}

export const DEFAULT_ENGINE_SETTINGS: EngineSettings = { engine: 'my-ai', localModelVersion: null };

export interface LocalStatus {
  runtimeAvailable: boolean;
  installed: boolean;
  version: string | null;
  versionMatches: boolean;
  dir: string;
  approximateBytes: number;
  license: string;
  sourceModel: string;
  modelId: string;
  minRamMb: number;
}

/** Coerce an arbitrary value into a supported engine. Unknown -> my-ai. */
export function coerceEngine(value: unknown): TranslationEngine {
  return value === 'local' || value === 'disabled' || value === 'my-ai' ? value : 'my-ai';
}

/** Parse persisted settings defensively; never throws on bad/corrupt input. */
export function parseEngineSettings(raw: unknown): EngineSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ENGINE_SETTINGS };
  const value = raw as Record<string, unknown>;
  return {
    engine: coerceEngine(value.engine),
    localModelVersion: typeof value.localModelVersion === 'string' && value.localModelVersion.length > 0 ? value.localModelVersion : null,
  };
}

export interface ModelFile {
  /** Path relative to the model root, forward slashes. */
  path: string;
  url: string;
  sha256: string;
  bytes: number;
}

export interface LocalModelManifest {
  id: string;
  version: string;
  license: string;
  sourceModel: string;
  approximateBytes: number;
  minRamMb: number;
  files: ModelFile[];
  /** Self-test sample used by the install flow before enabling the engine. */
  sample: { input: string; expectIncludes: string[] };
}

const HF = 'https://huggingface.co/teamwon/opus-mt-en-ko-onnx/resolve/main';

/**
 * Verified Local AI candidate. English->Korean MarianMT (opus-mt-tc-big-en-ko
 * base) exported to ONNX INT8 by teamwon. This is a sepvoc model: the source
 * tokenizer (tokenizer.json) encodes input, while the target tokenizer
 * (tokenizer_target.json, installed as tgt/tokenizer.json) must decode output.
 * Weights and tokenizer SHA-256 were verified against the published files.
 */
export const LOCAL_MODEL_MANIFEST: LocalModelManifest = {
  id: 'teamwon/opus-mt-en-ko-onnx',
  version: 'int8-2026-11-24',
  license: 'CC-BY-4.0',
  sourceModel: 'Helsinki-NLP/opus-mt-tc-big-en-ko',
  approximateBytes: 279_147_000,
  minRamMb: 1024,
  files: [
    { path: 'config.json', url: `${HF}/config.json`, sha256: '2423ee378ca2d003f3d31da8aab51e822a92d77a79d619348cb192d1fc337498', bytes: 1014 },
    { path: 'generation_config.json', url: `${HF}/generation_config.json`, sha256: '8af5f2dc6ff1a555a22fd99d92b0b85407185a01640e4a4ea638a10fd2a976c6', bytes: 288 },
    { path: 'tokenizer.json', url: `${HF}/tokenizer.json`, sha256: '3158a7f3b4e32a9d9c8b7cc4032164f6d238ea9a92d0698954734f15e85e17c2', bytes: 2397777 },
    { path: 'tokenizer_config.json', url: `${HF}/tokenizer_config.json`, sha256: 'a7d1805d36f1dce795b69cc336ec5163bc23d0b56ab3401df1998620b4218893', bytes: 847 },
    { path: 'special_tokens_map.json', url: `${HF}/special_tokens_map.json`, sha256: '5e4d1f5e759d74cb1c2fe1d165cfc62b5237aa904de759380cd6f43042eec723', bytes: 74 },
    { path: 'tgt/tokenizer.json', url: `${HF}/tokenizer_target.json`, sha256: '6d5082192897c52fe701fe73a08360f54fb5f1c8e9c0b0316bdc498801bb53cb', bytes: 2422693 },
    { path: 'onnx/encoder_model_quantized.onnx', url: `${HF}/onnx/encoder_model_quantized.onnx`, sha256: '79841796472f26a36e210dc965f58e62cc8b4971c93ff0652e0a5c3c5fff0f1f', bytes: 109793021 },
    { path: 'onnx/decoder_model_merged_quantized.onnx', url: `${HF}/onnx/decoder_model_merged_quantized.onnx`, sha256: '0662f4b3e01cd77c4c9a99670cab98615a9be470f7151aa6fbf174ed2617bb17', bytes: 168585905 },
  ],
  sample: { input: '2, 4, 6 etc. are even numbers.', expectIncludes: ['짝수'] },
};

/** Files that must be copied into the target-tokenizer folder for decoding. */
export function targetTokenizerFiles(manifest: LocalModelManifest): { path: string; source: string }[] {
  return [
    { path: 'tgt/tokenizer_config.json', source: 'tokenizer_config.json' },
    { path: 'tgt/special_tokens_map.json', source: 'special_tokens_map.json' },
  ].filter((entry) => manifest.files.some((f) => f.path === entry.source));
}

const HANGUL = /[\uAC00-\uD7A3]/;

/** Validate a Local AI self-test output: non-empty Korean with the expected key content. */
export function validateLocalSampleOutput(output: string, manifest: LocalModelManifest = LOCAL_MODEL_MANIFEST): { ok: boolean; reason?: string } {
  const text = (output ?? '').trim();
  if (!text) return { ok: false, reason: 'empty-output' };
  if (!HANGUL.test(text)) return { ok: false, reason: 'no-korean' };
  for (const token of manifest.sample.expectIncludes) {
    if (!text.includes(token)) return { ok: false, reason: `missing:${token}` };
  }
  return { ok: true };
}

/** Cache scope folded into the translation cache key per engine + model version. */
export function engineCacheScope(engine: TranslationEngine, localModelVersion: string | null): string {
  if (engine === 'local') return `local:${localModelVersion ?? 'none'}`;
  return engine;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export type Segment = { kind: 'verbatim'; text: string } | { kind: 'prose'; text: string };

/**
 * Split Markdown into verbatim segments (YAML frontmatter and fenced code
 * blocks) and prose segments. Verbatim segments must never be sent to a
 * translation model, so code, commands, and config stay byte-identical.
 */
export function splitMarkdownPreserving(content: string): Segment[] {
  const segments: Segment[] = [];
  const lines = content.split('\n');
  let i = 0;

  // Leading YAML frontmatter block (--- ... ---) stays verbatim.
  if (lines.length > 0 && lines[0].trim() === '---') {
    let end = -1;
    for (let j = 1; j < lines.length; j++) { if (lines[j].trim() === '---') { end = j; break; } }
    if (end > 0) {
      segments.push({ kind: 'verbatim', text: lines.slice(0, end + 1).join('\n') });
      i = end + 1;
    }
  }

  const flushProse = (buf: string[]) => { if (buf.length) segments.push({ kind: 'prose', text: buf.join('\n') }); };
  let proseBuf: string[] = [];
  let fence: string | null = null;
  let fenceBuf: string[] = [];
  for (; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = /^\s*(```|~~~)/.exec(line);
    if (fence === null && fenceMatch) {
      flushProse(proseBuf); proseBuf = [];
      fence = fenceMatch[1];
      fenceBuf = [line];
      continue;
    }
    if (fence !== null) {
      fenceBuf.push(line);
      if (line.trim().startsWith(fence)) {
        segments.push({ kind: 'verbatim', text: fenceBuf.join('\n') });
        fence = null; fenceBuf = [];
      }
      continue;
    }
    proseBuf.push(line);
  }
  if (fence !== null) { flushProse(proseBuf); proseBuf = []; segments.push({ kind: 'verbatim', text: fenceBuf.join('\n') }); }
  flushProse(proseBuf);
  return segments;
}

const INLINE_PATTERN = /(`[^`]*`|\]\([^)]*\)|https?:\/\/[^\s)"']+)/g;

/** Replace inline code, link targets, and URLs with sentinels so they survive translation. */
export function protectInline(text: string): { protected: string; values: string[] } {
  const values: string[] = [];
  const protectedText = text.replace(INLINE_PATTERN, (match) => {
    const token = `\u0000${values.length}\u0000`;
    values.push(match);
    return token;
  });
  return { protected: protectedText, values };
}

/** Restore sentinels produced by protectInline. Fails loudly if the model
 * dropped/altered one; silently losing code or URLs is worse than an error. */
export function restoreInline(text: string, values: string[]): string {
  const seen = new Set<number>();
  let invalid = false;
  const out = text.replace(/\u0000(\d+)\u0000/g, (_m, idx) => {
    const i = Number(idx);
    seen.add(i);
    if (!Number.isInteger(i) || i < 0 || i >= values.length) { invalid = true; return ''; }
    return values[i];
  });
  if (invalid || seen.size !== values.length) throw new Error('inline-protection-lost');
  return out;
}

/** Reassemble content from segments after translating prose segments. */
export function assembleSegments(segments: Segment[], translatedProse: string[]): string {
  let k = 0;
  return segments.map((s) => s.kind === 'verbatim' ? s.text : (translatedProse[k++] ?? s.text)).join('\n');
}
