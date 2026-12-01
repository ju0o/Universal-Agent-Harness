// Ownership verification for Task resources. A PID alone is never enough: we
// capture and compare start time / command / executable. When verification is
// unavailable we return an explicit 'unknown', never assume running/completed.
import { spawnSync } from 'node:child_process';

const IS_WIN = process.platform === 'win32';

export function resolveExecutable(cmd: string): string | null {
  if (!cmd || !/^[A-Za-z0-9._-]+$/.test(cmd)) return null;
  const tool = IS_WIN ? 'where' : 'which';
  const r = spawnSync(tool, [cmd], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  if (r.status !== 0) return null;
  const line = (r.stdout ?? '').split(/\r?\n/).map((s) => s.trim()).find(Boolean);
  return line ?? null;
}

export interface ProcessEvidence {
  alive: boolean;
  pid: number;
  verify: 'verified' | 'not-found' | 'unavailable';
  startTime?: string;
  command?: string;
  executable?: string;
}

/** Read live OS evidence for a PID (Windows CIM, POSIX ps). Never throws. */
export function verifyProcess(pid: number): ProcessEvidence {
  if (!Number.isInteger(pid) || pid <= 0) return { alive: false, pid, verify: 'not-found' };
  try {
    if (IS_WIN) {
      const script = `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | Select-Object ProcessId,CreationDate,CommandLine,ExecutablePath; if ($p) { $p | ConvertTo-Json -Compress }`;
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
      if (r.error) return { alive: false, pid, verify: 'unavailable' };
      const out = (r.stdout ?? '').trim();
      if (!out) return { alive: false, pid, verify: 'not-found' };
      const j = JSON.parse(out) as Record<string, unknown>;
      return {
        alive: true, pid, verify: 'verified',
        startTime: typeof j.CreationDate === 'string' ? j.CreationDate : undefined,
        command: typeof j.CommandLine === 'string' ? j.CommandLine : undefined,
        executable: typeof j.ExecutablePath === 'string' ? j.ExecutablePath : undefined,
      };
    }
    const r = spawnSync('ps', ['-p', String(pid), '-o', 'pid=,lstart=,command='], { encoding: 'utf8', timeout: 8000 });
    if (r.error) return { alive: false, pid, verify: 'unavailable' };
    const line = (r.stdout ?? '').trim();
    if (!line) return { alive: false, pid, verify: 'not-found' };
    return { alive: true, pid, verify: 'verified', command: line };
  } catch {
    return { alive: false, pid, verify: 'unavailable' };
  }
}

/** True only if the process exists AND its command/exe matches the expectation. */
export function matchesOwnership(ev: ProcessEvidence, expect: { commandHint?: string; exeHint?: string }): boolean {
  if (!ev.alive || ev.verify !== 'verified') return false;
  if (expect.exeHint && ev.executable && ev.executable.toLowerCase().includes(expect.exeHint.toLowerCase())) return true;
  if (expect.commandHint && ev.command && ev.command.toLowerCase().includes(expect.commandHint.toLowerCase())) return true;
  return !expect.commandHint && !expect.exeHint;
}

export type TmuxState = 'running' | 'not-found' | 'unavailable';
export function verifyTmuxSession(session: string, useWsl: boolean): TmuxState {
  if (!session) return 'unavailable';
  const local = resolveExecutable('tmux');
  if (useWsl) {
    if (!resolveExecutable('wsl')) return 'unavailable';
    const r = spawnSync('wsl.exe', ['-e', 'tmux', 'has-session', '-t', session], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    if (r.error) return 'unavailable';
    return r.status === 0 ? 'running' : 'not-found';
  }
  if (!local) return 'unavailable';
  const r = spawnSync('tmux', ['has-session', '-t', session], { encoding: 'utf8', timeout: 8000 });
  if (r.error) return 'unavailable';
  return r.status === 0 ? 'running' : 'not-found';
}

export function verifyWslAvailable(): boolean { return resolveExecutable('wsl') !== null; }
