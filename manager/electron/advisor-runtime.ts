import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AdvisorCheck } from './advisor.js';

export interface AdvisorRuntimeResult { stdout: string; stderr: string }
export type AdvisorRuntimeState = { mode: 'direct'; cliPath: string; note: string } | { mode: 'manual'; reason: string };

const ADVISOR_TIMEOUT_MS = 90_000;
const OUTPUT_LIMIT = 2 * 1024 * 1024;
const activeRuns = new Map<string, ChildProcess>();
/** Run ids cancelled before or during preflight. Checked before each stage so a
 * cancelled run never starts a new model execution. Entries are removed when
 * the owning run settles. */
const cancelledRuns = new Set<string>();
function baseRunId(id: string) { return id.split(':')[0]; }

function quoteCmdArg(value: string) { return `"${value.replace(/"/g, '""')}"`; }
function commandFor(cliPath: string, args: string[]) {
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(cliPath)) {
    const commandLine = [cliPath, ...args].map(quoteCmdArg).join(' ');
    return { command: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${commandLine}"`] };
  }
  return { command: cliPath, args };
}

function runCaptured(input: { id: string; command: string; args: string[]; cwd: string; timeoutMs: number; stdin?: string; env?: NodeJS.ProcessEnv }): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const invocation = commandFor(input.command, input.args);
    const child = spawn(invocation.command, invocation.args, { cwd: input.cwd, windowsHide: true, env: { ...process.env, ...input.env }, stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    activeRuns.set(input.id, child);
    let stdout = '';
    let stderr = '';
    let failed: Error | undefined;
    const finish = (status: number | null) => {
      clearTimeout(timer);
      activeRuns.delete(input.id);
      if (failed) reject(failed); else resolve({ status, stdout, stderr });
    };
    const timer = setTimeout(() => { failed = new Error('advisor-command-timeout'); void cancelAdvisorRun(input.id); }, input.timeoutMs);
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
      if (stdout.length > OUTPUT_LIMIT && !failed) { failed = new Error('advisor-output-too-large'); void cancelAdvisorRun(input.id); }
    });
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
      if (stderr.length > OUTPUT_LIMIT && !failed) { failed = new Error('advisor-output-too-large'); void cancelAdvisorRun(input.id); }
    });
    child.once('error', (error) => { failed = new Error(`advisor-command-start-failed:${error.message.slice(0, 80)}`); finish(null); });
    child.once('close', (code) => finish(code));
    child.stdin?.end(input.stdin ?? '', 'utf8');
  });
}

function authIsClaudeSubscription(output: string, status: number | null) {
  if (status !== 0 || /not logged in|loggedIn\s*[:=]\s*false|"loggedIn"\s*:\s*false/i.test(output)) return false;
  try {
    const value = JSON.parse(output) as Record<string, unknown>;
    return value.loggedIn === true && value.authMethod === 'claude.ai';
  } catch { return /logged in to claude\.ai/i.test(output) && !/not logged|expired|unauthenticated/i.test(output); }
}

export function claudeAdvisorArgs(_check: AdvisorCheck, model: string | null = null): string[] {
  // Verified against installed claude 2.1.332 --help: -p, --restricted,
  // --safe-mode, --strict-mcp-config, --disallowedTools, --permission-prompts,
  // --no-session-persistence and --output-format json are supported.
  // --max-turns is not offered by this version, so turn count is bounded by
  // tool denial + prompt size instead of an unsupported flag.
  // --bare is intentionally not used: it forces API-key auth and would not
  // reuse the existing claude.ai subscription login.
  return ['-p', '--restricted', '--safe-mode', '--strict-mcp-config', '--tools', '', '--disallowedTools', '*', '--permission-prompts', 'none', '--no-session-persistence', '--output-format', 'json', ...(model ? ['--model', model] : [])];
}

export function cancelAdvisorRun(runId: string): boolean {
  const base = baseRunId(String(runId).slice(0, 100));
  if (base) cancelledRuns.add(base);
  const matches = [...activeRuns.entries()].filter(([id]) => id === base || id.startsWith(`${base}:`));
  let cancelled = false;
  for (const [, child] of matches) {
    if (!child.pid) continue;
    if (process.platform === 'win32') {
      // The PID is a child created for this explicit Advisor request only.
      const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      killer.unref();
      cancelled = true;
    } else cancelled = child.kill('SIGTERM') || cancelled;
  }
  return cancelled;
}

export function claudeAdvisorGate(input: {
  targetId: string; cliPath: string | null; programFiles?: string; programFilesX86?: string;
  managedPolicyPresent?: boolean; registryPolicyPresent?: boolean; providerOverride?: boolean;
}): AdvisorRuntimeState {
  if (process.platform !== 'win32' || input.targetId !== 'windows-native') return { mode: 'manual', reason: '직접 실행은 현재 Windows Native Claude Code 환경만 지원합니다. 선택한 환경에서 자동 전환하지 않습니다.' };
  if (!input.cliPath) return { mode: 'manual', reason: 'Claude Code 실행 파일 경로를 찾지 못했습니다.' };
  const routes = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX'];
  if (input.providerOverride || routes.some((key) => !!process.env[key])) return { mode: 'manual', reason: '현재 프로세스에 다른 API 또는 공급자 경로 설정이 있어 기존 구독 인증 사용을 확정할 수 없습니다.' };
  const roots = [input.programFiles, input.programFilesX86].filter((value): value is string => !!value);
  const filePolicy = roots.some((root) => existsSync(join(root, 'ClaudeCode', 'managed-settings.json')) || existsSync(join(root, 'ClaudeCode', 'managed-settings.d')));
  if (filePolicy || input.managedPolicyPresent || input.registryPolicyPresent) return { mode: 'manual', reason: '기기 관리 정책이 발견됐습니다. Safe mode에서도 정책 Hook이 실행될 수 있어 직접 점검을 보류합니다.' };
  return { mode: 'direct', cliPath: input.cliPath, note: '기존 claude.ai 인증을 그대로 사용합니다. 관리 정책과 공급자 경로를 확인하고, 모호하면 자동 실행을 중단합니다.' };
}

async function registrySettingsPresent(id: string, hive: 'HKLM' | 'HKCU', cwd: string): Promise<boolean | null> {
  const path = `${hive}\\SOFTWARE\\Policies\\ClaudeCode`;
  try {
    // reg.exe writes system messages in the console code page (CP949 here), so
    // UTF-8 decoding garbles them. Decode both ways before matching.
    const result = spawnSync('reg.exe', ['query', path, '/v', 'Settings'], { encoding: 'buffer', timeout: 4_000, windowsHide: true, cwd });
    if (result.status === 0) return true;
    const raw = Buffer.concat([result.stdout ?? Buffer.alloc(0), result.stderr ?? Buffer.alloc(0)]);
    const asUtf8 = raw.toString('utf8');
    let asLocal = asUtf8;
    try { asLocal = new TextDecoder('euc-kr').decode(raw); } catch { /* keep UTF-8 text */ }
    if (/unable to find|cannot find|not found|찾을 수 없/i.test(`${asUtf8}\n${asLocal}`)) return false;
    return null;
  } catch { return null; }
}

export function claudeDoctorRemotePolicyClear(output: string): boolean {
  return /managed settings?\s*\(remote\)[^\r\n]*(?:not fetched|not available)[^\r\n]*(?:requires?\s+(?:an?\s+)?(?:enterprise|team)|subscription)/i.test(output);
}

export async function runClaudeAdvisor(input: { runId: string; targetId: string; cliPath: string | null; prompt: string; check: AdvisorCheck; model?: string | null }): Promise<AdvisorRuntimeResult> {
  const gate = claudeAdvisorGate({ targetId: input.targetId, cliPath: input.cliPath, programFiles: process.env.ProgramFiles, programFilesX86: process.env['ProgramFiles(x86)'] });
  if (gate.mode !== 'direct') throw new Error(`advisor-manual-only:${gate.reason}`);
  if (input.prompt.length > 64_000) throw new Error('advisor-payload-too-large');
  if (activeRuns.has(input.runId)) throw new Error('advisor-run-already-active');
  const tempDir = mkdtempSync(join(tmpdir(), 'harness-advisor-'));
  try {
    if (cancelledRuns.has(input.runId)) throw new Error('advisor-run-cancelled');
    const [hklm, hkcu] = await Promise.all([
      registrySettingsPresent(`${input.runId}:hklm`, 'HKLM', tempDir),
      registrySettingsPresent(`${input.runId}:hkcu`, 'HKCU', tempDir),
    ]);
    if (cancelledRuns.has(input.runId)) throw new Error('advisor-run-cancelled');
    if (hklm !== false || hkcu !== false) throw new Error('advisor-managed-policy-unknown');
    const auth = await runCaptured({ id: `${input.runId}:auth`, command: gate.cliPath, args: ['auth', 'status'], cwd: tempDir, timeoutMs: 12_000 });
    if (cancelledRuns.has(input.runId)) throw new Error('advisor-run-cancelled');
    if (!authIsClaudeSubscription(auth.stdout, auth.status)) throw new Error('advisor-auth-not-claude-ai');
    const doctor = await runCaptured({ id: `${input.runId}:doctor`, command: gate.cliPath, args: ['doctor'], cwd: tempDir, timeoutMs: 15_000 });
    if (cancelledRuns.has(input.runId)) throw new Error('advisor-run-cancelled');
    const doctorText = `${doctor.stdout}\n${doctor.stderr}`.replace(/\x1b\[[0-9;]*m/g, '');
    if (doctor.status !== 0 || !claudeDoctorRemotePolicyClear(doctorText)) throw new Error('advisor-managed-policy-unknown');

    // Safe mode disables user/project hooks, plugins, MCP and memory. The
    // preflight above also requires endpoint-managed, registry and remote
    // managed policies to be positively absent before a model request starts.
    if (cancelledRuns.has(input.runId)) throw new Error('advisor-run-cancelled');
    const result = await runCaptured({ id: input.runId, command: gate.cliPath, args: claudeAdvisorArgs(input.check, input.model ?? null), cwd: tempDir, timeoutMs: ADVISOR_TIMEOUT_MS, stdin: input.prompt });
    if (result.status !== 0) throw new Error('advisor-cli-exit-nonzero');
    return result;
  } finally {
    cancelledRuns.delete(input.runId);
    rmSync(tempDir, { recursive: true, force: true });
  }
}

// ---- Codex / OpenCode direct analysis (analysis-only, temp cwd) ----
function directCli(provider: 'codex' | 'opencode'): string | null {
  const tool = process.platform === 'win32' ? 'where.exe' : 'which';
  const probe = spawnSync(tool, [provider], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  const lines = (probe.stdout ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const exe = lines.find((line) => process.platform !== 'win32' || line.toLowerCase().endsWith('.exe'));
  if (exe) return exe;
  if (provider === 'opencode' && process.platform === 'win32') {
    for (const line of lines) {
      const native = join(line, '..', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
      if (existsSync(native)) return native;
    }
  }
  return null;
}

export const OPENCODE_ADVISOR_CONFIG = JSON.stringify({
  agent: {
    advisor: {
      description: 'read-only harness advisor',
      tools: { write: false, edit: false, bash: false, webfetch: false, patch: false },
    },
  },
});
export function externalAdvisorArgs(provider: 'codex' | 'opencode', model: string | null, prompt = ''): string[] {
  if (provider === 'codex') return ['exec', '--json', '--ignore-user-config', '--ignore-rules', '--sandbox', 'read-only', '--skip-git-repo-check', ...(model ? ['--model', model] : []), '-'];
  return ['run', '--pure', '--agent', 'advisor', '--format', 'json', ...(model ? ['--model', model] : []), prompt];
}

export function extractFinal(provider: 'codex' | 'opencode', raw: string): { text: string; inputTokens?: number; outputTokens?: number } {
  let text = '', messageId = '';
  let inputTokens: number | undefined, outputTokens: number | undefined;
  for (const line of raw.split(/\r?\n/).filter(Boolean)) {
    let event: Record<string, unknown>;
    try { event = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
    if (provider === 'codex') {
      const item = event.item as Record<string, unknown> | undefined;
      if (event.type === 'item.completed' && item?.type === 'agent_message' && typeof item.text === 'string') text = item.text;
      if (event.type === 'turn.completed') {
        const usage = event.usage as Record<string, unknown> | undefined;
        if (typeof usage?.input_tokens === 'number') inputTokens = usage.input_tokens;
        if (typeof usage?.output_tokens === 'number') outputTokens = usage.output_tokens;
      }
    } else {
      const part = event.part as Record<string, unknown> | undefined;
      if (event.type === 'text' && typeof part?.text === 'string') {
        const id = String(part.messageID ?? '');
        if (id !== messageId) { text = ''; messageId = id; }
        text += part.text;
      }
      if (event.type === 'step_finish') {
        const tokens = part?.tokens as Record<string, unknown> | undefined;
        if (typeof tokens?.input === 'number') inputTokens = tokens.input;
        if (typeof tokens?.output === 'number') outputTokens = tokens.output;
      }
    }
  }
  return { text: text.trim(), inputTokens, outputTokens };
}

export async function runExternalAdvisor(input: { runId: string; provider: 'codex' | 'opencode'; cliPath: string; prompt: string; model: string | null; accountHome?: string | null }): Promise<AdvisorRuntimeResult> {
  if (input.prompt.length > 64_000) throw new Error('advisor-payload-too-large');
  if (activeRuns.has(input.runId)) throw new Error('advisor-run-already-active');
  const tempDir = mkdtempSync(join(tmpdir(), 'harness-advisor-'));
  const env: NodeJS.ProcessEnv = {
    ...(input.provider === 'codex' && input.accountHome ? { CODEX_HOME: input.accountHome } : {}),
    ...(input.provider === 'opencode' ? { OPENCODE_CONFIG_CONTENT: OPENCODE_ADVISOR_CONFIG } : {}),
  };
  try {
    if (cancelledRuns.has(input.runId)) throw new Error('advisor-run-cancelled');
    // Fail closed on an unusable CLI before any model request.
    const version = await runCaptured({ id: `${input.runId}:version`, command: input.cliPath, args: ['--version'], cwd: tempDir, timeoutMs: 10_000, env });
    if (cancelledRuns.has(input.runId)) throw new Error('advisor-run-cancelled');
    if (version.status !== 0) throw new Error(`advisor-${input.provider}-version-failed`);
    const result = await runCaptured({ id: input.runId, command: input.cliPath, args: externalAdvisorArgs(input.provider, input.model, input.prompt), cwd: tempDir, timeoutMs: ADVISOR_TIMEOUT_MS, stdin: input.provider === 'codex' ? input.prompt : '', env });
    if (cancelledRuns.has(input.runId)) throw new Error('advisor-run-cancelled');
    if (result.status !== 0) throw new Error(`advisor-${input.provider}-exit-nonzero`);
    const parsed = extractFinal(input.provider, result.stdout);
    if (!parsed.text) throw new Error(`advisor-${input.provider}-empty-result`);
    return {
      stdout: JSON.stringify({ type: 'result', is_error: false, result: parsed.text, usage: { input_tokens: parsed.inputTokens, output_tokens: parsed.outputTokens } }),
      stderr: result.stderr,
    };
  } finally {
    cancelledRuns.delete(input.runId);
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export function advisorCli(provider: 'codex' | 'opencode'): string | null { return directCli(provider); }
