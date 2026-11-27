import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { ProcessRunner } from './process.js';

export interface TmuxRunResult { code: number | null; stdout: string; stderr: string; timedOut?: boolean; descendantPipes?: boolean }
export interface TmuxRunner {
  run(command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; maxBytes: number }): Promise<TmuxRunResult>;
}
export interface TmuxMetadata {
  project: string;
  executionId: string;
  role: string;
  provider: string;
  /** A display ID only, never a token or credential. */
  account: string;
  /** Label of the host on which this module runs; this is not an SSH destination. */
  host: string;
}
export type TmuxCreateOptions = TmuxMetadata & { id: string; cwd: string } & (
  { mode: 'interactive'; command: string; args: string[]; logPath?: never } |
  { mode: 'log-monitor'; logPath: string; command?: never; args?: never }
);
export interface TmuxSession extends TmuxMetadata {
  id: string;
  mode: 'interactive' | 'log-monitor';
  cwd: string;
  logPath?: string;
  createdAt: string;
  lifecycle: 'creating' | 'open' | 'closed';
  /** UI identity only; not a process identity or execution completion proof. */
  tmuxId?: string;
}
interface RecordEntry extends TmuxSession { proof: string }
interface Registry { version: 1; nonce: string; sessions: RecordEntry[] }
interface LiveSession { tmuxId: string; id: string; owner: string; proof: string }
export interface TmuxSessionView extends TmuxSession { status: 'live' | 'stale' | 'ownership-mismatch' | 'closed' }
export interface TmuxAttachCommand {
  command: string;
  args: string[];
  cwd: string;
  /** Caller removes these keys from its own environment; no credentials are returned. */
  unsetEnv: ['TMUX', 'TMUX_PANE'];
  mode: TmuxSession['mode'];
  readOnly: boolean;
  notice: string;
}
export interface TmuxManagerOptions { stateRoot: string; runner?: TmuxRunner; tmuxCommand?: string; host?: string }

const ID = /^uah-[a-z0-9][a-z0-9_-]{0,47}$/;
const NONCE = /^[a-f0-9]{32}$/;
const TMUX_ID = /^\$[0-9]+$/;
// tmux 3.4 under LC_ALL=C renders control characters (including tabs) as '_'.
// All owned identity fields exclude '|'; malformed foreign rows fail closed.
const FORMAT = '#{session_id}|#{session_name}|#{UAH_TMUX_OWNER}|#{UAH_TMUX_PROOF}';
function check(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message); }
function text(value: unknown, name: string, limit = 512): asserts value is string {
  check(typeof value === 'string' && value.length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value), `invalid ${name}`);
}
function sessionId(id: unknown): asserts id is string { check(typeof id === 'string' && ID.test(id), 'invalid tmux session ID (uah- plus lowercase letters, digits, _ or -)'); }
function absolute(value: string, name: string) {
  text(value, name, 4096);
  check(isAbsolute(value) && !value.includes('#{') && !value.endsWith(';'), `${name} must be absolute and contain no tmux format or trailing separator`);
  return resolve(value);
}
function metadata(value: TmuxMetadata) { for (const key of ['project', 'executionId', 'role', 'provider', 'account', 'host'] as const) text(value[key], key); }
function nonce() { return randomBytes(16).toString('hex'); }
function safeFile(path: string) {
  const stat = lstatSync(path);
  check(stat.isFile() && !stat.isSymbolicLink(), 'tmux state must be a regular file');
  if (process.platform !== 'win32') check(stat.uid === process.getuid!() && (stat.mode & 0o077) === 0, 'tmux state must be private to its owner');
  check(stat.size <= 4_194_304, 'tmux state file is too large');
}
function pathStat(path: string) {
  try { return lstatSync(path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
}
function json(path: string): unknown { safeFile(path); return JSON.parse(readFileSync(path, 'utf8')); }
function plain(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function publicSession(record: RecordEntry): TmuxSession { const { proof: _proof, ...result } = record; return result; }
/** Quote for tmux's POSIX shell-command, not the calling shell. Never join raw argv. */
function shellArg(value: string) { return `'${value.replace(/'/g, `'"'"'`)}'`; }
function environment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, LC_ALL: 'C' };
  delete env.TMUX; delete env.TMUX_PANE;
  return env;
}

// Only reads a file. No stdin, agent transport, completion parser, shell, or child process.
// Bound each poll and strip terminal control characters (including ESC/OSC/clipboard codes).
const MONITOR = `const fs=require('node:fs');const {StringDecoder}=require('node:string_decoder');
const path=process.argv[1];let pos=0,identity='',busy=false,decoder=new StringDecoder('utf8');
console.log('[Harness log-monitor] Read-only logs; execution state belongs to Controller.');
function poll(){if(busy)return;busy=true;let fd;try{fd=fs.openSync(path,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));const s=fs.fstatSync(fd);if(!s.isFile())throw Error('not regular');const next=s.dev+':'+s.ino;if(next!==identity||s.size<pos){identity=next;pos=Math.max(0,s.size-65536);decoder=new StringDecoder('utf8');}const b=Buffer.alloc(Math.min(65536,Math.max(0,s.size-pos)));const n=fs.readSync(fd,b,0,b.length,pos);pos+=n;if(n){const out=decoder.write(b.subarray(0,n)).replace(/[\\x00-\\x08\\x0b-\\x1f\\x7f-\\x9f]/g,'');if(!process.stdout.write(out)){process.stdout.once('drain',()=>{busy=false});return;}}}catch{}finally{if(fd!==undefined)fs.closeSync(fd);}busy=false;}
poll();setInterval(poll,500);`;

/** Dedicated, host-local tmux UI. Controller/process records remain execution truth. */
export class TmuxSessionManager {
  readonly stateRoot: string;
  readonly directory: string;
  readonly socketPath: string;
  readonly host: string;
  private readonly owner: string;
  private readonly runner: TmuxRunner;
  private readonly command: string;
  private readonly registryPath: string;

  constructor(options: TmuxManagerOptions) {
    const root = absolute(options.stateRoot, 'stateRoot');
    mkdirSync(root, { recursive: true });
    check(!lstatSync(root).isSymbolicLink(), 'stateRoot symlink is not accepted');
    this.stateRoot = realpathSync(root);
    this.host = options.host ?? hostname(); text(this.host, 'host');
    this.runner = options.runner ?? new ProcessRunner();
    this.command = options.tmuxCommand ?? 'tmux';
    text(this.command, 'tmuxCommand', 4096);
    check(!this.command.startsWith('-') && !/\.(cmd|bat|ps1)$/i.test(this.command), 'tmuxCommand must be an executable');
    this.directory = join(this.stateRoot, 'tmux');
    this.registryPath = join(this.directory, 'registry.json');
    const ownerPath = join(this.directory, 'owner.json');
    let fresh = false;
    try { mkdirSync(this.directory, { mode: 0o700 }); fresh = true; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    const dir = lstatSync(this.directory);
    check(dir.isDirectory() && !dir.isSymbolicLink(), 'tmux directory must not be a symlink');
    if (process.platform !== 'win32') check(dir.uid === process.getuid!() && (dir.mode & 0o077) === 0, 'tmux directory must be private to its owner');
    if (fresh) {
      const owner = nonce();
      writeFileSync(ownerPath, JSON.stringify({ version: 1, nonce: owner, stateRoot: this.stateRoot, host: this.host }), { flag: 'wx', mode: 0o600 });
      writeFileSync(this.registryPath, JSON.stringify({ version: 1, nonce: owner, sessions: [] }), { flag: 'wx', mode: 0o600 });
    }
    // Incomplete/stale/unowned directories are preserved, never adopted or overwritten.
    const owner = json(ownerPath);
    check(plain(owner) && owner.version === 1 && typeof owner.nonce === 'string' && NONCE.test(owner.nonce) && owner.stateRoot === this.stateRoot && owner.host === this.host, 'tmux owner identity mismatch');
    this.owner = owner.nonce;
    this.socketPath = join(this.directory, `s-${this.owner}`);
    // POSIX AF_UNIX pathname budget; leave room for tmux/platform terminators.
    if (process.platform !== 'win32') check(Buffer.byteLength(this.socketPath) <= 100, 'tmux socket path too long; use a shorter explicit stateRoot');
    this.readRegistry();
  }

  private assertOwner() {
    const dir = lstatSync(this.directory);
    check(dir.isDirectory() && !dir.isSymbolicLink() && realpathSync(this.directory) === this.directory, 'tmux directory changed');
    if (process.platform !== 'win32') check(dir.uid === process.getuid!() && (dir.mode & 0o077) === 0, 'tmux directory permissions changed');
    const owner = json(join(this.directory, 'owner.json'));
    check(plain(owner) && owner.version === 1 && owner.nonce === this.owner && owner.stateRoot === this.stateRoot && owner.host === this.host, 'tmux owner identity mismatch');
  }
  private readRegistry(): Registry {
    this.assertOwner();
    const value = json(this.registryPath);
    check(plain(value) && value.version === 1 && value.nonce === this.owner && Array.isArray(value.sessions) && value.sessions.length <= 10_000, 'tmux registry identity/schema mismatch');
    const seen = new Set<string>();
    for (const entry of value.sessions) {
      check(plain(entry), 'invalid tmux registry entry');
      sessionId(entry.id); check(!seen.has(entry.id), 'duplicate tmux registry ID'); seen.add(entry.id);
      metadata(entry as unknown as TmuxMetadata);
      check(entry.host === this.host && typeof entry.proof === 'string' && NONCE.test(entry.proof), 'tmux registry ownership mismatch');
      check(entry.mode === 'interactive' || entry.mode === 'log-monitor', 'invalid tmux mode');
      check(['creating', 'open', 'closed'].includes(String(entry.lifecycle)), 'invalid tmux lifecycle');
      check(typeof entry.cwd === 'string' && absolute(entry.cwd, 'cwd') === entry.cwd, 'invalid registry cwd');
      check(typeof entry.createdAt === 'string' && Number.isFinite(Date.parse(entry.createdAt)), 'invalid tmux timestamp');
      check(entry.tmuxId === undefined || (typeof entry.tmuxId === 'string' && TMUX_ID.test(entry.tmuxId)), 'invalid tmux instance ID');
      check(entry.lifecycle !== 'open' || entry.tmuxId !== undefined, 'missing tmux instance ID');
      if (entry.mode === 'log-monitor') check(typeof entry.logPath === 'string' && absolute(entry.logPath, 'logPath') === entry.logPath, 'invalid registry log path');
    }
    return value as unknown as Registry;
  }
  private writeRegistry(value: Registry) {
    this.assertOwner(); safeFile(this.registryPath);
    const encoded = JSON.stringify(value, null, 2);
    check(value.sessions.length <= 10_000 && Buffer.byteLength(encoded) <= 4_194_304, 'tmux registry capacity reached; preserve it and use a fresh explicit stateRoot');
    const temp = join(this.directory, `registry-${nonce()}.tmp`);
    writeFileSync(temp, encoded, { flag: 'wx', mode: 0o600 });
    // If rename fails the evidence stays in place; never delete the old registry.
    renameSync(temp, this.registryPath);
  }
  private async locked<T>(operation: () => Promise<T>): Promise<T> {
    this.assertOwner();
    const path = join(this.directory, 'mutation.lock'), token = nonce();
    try { writeFileSync(path, token, { flag: 'wx', mode: 0o600 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('tmux registry locked; inspect owner before manually recovering a stale lock'); throw error; }
    try { return await operation(); }
    finally { safeFile(path); check(readFileSync(path, 'utf8') === token, 'tmux lock ownership changed'); unlinkSync(path); }
  }
  private prefix(noStart = true) { return ['-S', this.socketPath, '-f', '/dev/null', ...(noStart ? ['-N'] : [])]; }
  private async run(args: string[], noStart = true) {
    this.assertOwner();
    const socket = pathStat(this.socketPath);
    if (socket) {
      check(!socket.isSymbolicLink() && socket.isSocket(), 'tmux socket is not a socket; preserved');
      // The enclosing directory is 0700. Some tmux versions use group socket bits.
      if (process.platform !== 'win32') check(socket.uid === process.getuid!(), 'tmux socket ownership mismatch');
    }
    const result = await this.runner.run(this.command, [...this.prefix(noStart), ...args], { cwd: this.stateRoot, env: environment(), timeoutMs: 5000, maxBytes: 1_048_576 });
    check(!result.timedOut && !result.descendantPipes, 'tmux command interrupted; reconcile registry before retry');
    return result;
  }
  private async snapshot(): Promise<{ available: boolean; sessions: LiveSession[] }> {
    const result = await this.run(['list-sessions', '-F', FORMAT]);
    if (result.code !== 0) {
      check(result.code === 1 && /^(?:no server running on |error connecting to .* \((?:No such file or directory|Connection refused)\))/m.test(result.stderr.trim()), 'tmux query failed; state is unknown');
      return { available: false, sessions: [] };
    }
    const sessions: LiveSession[] = [];
    for (const line of result.stdout.split('\n').filter(Boolean)) {
      // Preserve empty foreign ownership fields.
      const fields = line.replace(/\r$/, '').split('|');
      check(fields.length === 4 && TMUX_ID.test(fields[0]) && !sessions.some(s => s.tmuxId === fields[0] || s.id === fields[1]), 'invalid tmux session inventory');
      sessions.push({ tmuxId: fields[0], id: fields[1], owner: fields[2], proof: fields[3] });
    }
    return { available: true, sessions };
  }
  private matches(record: RecordEntry, live: LiveSession) {
    return live.id === record.id && live.owner === this.owner && live.proof === record.proof && (record.tmuxId === undefined || live.tmuxId === record.tmuxId);
  }
  private condition(record: RecordEntry, live: LiveSession) {
    return `#{&&:#{==:#{session_id},${live.tmuxId}},#{&&:#{==:#{session_name},${record.id}},#{&&:#{==:#{UAH_TMUX_OWNER},${this.owner}},#{==:#{UAH_TMUX_PROOF},${record.proof}}}}}`;
  }

  async create(input: TmuxCreateOptions): Promise<TmuxSession> {
    sessionId(input.id); metadata(input); check(input.host === this.host, 'tmux metadata host must match this manager');
    const cwd = absolute(input.cwd, 'cwd'); check(lstatSync(cwd).isDirectory(), 'cwd must be a directory');
    check(input.mode === 'interactive' || input.mode === 'log-monitor', 'invalid tmux mode');
    let shellCommand: string, logPath: string | undefined;
    if (input.mode === 'interactive') {
      const command = absolute(input.command, 'interactive command');
      check(Array.isArray(input.args) && input.args.length <= 256, 'invalid interactive args');
      for (const arg of input.args) check(typeof arg === 'string' && arg.length <= 65_536 && !arg.includes('\0'), 'invalid interactive argument');
      shellCommand = `exec ${[command, ...input.args].map(shellArg).join(' ')}`;
    } else {
      check(input.command === undefined && input.args === undefined, 'log-monitor cannot run an agent command');
      logPath = absolute(input.logPath, 'logPath');
      const log = lstatSync(logPath); check(log.isFile() && !log.isSymbolicLink(), 'log-monitor needs an existing regular log file');
      shellCommand = `exec ${[process.execPath, '-e', MONITOR, logPath].map(shellArg).join(' ')}`;
    }
    return this.locked(async () => {
      const registry = this.readRegistry();
      check(!registry.sessions.some(s => s.id === input.id), 'tmux session ID already registered; use a fresh ID');
      const before = await this.snapshot();
      check(!before.sessions.some(s => s.id === input.id), 'external tmux session name collision');
      if (!before.available) {
        check(registry.sessions.every(s => s.lifecycle === 'closed'), 'stale registry has unclosed sessions; reconcile each session first');
        const stale=pathStat(this.socketPath);
        if(stale){
          check(registry.sessions.length>0&&stale.isSocket()&&!stale.isSymbolicLink(),'unowned stale socket preserved');
          check(process.platform!=='win32'&&stale.uid===process.getuid!(),'stale socket owner mismatch');
          check(!(await this.snapshot()).available,'tmux server became available; retry observation');
          const current=lstatSync(this.socketPath);check(current.dev===stale.dev&&current.ino===stale.ino&&current.isSocket(),'stale socket instance changed');
          // Keep the dead socket as evidence. No unlink, process signal, default server or open session touched.
          renameSync(this.socketPath,join(this.directory,'closed-socket-'+nonce()));
        }
      } else {
        check(before.sessions.every(live => registry.sessions.some(s => s.lifecycle !== 'closed' && this.matches(s, live))), 'unowned tmux session on dedicated socket; preserved');
      }
      const record: RecordEntry = { id: input.id, project: input.project, executionId: input.executionId, role: input.role, provider: input.provider, account: input.account, host: input.host, mode: input.mode, cwd, ...(logPath ? { logPath } : {}), createdAt: new Date().toISOString(), lifecycle: 'creating', proof: nonce() };
      registry.sessions.push(record); this.writeRegistry(registry);
      // -e creates proof with the session, not in a later claim-by-name operation.
      const result = await this.run(['new-session', '-d', '-E', '-s', record.id, '-n', record.mode, '-c', cwd, '-e', `UAH_TMUX_OWNER=${this.owner}`, '-e', `UAH_TMUX_PROOF=${record.proof}`, shellCommand], false);
      check(result.code === 0, 'tmux create failed; creating record preserved for reconciliation');
      const live = (await this.snapshot()).sessions.find(s => s.id === record.id);
      check(live && this.matches(record, live), 'tmux create ownership unconfirmed; registry preserved');
      record.tmuxId = live.tmuxId; record.lifecycle = 'open'; this.writeRegistry(registry);
      return publicSession(record);
    });
  }

  async list(): Promise<{ server: 'available' | 'unavailable'; sessions: TmuxSessionView[]; foreignSessionIds: string[]; executionTruth: 'controller' }> {
    const registry = this.readRegistry(), live = await this.snapshot();
    return {
      server: live.available ? 'available' : 'unavailable', executionTruth: 'controller',
      sessions: registry.sessions.map(record => {
        const found = live.sessions.find(s => s.id === record.id || (record.lifecycle !== 'closed' && s.tmuxId === record.tmuxId));
        const status = record.lifecycle === 'closed' ? (found ? 'ownership-mismatch' : 'closed') : !found ? 'stale' : this.matches(record, found) ? 'live' : 'ownership-mismatch';
        return { ...publicSession(record), status };
      }),
      foreignSessionIds: live.sessions.filter(s => !registry.sessions.some(r => r.lifecycle !== 'closed' && this.matches(r, s))).map(s => s.tmuxId)
    };
  }

  async attachCommand(id: string): Promise<TmuxAttachCommand> {
    sessionId(id);
    const record = this.readRegistry().sessions.find(s => s.id === id);
    check(record && record.lifecycle !== 'closed', 'tmux session is not open in registry');
    const live = (await this.snapshot()).sessions.find(s => s.id === id);
    check(live && this.matches(record, live), 'tmux attach ownership mismatch or stale session');
    const readOnly = record.mode === 'log-monitor';
    // Recheck proof inside the server when the foreground caller actually executes it.
    const attach = `attach-session -E ${readOnly ? '-r ' : ''}-t '${live.tmuxId}'`;
    return { command: this.command, args: [...this.prefix(), 'if-shell', '-F', '-t', `${live.tmuxId}:`, this.condition(record, live), attach, "display-message -p 'Harness tmux ownership changed; attach refused'"], cwd: this.stateRoot, unsetEnv: ['TMUX', 'TMUX_PANE'], mode: record.mode, readOnly, notice: readOnly ? '로그 모니터 (읽기 전용): 에이전트 입력이 아닙니다. 실행 상태는 Controller에서 확인하세요.' : '대화형 UI: 현재 터미널에서 사용자가 attach 명령을 실행합니다. 실행 상태는 Controller가 관리합니다.' };
  }

  /** Sidebar belongs to this UI session; it never starts or cancels a Controller. */
  async sidebar(id:string,database?:string,entry?:string):Promise<{open:boolean;pane?:string}> {
    sessionId(id);
    return this.locked(async()=>{
      const record=this.readRegistry().sessions.find(s=>s.id===id);
      check(record&&record.mode==='interactive'&&record.lifecycle!=='closed','owned interactive UI session required');
      const live=(await this.snapshot()).sessions.find(s=>s.id===id);check(live&&this.matches(record,live),'sidebar session ownership mismatch');
      const target=live.tmuxId;
      const condition=this.condition(record,live);
      if(database&&entry){
        database=absolute(database,'Controller DB');entry=absolute(entry,'panel entry');
        check(lstatSync(database).isFile()&&!lstatSync(database).isSymbolicLink()&&lstatSync(entry).isFile(),'existing panel inputs required');
        for(const [key,value] of [['@uah_panel_db',database],['@uah_panel_entry',entry]]){const r=await this.run(['set-option','-t',target,key,value]);check(r.code===0,'sidebar option failed');}
        // Only the dedicated socket's prefix table. Existing unrelated bindings are preserved.
        const key=await this.run(['list-keys','-T','prefix','H']);
        check(key.code!==0||key.stdout.includes('panel-toggle'),'prefix H already occupied; no binding overwritten');
        const command=[process.execPath,entry,'panel-toggle',this.stateRoot,'#{session_name}'].map(shellArg).join(' ');
        check((await this.run(['bind-key','-T','prefix','H','run-shell',command])).code===0,'sidebar shortcut failed');
      }
      const panes=await this.run(['list-panes','-s','-t',target,'-F','#{pane_id}|#{@uah_panel_proof}']);check(panes.code===0,'sidebar panes unavailable');
      const owned=panes.stdout.trim().split('\n').map(x=>x.split('|')).filter(x=>x[1]===record.proof);
      check(owned.length<=1,'duplicate sidebar panes; inspect before closing');
      if(owned.length){const pane=owned[0][0];check(/^%\d+$/.test(pane),'invalid pane');
        const guard=`#{&&:${condition},#{==:#{@uah_panel_proof},${record.proof}}}`;
        check((await this.run(['if-shell','-F','-t',pane,guard,`kill-pane -t '${pane}'`,"display-message 'Sidebar ownership changed'"])).code===0,'sidebar close failed');
        const after=await this.run(['list-panes','-s','-t',target,'-F','#{pane_id}']);check(after.code===0&&!after.stdout.trim().split('\n').includes(pane),'sidebar exit unconfirmed');
        return {open:false};
      }
      const option=async(name:string)=>{const r=await this.run(['show-options','-v','-t',target,name]);check(r.code===0,'sidebar not configured');return r.stdout.trim();};
      const db=absolute(await option('@uah_panel_db'),'Controller DB'),script=absolute(await option('@uah_panel_entry'),'panel entry');
      const command='exec '+[process.execPath,script,'--db',db,'panel-view',this.stateRoot].map(shellArg).join(' ');
      // Own UI pane only. -b places it left; tmux itself handles sizing/focus.
      const split=await this.run(['split-window','-h','-b','-l','54','-t',target+':','-P','-F','#{pane_id}',command]);
      check(split.code===0&&/^%\d+$/.test(split.stdout.trim()),'sidebar split failed');const pane=split.stdout.trim();
      check((await this.run(['set-option','-p','-t',pane,'@uah_panel_proof',record.proof])).code===0,'sidebar ownership stamp failed');
      return {open:true,pane};
    });
  }

  async close(id: string): Promise<{ id: string; status: 'closed' | 'already-absent'; executionStopped: false }> {
    sessionId(id);
    return this.locked(async () => {
      const registry = this.readRegistry(), record = registry.sessions.find(s => s.id === id);
      check(record, 'tmux session not owned by registry');
      const before = await this.snapshot(), live = before.sessions.find(s => s.id === id || (record.lifecycle !== 'closed' && s.tmuxId === record.tmuxId));
      if (!live) {
        record.lifecycle = 'closed'; this.writeRegistry(registry);
        return { id, status: 'already-absent', executionStopped: false };
      }
      check(record.lifecycle !== 'closed' && this.matches(record, live), 'tmux close ownership mismatch; session preserved');
      const result = await this.run(['if-shell', '-F', '-t', `${live.tmuxId}:`, this.condition(record, live), `kill-session -t '${live.tmuxId}'`, "display-message -p 'Harness tmux ownership changed; close refused'"]);
      check(result.code === 0, 'tmux close failed; registry preserved');
      const after = await this.snapshot();
      check(!after.sessions.some(s => s.id === id || s.tmuxId === live.tmuxId), 'tmux close unconfirmed; registry preserved');
      record.lifecycle = 'closed'; this.writeRegistry(registry);
      return { id, status: 'closed', executionStopped: false };
    });
  }
}

/** Read-only capability hook. Does not install tmux, start a server, or contact a remote host. */
export async function tmuxCapability(runner: TmuxRunner = new ProcessRunner(), command = 'tmux') {
  try {
    const result = await runner.run(command, ['-V'], { cwd: process.cwd(), env: environment(), timeoutMs: 5000, maxBytes: 4096 });
    return { available: result.code === 0 && !result.timedOut && !result.descendantPipes && /^tmux \d/.test(result.stdout), version: result.stdout.trim(), platform: process.platform };
  } catch { return { available: false, version: '', platform: process.platform }; }
}
