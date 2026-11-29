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
    manager?: {
      scan: (home?: string, projects?: string[]) => Promise<ClaudeScan>;
      read: (path: string) => Promise<{ text: string; hash: string; size: number }>;
      write: (path: string, text: string, expectedHash: string) => Promise<{ hash: string; backup: string; bytes: number }>;
      create: (path: string, text: string) => Promise<{ hash: string; backup: null }>;
      backups: (path: string) => Promise<string[]>;
      restore: (path: string, backup: string) => Promise<{ hash: string }>;
    };
  }
}

export async function loadScan(projects: string[]): Promise<ClaudeScan> {
  if (!window.manager) throw new Error('manager-bridge-missing');
  return window.manager.scan(undefined, projects);
}

export function friendlyError(e: unknown): string {
  const m = String(e);
  if (m.includes('simultaneous-change')) return '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 읽어주세요.';
  if (m.includes('auth-or-sensitive-excluded')) return '인증·민감 파일은 편집하지 않습니다.';
  if (m.includes('SyntaxError') || m.includes('Unexpected token')) return 'JSON 형식이 올바르지 않습니다. 저장하지 않았습니다.';
  if (m.includes('create-scope-denied')) return '이 위치에는 공식 파일만 만들 수 있습니다.';
  if (m.includes('already-exists')) return '이미 파일이 있습니다.';
  if (m.includes('backup-missing') || m.includes('ENOENT')) return '파일을 찾을 수 없습니다.';
  if (m.includes('not-a-file') || m.includes('too-large')) return '읽을 수 없는 대상입니다.';
  return `저장하지 않았습니다: ${m.slice(0, 160)}`;
}

export interface DiffLine { type: 'same' | 'add' | 'del'; text: string }

export function lineDiff(before: string, after: string): DiffLine[] {
  const b = before.split('\n');
  const a = after.split('\n');
  const count = new Map<string, number>();
  for (const l of b) count.set(l, (count.get(l) ?? 0) + 1);
  const out: DiffLine[] = [];
  const bLeft = new Map(count);
  for (const l of a) {
    if ((bLeft.get(l) ?? 0) > 0) { bLeft.set(l, bLeft.get(l)! - 1); out.push({ type: 'same', text: l }); }
    else out.push({ type: 'add', text: l });
  }
  const aCount = new Map<string, number>();
  for (const l of a) aCount.set(l, (aCount.get(l) ?? 0) + 1);
  for (const l of b) {
    if ((aCount.get(l) ?? 0) > 0) aCount.set(l, aCount.get(l)! - 1);
    else out.push({ type: 'del', text: l });
  }
  return out;
}
export function statusText(s: FileStatus): string {
  if (!s.exists) return '없음';
  if (s.readable === false) return s.error === 'auth-not-read' || s.error === 'sensitive-not-read' ? '있음 · 읽지 않음' : '있음 · 읽기 불가';
  if (s.parse === 'json-error') return '있음 · 형식 오류';
  if (s.parse === 'json-ok') return '있음 · 정상';
  return '있음';
}
