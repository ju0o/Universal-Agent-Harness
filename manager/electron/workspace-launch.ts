// Explicit Native launch: build a plan for opening a project in the user's
// existing terminal, optionally running an already-installed provider CLI.
// We do not build a terminal or an orchestration engine; we only start the
// user's own shell/CLI when they explicitly click launch.
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';

export type LaunchMode = 'terminal' | 'provider' | 'wsl-tmux';
export type LaunchProvider = 'claude' | 'codex' | 'opencode';
const PROVIDERS: ReadonlySet<string> = new Set(['claude', 'codex', 'opencode']);
const SESSION_RE = /^[A-Za-z0-9_-]{1,40}$/;

export interface LaunchRequest {
  mode: LaunchMode;
  provider?: LaunchProvider;
  codexHome?: string | null;
  session?: string | null;
}

export interface LaunchPlan {
  mode: LaunchMode;
  provider: LaunchProvider | null;
  cwd: string;
  shell: 'powershell' | 'posix';
  command: string;
  args: string[];
  env: Record<string, string>;
  note: string;
  requires?: string;
}

type Result = { ok: true; plan: LaunchPlan } | { ok: false; error: string };

/** Pure plan builder (no process spawn) so it can be unit-tested. */
export function buildLaunchPlan(input: { mode: string; provider?: string | null; codexHome?: string | null; cwd: string; platform: 'win32' | 'linux' | 'darwin'; session?: string | null }): Result {
  const cwd = (input.cwd ?? '').trim();
  if (!cwd) return { ok: false, error: 'cwd-required' };
  const mode = input.mode === 'provider' ? 'provider' : input.mode === 'terminal' ? 'terminal' : input.mode === 'wsl-tmux' ? 'wsl-tmux' : null;
  if (!mode) return { ok: false, error: 'mode-invalid' };

  if (mode === 'wsl-tmux') {
    const session = (input.session ?? '').trim();
    if (!SESSION_RE.test(session)) return { ok: false, error: 'session-invalid' };
    if (input.platform === 'win32') {
      return { ok: true, plan: { mode, provider: null, cwd, shell: 'posix', command: 'wsl.exe', args: ['-e', 'bash', '-lc', `exec tmux new-session -A -s ${session} -c '${cwd.replace(/'/g, "'\\''")}'`], env: {}, note: `WSL tmux 세션 ${session}으로 이 프로젝트를 엽니다.`, requires: 'wsl' } };
    }
    return { ok: true, plan: { mode, provider: null, cwd, shell: 'posix', command: 'tmux', args: ['new-session', '-A', '-s', session, '-c', cwd], env: {}, note: `tmux 세션 ${session}으로 이 프로젝트를 엽니다.`, requires: 'tmux' } };
  }

  let provider: LaunchProvider | null = null;
  if (mode === 'provider') {
    if (!input.provider || !PROVIDERS.has(input.provider)) return { ok: false, error: 'provider-invalid' };
    provider = input.provider as LaunchProvider;
  }
  const codexHome = input.codexHome && input.codexHome.trim() ? input.codexHome.trim() : null;
  if (codexHome && provider !== 'codex') return { ok: false, error: 'codex-home-without-codex' };

  const env: Record<string, string> = provider === 'codex' && codexHome ? { CODEX_HOME: codexHome } : {};
  const runCmd = provider ?? '';

  if (input.platform === 'win32') {
    const cmdLine = runCmd ? `Set-Location -LiteralPath '${cwd.replace(/'/g, "''")}'; ${runCmd}` : `Set-Location -LiteralPath '${cwd.replace(/'/g, "''")}'`;
    return {
      ok: true,
      plan: {
        mode, provider, cwd, shell: 'powershell', command: 'powershell.exe',
        args: ['-NoExit', '-Command', cmdLine], env, requires: 'powershell',
        note: provider ? `기존 ${provider} CLI를 이 프로젝트 폴더에서 시작합니다.` : '기존 PowerShell을 이 프로젝트 폴더에서 엽니다.',
      },
    };
  }
  const shellCmd = runCmd ? `cd '${cwd.replace(/'/g, "'\\''")}' && exec ${runCmd}` : `cd '${cwd.replace(/'/g, "'\\''")}' && exec "$SHELL"`;
  return {
    ok: true,
    plan: { mode, provider, cwd, shell: 'posix', command: 'sh', args: ['-lc', shellCmd], env, requires: provider || 'sh', note: provider ? `기존 ${provider} CLI를 시작합니다.` : '기존 셸을 엽니다.' },
  };
}

export interface LaunchResult { ok: boolean; plan?: LaunchPlan; error?: string; pid?: number }

/** Spawn the planned command detached. Success means the OS actually spawned
 * the process; asynchronous ENOENT/EACCES is reported as failure, never as a
 * false "started" result. */
export function runLaunchPlan(plan: LaunchPlan): Promise<LaunchResult> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (r: LaunchResult) => { if (!settled) { settled = true; resolve(r); } };
    let child: ReturnType<typeof spawn>;
    try {
      const hostCwd = process.platform === 'win32' && plan.shell === 'posix' ? process.cwd() : plan.cwd;
      if (!(process.platform === 'win32' && plan.shell === 'posix')) {
        const stat = statSync(plan.cwd);
        if (!stat.isDirectory()) { done({ ok: false, plan, error: 'cwd-not-directory' }); return; }
      }
      child = spawn(plan.command, plan.args, {
        cwd: hostCwd,
        env: { ...process.env, ...plan.env },
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
    } catch (e) {
      done({ ok: false, plan, error: String(e).slice(0, 200) });
      return;
    }
    // A missing/unexecutable command emits 'error' instead of throwing.
    child.once('error', (e) => done({ ok: false, plan, error: String(e).slice(0, 200) }));
    child.once('spawn', () => {
      child.unref();
      done({ ok: true, plan, pid: child.pid ?? undefined });
    });
    // Guard against an environment where neither event fires promptly.
    setTimeout(() => done({ ok: false, plan, error: 'spawn-timeout' }), 10_000).unref?.();
  });
}
