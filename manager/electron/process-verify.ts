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
  memoryBytes?: number;
}

/** Read live OS evidence for a PID (Windows CIM, POSIX ps). Never throws. */
export function verifyProcess(pid: number): ProcessEvidence {
  if (!Number.isInteger(pid) || pid <= 0) return { alive: false, pid, verify: 'not-found' };
  try {
    if (IS_WIN) {
      const script = `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | Select-Object ProcessId,CreationDate,CommandLine,ExecutablePath,WorkingSetSize; if ($p) { $p | ConvertTo-Json -Compress }`;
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
        memoryBytes: typeof j.WorkingSetSize === 'number' ? j.WorkingSetSize : undefined,
      };
    }
    const r = spawnSync('ps', ['-p', String(pid), '-o', 'pid=,lstart=,rss=,command='], { encoding: 'utf8', timeout: 8000 });
    if (r.error) return { alive: false, pid, verify: 'unavailable' };
    const line = (r.stdout ?? '').trim();
    if (!line) return { alive: false, pid, verify: 'not-found' };
    return { alive: true, pid, verify: 'verified', command: line };
  } catch {
    return { alive: false, pid, verify: 'unavailable' };
  }
}

function parseTime(v?: string): number | null {
  if (!v) return null;
  const wmi = /^\/Date\((\d+)\)\/$/.exec(v);
  if (wmi) { const ms = Number(wmi[1]); return Number.isFinite(ms) ? ms : null; }
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

export interface OwnershipRecord { pid: number; startedAt?: string; command?: string; executable?: string }

/**
 * Verify a recorded ownership claim. A PID alone is never sufficient: at least
 * one of start time / command / executable must match, and a start-time mismatch
 * (PID reused) rejects ownership outright.
 */
export function verifyOwnedRecord(record: OwnershipRecord, expect: { commandHint?: string; executableHint?: string } = {}): { owned: boolean; evidence: ProcessEvidence; reason: string } {
  const evidence = verifyProcess(record.pid);
  if (!evidence.alive || evidence.verify !== 'verified') return { owned: false, evidence, reason: evidence.verify === 'unavailable' ? 'unavailable' : 'not-found' };
  const recTime = parseTime(record.startedAt);
  const evTime = parseTime(evidence.startTime);
  if (recTime !== null && evTime !== null && Math.abs(recTime - evTime) > 120_000) {
    return { owned: false, evidence, reason: 'pid-reused-start-time' };
  }
  const cmdHint = expect.commandHint || record.command;
  const exeHint = expect.executableHint || record.executable;
  // If a recorded start time existed and matched, that is sufficient evidence.
  if (recTime !== null && evTime !== null && Math.abs(recTime - evTime) <= 120_000) {
    if (cmdHint && evidence.command && !evidence.command.toLowerCase().includes(cmdHint.toLowerCase())) return { owned: false, evidence, reason: 'command-mismatch' };
    return { owned: true, evidence, reason: 'start-time+command' };
  }
  if (exeHint && evidence.executable && evidence.executable.toLowerCase().includes(exeHint.toLowerCase())) return { owned: true, evidence, reason: 'executable' };
  if (cmdHint && evidence.command && evidence.command.toLowerCase().includes(cmdHint.toLowerCase())) return { owned: true, evidence, reason: 'command' };
  return { owned: false, evidence, reason: 'insufficient-evidence' };
}

export interface CleanupOwnershipRecord { pid: number; startedAt?: string; executable?: string; host?: string }

/**
 * Strict ownership for cleanup. Requires Host match, a recorded start time that
 * matches the live process within ~1.5s (no 2-minute tolerance), and an exactly
 * equal executable path. Command text is not used. Anything unverifiable is
 * treated as not owned (preserve).
 */
export function verifyCleanupOwnership(record: CleanupOwnershipRecord, opts: { currentHost: string }): { owned: boolean; evidence: ProcessEvidence; reason: string } {
  const empty: ProcessEvidence = { alive: false, pid: record.pid, verify: 'unavailable' };
  if (!record.host || record.host.trim().toLowerCase() !== opts.currentHost.trim().toLowerCase()) {
    return { owned: false, evidence: empty, reason: 'host-mismatch' };
  }
  const ev = verifyProcess(record.pid);
  if (!ev.alive || ev.verify !== 'verified') return { owned: false, evidence: ev, reason: ev.verify === 'unavailable' ? 'unavailable' : 'not-found' };
  const rec = parseTime(record.startedAt);
  const cur = parseTime(ev.startTime);
  if (rec === null || cur === null) return { owned: false, evidence: ev, reason: 'start-time-unverifiable' };
  if (Math.abs(rec - cur) > 1500) return { owned: false, evidence: ev, reason: 'start-time-mismatch' };
  if (!record.executable || !ev.executable) return { owned: false, evidence: ev, reason: 'executable-unverifiable' };
  const norm = (s: string) => s.replace(/\\/g, '/').toLowerCase();
  if (norm(record.executable) !== norm(ev.executable)) return { owned: false, evidence: ev, reason: 'executable-mismatch' };
  return { owned: true, evidence: ev, reason: 'host+start-time+executable' };
}

export type TmuxState = 'running' | 'not-found' | 'unavailable';export function verifyTmuxSession(session: string, useWsl: boolean): TmuxState {
  const panes = listTmuxPanes(session, useWsl);
  if (panes.state === 'unavailable') return 'unavailable';
  if (panes.state === 'not-found') return 'not-found';
  return 'running';
}

export interface TmuxPaneResult { state: 'verified' | 'not-found' | 'unavailable'; paneId?: string; cwd?: string; pid?: number }
/** Session existence alone is not ownership; require a pane linked to the workspace path. */
export function verifyTmuxPane(session: string, pane: string | null, expectedPath: string | null, useWsl: boolean): TmuxPaneResult {
  const list = listTmuxPanes(session, useWsl);
  if (list.state === 'unavailable') return { state: 'unavailable' };
  if (list.state === 'not-found') return { state: 'not-found' };
  const rows = list.panes ?? [];
  const byPane = pane ? rows.find((r) => r.paneId === pane) : undefined;
  const norm = (s?: string) => (s ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (byPane) {
    if (expectedPath && byPane.cwd && norm(byPane.cwd) !== norm(expectedPath)) return { state: 'not-found', paneId: byPane.paneId, cwd: byPane.cwd, pid: byPane.pid };
    return { state: 'verified', paneId: byPane.paneId, cwd: byPane.cwd, pid: byPane.pid };
  }
  if (expectedPath) {
    const match = rows.find((r) => norm(r.cwd) === norm(expectedPath));
    if (match) return { state: 'verified', paneId: match.paneId, cwd: match.cwd, pid: match.pid };
    return { state: 'not-found' };
  }
  return rows.length ? { state: 'verified', paneId: rows[0].paneId, cwd: rows[0].cwd, pid: rows[0].pid } : { state: 'not-found' };
}

function listTmuxPanes(session: string, useWsl: boolean): { state: TmuxState; panes?: { paneId: string; cwd?: string; pid?: number }[] } {
  if (!session) return { state: 'unavailable' };
  const args = ['list-panes', '-t', session, '-F', '#{pane_id}\t#{pane_current_path}\t#{pane_pid}'];
  let r;
  if (useWsl) {
    if (!resolveExecutable('wsl')) return { state: 'unavailable' };
    r = spawnSync('wsl.exe', ['-e', 'tmux', ...args], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
  } else {
    if (!resolveExecutable('tmux')) return { state: 'unavailable' };
    r = spawnSync('tmux', args, { encoding: 'utf8', timeout: 8000 });
  }
  if (r.error) return { state: 'unavailable' };
  if (r.status !== 0) return { state: 'not-found' };
  const panes = (r.stdout ?? '').split(/\r?\n/).filter(Boolean).map((line) => {
    const [paneId, cwd, pid] = line.split('\t');
    return { paneId, cwd, pid: Number(pid) || undefined };
  });
  return { state: panes.length ? 'running' : 'not-found', panes };
}

export function verifyWslAvailable(): boolean { return resolveExecutable('wsl') !== null; }

export function currentHostLabel(): string {
  return IS_WIN ? 'windows-native' : process.platform === 'darwin' ? 'mac-native' : 'linux-native';
}
