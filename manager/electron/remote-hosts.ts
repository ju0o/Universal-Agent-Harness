// SSH host registry and bounded, non-interactive OpenSSH RPC. Host aliases are
// resolved by the user's existing SSH config; private keys and server details
// never enter Manager metadata.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, posix, win32 } from 'node:path';
import { homedir } from 'node:os';
import { spawn } from 'node:child_process';

export type RemoteState = 'not-checked' | 'online' | 'offline' | 'auth-required' | 'permission-denied' | 'timeout' | 'agent-unavailable';
export interface RemoteHost { id: string; alias: string; label: string; state: RemoteState; checkedAt?: string; platform?: 'macos' | 'linux'; homePath?: string }
export interface RemoteReply { ok: boolean; result?: any; error?: string; detail?: string }
export const SSH_OPTIONS = ['-o','BatchMode=yes','-o','ConnectTimeout=7','-o','ConnectionAttempts=1','-o','ForwardAgent=no','-o','ControlMaster=no'];
export const REMOTE_SHARE = 'hm-remote';

export function validateSshAlias(alias: string): string {
  const value = String(alias ?? '').trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value) || value.startsWith('-')) throw new Error('ssh-alias-invalid');
  return value;
}

export function parseSshConfigAliases(text: string): string[] {
  const out: string[] = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = line.match(/^\s*Host\s+(.+)$/i);
    if (!match) continue;
    for (const alias of match[1].trim().split(/\s+/)) {
      if (!alias || /[*?!]/.test(alias)) continue;
      try { const safe = validateSshAlias(alias); if (!out.some((x) => x.toLowerCase() === safe.toLowerCase())) out.push(safe); } catch { /* ignore unsupported SSH patterns */ }
    }
  }
  return out;
}

export function sshConfigPath(home = homedir()): string { return join(home, '.ssh', 'config'); }
export function discoverSshAliases(home = homedir()): string[] {
  const path = sshConfigPath(home);
  if (!existsSync(path)) return [];
  try { return parseSshConfigAliases(readFileSync(path, 'utf8')); } catch { return []; }
}

export function readRemoteHosts(path: string): RemoteHost[] {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((v): RemoteHost[] => {
      if (!v || typeof v !== 'object') return [];
      try {
        const alias = validateSshAlias((v as any).alias);
        const state: RemoteState = ['not-checked','online','offline','auth-required','permission-denied','timeout','agent-unavailable'].includes((v as any).state) ? (v as any).state : 'not-checked';
        return [{ id: `ssh:${alias.toLowerCase()}`, alias, label: typeof (v as any).label === 'string' ? (v as any).label.slice(0, 60) : alias, state, ...(typeof (v as any).checkedAt === 'string' ? { checkedAt: (v as any).checkedAt } : {}), ...(['macos','linux'].includes((v as any).platform) ? { platform: (v as any).platform } : {}), ...(typeof (v as any).homePath === 'string' && (v as any).homePath.startsWith('/') ? { homePath: (v as any).homePath } : {}) }];
      } catch { return []; }
    });
  } catch { return []; }
}

export function writeRemoteHosts(path: string, hosts: RemoteHost[]): void {
  mkdirSync(dirname(path), { recursive: true });
  const safe = hosts.map(({ id: _id, alias, label, state, checkedAt, platform, homePath }) => ({ id: `ssh:${validateSshAlias(alias).toLowerCase()}`, alias: validateSshAlias(alias), label: String(label || alias).slice(0, 60), state, ...(checkedAt ? { checkedAt } : {}), ...(platform ? { platform } : {}), ...(homePath ? { homePath } : {}) }));
  writeFileSync(path, JSON.stringify(safe, null, 2), 'utf8');
}

export function addRemoteHost(hosts: RemoteHost[], aliasInput: string, labelInput = ''): RemoteHost[] {
  const alias = validateSshAlias(aliasInput);
  if (hosts.some((h) => h.alias.toLowerCase() === alias.toLowerCase())) return hosts;
  return [...hosts, { id: `ssh:${alias.toLowerCase()}`, alias, label: String(labelInput || alias).trim().slice(0, 60) || alias, state: 'not-checked' }];
}

export function remoteVirtualPath(aliasInput: string, remotePath: string): string {
  const alias = validateSshAlias(aliasInput);
  const value = String(remotePath ?? '');
  if (!value.startsWith('/') || value.includes('\0') || value.split('/').includes('..')) throw new Error('remote-path-invalid');
  const parts = value.split('/').filter(Boolean);
  return `\\\\${REMOTE_SHARE}\\${alias.toLowerCase()}${parts.length ? `\\${parts.join('\\')}` : ''}`;
}

export function parseRemoteVirtualPath(input: string): { alias: string; path: string } | null {
  const value = String(input ?? '');
  const m = value.match(/^\\\\hm-remote\\([^\\]+)(?:\\(.*))?$/i);
  if (!m) return null;
  let alias: string;
  try { alias = validateSshAlias(m[1]); } catch { return null; }
  const segments = (m[2] ?? '').split('\\').filter(Boolean);
  if (segments.some((p) => p === '.' || p === '..' || p.includes(':'))) return null;
  return { alias, path: `/${segments.join('/')}` };
}

export function classifySshFailure(code: number | null, stderr: string, timedOut = false): RemoteState {
  if (timedOut) return 'timeout';
  const s = String(stderr).toLowerCase();
  if (code === 127 || /node: (command )?not found|node is not recognized/.test(s)) return 'agent-unavailable';
  if (/permission denied \(publickey|authentication failed|no supported authentication methods/.test(s)) return 'auth-required';
  if (/permission denied|operation not permitted|access denied/.test(s)) return 'permission-denied';
  if (/timed out|could not resolve hostname|no route to host|connection refused|network is unreachable/.test(s)) return 'offline';
  if (code === 0) return 'online';
  return 'offline';
}

export function runRemoteJson(aliasInput: string, payload: unknown, options: { timeoutMs?: number; sshConfig?: string; executable?: string; workerSource: string }): Promise<RemoteReply> {
  const alias = validateSshAlias(aliasInput);
  const b64 = Buffer.from(options.workerSource, 'utf8').toString('base64');
  const command = `node -e "eval(Buffer.from('${b64}','base64').toString())"`;
  const args = [...SSH_OPTIONS, ...(options.sshConfig ? ['-F', options.sshConfig] : []), alias, command];
  const timeoutMs = Math.max(1000, Math.min(options.timeoutMs ?? 15000, 60000));
  return new Promise((resolve) => {
    let child;
    try { child = spawn(options.executable ?? 'ssh', args, { windowsHide: true, stdio: ['pipe','pipe','pipe'], env: { ...process.env, SSH_ASKPASS_REQUIRE: 'never' } }); }
    catch { resolve({ ok: false, error: 'ssh-start-failed', detail: 'SSH 실행 파일을 시작할 수 없습니다.' }); return; }
    let stdout = ''; let stderr = ''; let timedOut = false; let settled = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); finish(null); }, timeoutMs);
    const finish = (code: number | null) => {
      if (settled) return; settled = true; clearTimeout(timer);
      let parsed: any = null;
      for (const line of stdout.trim().split(/\r?\n/).reverse()) { try { parsed = JSON.parse(line); break; } catch { /* remote shell startup output is ignored */ } }
      if (code === 0 && parsed && typeof parsed === 'object') resolve(parsed as RemoteReply);
      else {
        const state = classifySshFailure(code, `${stderr}${stdout}`, timedOut);
        resolve({ ok: false, error: state, detail: state === 'auth-required' ? 'SSH 인증을 완료할 수 없습니다.' : state === 'permission-denied' ? '원격 경로를 읽거나 쓸 권한이 없습니다.' : state === 'timeout' ? 'SSH 연결 시간이 초과되었습니다.' : state === 'offline' ? '호스트에 연결할 수 없습니다.' : '원격 요청이 실패했습니다.' });
      }
    };
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => { stdout += chunk; if (stdout.length > 12 * 1024 * 1024) { child.kill(); finish(null); } });
    child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-3000); });
    child.once('error', () => finish(null)); child.once('close', (code: number | null) => finish(code));
    try { child.stdin.end(JSON.stringify(payload)); } catch { child.kill(); finish(null); }
  });
}

export function remotePathWithinRoots(path: string, roots: string[]): boolean {
  const resolved = posix.normalize(path);
  if (!resolved.startsWith('/') || resolved.split('/').includes('..')) return false;
  return roots.some((root) => { const r = posix.normalize(root); return resolved === r || resolved.startsWith(`${r.replace(/\/$/, '')}/`); });
}
