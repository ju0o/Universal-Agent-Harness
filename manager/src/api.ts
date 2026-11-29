export interface FileStatus {
  exists: boolean;
  size?: number;
  readable?: boolean;
  parse?: string;
  error?: string;
}
export interface ScannedFile {
  key: string;
  path: string;
  scope: string;
  kind: string;
  status: FileStatus;
  note?: string;
}
export interface ClaudeScan {
  cli: { found: boolean; path: string | null; version: string | null; error?: string };
  files: ScannedFile[];
  projects: {
    input: string;
    exists: boolean;
    isGitWorktree: boolean;
    toplevel: string | null;
    worktrees: string[];
    files: ScannedFile[];
    error?: string;
  }[];
  applied: string;
  appliedNote: string;
}

declare global {
  interface Window {
    manager?: { scan: (home?: string, projects?: string[]) => Promise<ClaudeScan> };
  }
}

export async function loadScan(projects: string[]): Promise<ClaudeScan> {
  if (!window.manager) throw new Error('manager-bridge-missing');
  return window.manager.scan(undefined, projects);
}

export function statusText(s: FileStatus): string {
  if (!s.exists) return '없음';
  if (s.readable === false) return s.error === 'auth-not-read' || s.error === 'sensitive-not-read' ? '있음 · 읽지 않음' : '있음 · 읽기 불가';
  if (s.parse === 'json-error') return '있음 · 형식 오류';
  if (s.parse === 'json-ok') return '있음 · 정상';
  return '있음';
}
