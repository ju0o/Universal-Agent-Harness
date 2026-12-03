import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import {successRole} from './workflow.js';
import { invariant, validateHandoff, type Handoff, type Project, type Task, type Resource, type Provider } from './types.js';

export class Store {
  readonly db: DatabaseSync;
  constructor(readonly file: string) {
    mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, root TEXT UNIQUE NOT NULL, priority INTEGER NOT NULL, slots INTEGER NOT NULL, paused INTEGER NOT NULL DEFAULT 0, board TEXT);
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), issue TEXT UNIQUE NOT NULL, prompt TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'planner', state TEXT NOT NULL DEFAULT 'ready', provider TEXT NOT NULL,
        attempt INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL, failures INTEGER NOT NULL DEFAULT 0, last_failure TEXT,
        budget REAL NOT NULL, spent REAL NOT NULL DEFAULT 0, reserve REAL NOT NULL DEFAULT 0,
        lease TEXT, owner TEXT, expires INTEGER, control TEXT NOT NULL DEFAULT 'run', session TEXT, plan TEXT);
      CREATE TABLE IF NOT EXISTS dependencies(task TEXT REFERENCES tasks(id), dependency TEXT REFERENCES tasks(id), PRIMARY KEY(task,dependency));
      CREATE TABLE IF NOT EXISTS results(lease TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), payload TEXT NOT NULL, acknowledged INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS decisions(id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), payload TEXT NOT NULL, answer TEXT, actor TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS resources(id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), lease TEXT NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL, identity TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'owned');
      CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, task TEXT, type TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, error TEXT);
      CREATE TABLE IF NOT EXISTS controller(id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL, expires INTEGER NOT NULL);`);
    this.db.exec('CREATE TABLE IF NOT EXISTS sync_lock(id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT NOT NULL, expires INTEGER NOT NULL)');
    const columns = this.db.prepare('PRAGMA table_info(tasks)').all() as Array<{name: string}>;
    if (!columns.some((c) => c.name === 'plan')) this.db.exec('ALTER TABLE tasks ADD COLUMN plan TEXT');
  }
  close() { this.db.close(); }
  tx<T>(fn: () => T): T { this.db.exec('BEGIN IMMEDIATE'); try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
  event(task: string | null, type: string, data: unknown) { this.db.prepare('INSERT INTO events(task,type,data,at) VALUES(?,?,?,?)').run(task, type, JSON.stringify(data), Date.now()); }
  project(id: string, root: string, slots = 1, priority = 0, board: string | null = null) {
    invariant(/^[a-zA-Z0-9_-]+$/.test(id), 'invalid project id');
    invariant(Number.isInteger(slots) && slots > 0 && slots <= 32 && Number.isInteger(priority), 'invalid slots/priority');
    if (board) invariant(/^https:\/\/github\.com\/(users|orgs)\/[^/]+\/projects\/\d+$/.test(board), 'invalid board URL');
    this.db.prepare('INSERT INTO projects(id,root,priority,slots,board) VALUES(?,?,?,?,?)').run(id, realpathSync(root), priority, slots, board);
  }
  add(input: {id: string; project: string; issue: string; prompt: string; provider?: Provider; dependencies?: string[]; budget?: number; maxAttempts?: number; plan?: import('./types.js').ExecutionPlan}) {
    invariant(/^[a-zA-Z0-9_-]+$/.test(input.id), 'invalid task id');
    invariant(/^(mock:[a-zA-Z0-9_/-]+|https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/[1-9]\d*)$/.test(input.issue), 'invalid canonical issue');
    const provider = input.provider ?? 'mock', budget = input.budget ?? 1, attempts = input.maxAttempts ?? 12;
    invariant(['mock','codex','claude','opencode'].includes(provider), 'invalid provider');
    invariant(Number.isFinite(budget) && budget > 0 && Number.isInteger(attempts) && attempts > 0, 'invalid limits');
    if (input.plan !== undefined) {
      const plan = input.plan as unknown;
      invariant(plan && typeof plan === 'object' && !Array.isArray(plan), 'invalid execution plan');
      const roles = (plan as {roles?: unknown}).roles;
      if (roles !== undefined) {
        invariant(roles && typeof roles === 'object' && !Array.isArray(roles), 'invalid role plan');
        for (const [role, entry] of Object.entries(roles)) {
          invariant(['planner','builder','evaluator','finish','pm'].includes(role), 'invalid plan role');
          invariant(entry && typeof entry === 'object' && !Array.isArray(entry), 'invalid role selection');
          const selection = entry as {provider?: unknown; account?: unknown; model?: unknown};
          invariant(typeof selection.provider === 'string' && ['mock','codex','claude','opencode'].includes(selection.provider), 'invalid plan provider');
          invariant(selection.account === undefined || selection.account === null || (typeof selection.account === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(selection.account)), 'invalid plan account');
          invariant(selection.model === undefined || selection.model === null || (typeof selection.model === 'string' && selection.model.length > 0 && selection.model.length <= 200 && !/[\0\r\n]/.test(selection.model)), 'invalid plan model');
        }
      }
      const timeout = (plan as {timeoutMs?: unknown}).timeoutMs;
      invariant(timeout === undefined || (Number.isInteger(timeout) && (timeout as number) >= 30_000 && (timeout as number) <= 1_800_000), 'invalid plan timeout');
      invariant((plan as {allowUnattended?: unknown}).allowUnattended === undefined || typeof (plan as {allowUnattended?: unknown}).allowUnattended === 'boolean', 'invalid unattended flag');
    }
    this.tx(() => {
      const issue=input.issue.startsWith('https:')?input.issue.toLowerCase():input.issue;
      this.db.prepare('INSERT INTO tasks(id,project,issue,prompt,provider,budget,max_attempts,plan) VALUES(?,?,?,?,?,?,?,?)').run(input.id,input.project,issue,input.prompt,provider,budget,attempts,input.plan===undefined?null:JSON.stringify(input.plan));
      for (const dep of input.dependencies ?? []) { invariant(dep !== input.id, 'self dependency'); this.db.prepare('INSERT INTO dependencies VALUES(?,?)').run(input.id,dep); }
      this.event(input.id,'created',input);
    });
  }
  task(id: string): Task { const t = this.db.prepare('SELECT * FROM tasks WHERE id=?').get(id) as unknown as Task; invariant(t, 'unknown task'); return t; }
  projects(): Project[] { return this.db.prepare('SELECT * FROM projects ORDER BY priority DESC,id').all() as unknown as Project[]; }
  tasks(project?: string): Task[] { return this.db.prepare(`SELECT * FROM tasks ${project ? 'WHERE project=?' : ''} ORDER BY id`).all(...(project ? [project] : [])) as unknown as Task[]; }
  acquireController(owner: string, now = Date.now(), ttl = 30_000): boolean {
    return this.tx(() => {
      const r = this.db.prepare('SELECT * FROM controller WHERE id=1').get() as {owner: string; expires: number} | undefined;
      if (r && r.owner !== owner && r.expires > now) return false;
      this.db.prepare('INSERT OR REPLACE INTO controller VALUES(1,?,?)').run(owner, now + ttl); return true;
    });
  }
  releaseController(owner: string) { this.db.prepare('DELETE FROM controller WHERE owner=?').run(owner); }
  claim(owner: string, globalSlots = 4, now = Date.now(), ttl = 30_000, reserve = .05, onlyTaskIds?: string[]): Task | null {
    invariant(Number.isFinite(reserve) && reserve > 0 && Number.isInteger(globalSlots) && globalSlots > 0, 'invalid admission limits');
    invariant(onlyTaskIds === undefined || (Array.isArray(onlyTaskIds) && onlyTaskIds.every((id) => typeof id === 'string' && id.length > 0)), 'invalid task scope');
    return this.tx(() => {
      const lock = this.db.prepare('SELECT * FROM controller WHERE id=1').get() as {owner: string; expires: number} | undefined;
      invariant(lock?.owner === owner && lock.expires > now, 'controller fenced');
      for(const exhausted of this.db.prepare("SELECT id FROM tasks WHERE state='ready' AND control='run' AND (spent+?>budget OR attempt>=max_attempts)").all(reserve)) {
        this.db.prepare("UPDATE tasks SET state='waiting_human' WHERE id=?").run(exhausted.id);
        this.db.prepare('INSERT INTO decisions(id,task,payload) VALUES(?,?,?)').run(randomUUID(),exhausted.id,JSON.stringify({problem:'남은 실행 예산 또는 시도 횟수가 부족합니다.',impact:'이 작업만 대기합니다.',options:['한도 검토','취소'],recommendation:'한도 검토',reason:'예산을 자동으로 늘리지 않습니다.'}));
      }
      const active = Number((this.db.prepare("SELECT count(*) n FROM tasks WHERE state IN ('running','recovering','cleanup')").get()!).n);
      if (active >= globalSlots) return null;
      const scope = onlyTaskIds && onlyTaskIds.length ? ` AND t.id IN (${onlyTaskIds.map(() => '?').join(',')})` : '';
      const task = this.db.prepare(`SELECT t.* FROM projects p JOIN tasks t ON t.project=p.id
        WHERE t.state='ready' AND t.control='run' AND p.paused=0
        AND t.attempt<t.max_attempts AND t.spent+?<=t.budget${scope}
        AND (SELECT count(*) FROM tasks a WHERE a.project=p.id AND a.state IN ('running','recovering','cleanup'))<p.slots
        AND NOT EXISTS(SELECT 1 FROM dependencies d JOIN tasks dt ON d.dependency=dt.id WHERE d.task=t.id AND dt.state!='done')
        ORDER BY p.priority DESC,t.rowid LIMIT 1`).get(reserve, ...(onlyTaskIds ?? [])) as unknown as Task | undefined;
      if (!task) return null;
      const lease = randomUUID();
      this.db.prepare("UPDATE tasks SET state='running',owner=?,lease=?,expires=?,reserve=?,attempt=attempt+1 WHERE id=?").run(owner,lease,now+ttl,reserve,task.id);
      this.event(task.id,'assigned',{owner,lease,role:task.role}); return this.task(task.id);
    });
  }
  heartbeat(task: string, lease: string, now = Date.now(), ttl = 30_000) {
    const n = this.db.prepare("UPDATE tasks SET expires=? WHERE id=? AND lease=? AND state='running' AND expires>?").run(now+ttl,task,lease,now).changes;
    invariant(n === 1, 'stale lease');
  }
  recover(now = Date.now()) {
    return this.tx(() => {
      const tasks = this.db.prepare("SELECT id FROM tasks WHERE state='running' AND expires<=?").all(now);
      for (const t of tasks) { this.db.prepare("UPDATE tasks SET state='recovering' WHERE id=?").run(t.id); this.event(String(t.id),'lease_expired',{action:'verify worker exit before retry'}); }
      return tasks.length;
    });
  }
  result(h: Handoff, now = Date.now()): {acknowledged: boolean; duplicate: boolean} {
    validateHandoff(h);
    return this.tx(() => {
      const prior = this.db.prepare('SELECT payload FROM results WHERE lease=?').get(h.lease);
      if (prior) { invariant(prior.payload === JSON.stringify(h), 'conflicting result replay'); return {acknowledged:true,duplicate:true}; }
      const t = this.task(h.taskId);
      invariant(t.lease === h.lease && t.state === 'running' && t.expires! > now && t.role === h.role, 'stale or mismatched result');
      this.db.prepare('INSERT INTO results VALUES(?,?,?,0)').run(h.lease,h.taskId,JSON.stringify(h));
      // Unknown usage consumes the reservation, never silently becomes free.
      this.db.prepare("UPDATE tasks SET state='cleanup',spent=spent+?,reserve=0,session=? WHERE id=?").run(h.cost ?? t.reserve,h.session,t.id);
      if (h.outcome === 'human') this.db.prepare('INSERT INTO decisions(id,task,payload) VALUES(?,?,?)').run(randomUUID(),t.id,JSON.stringify(h.decision));
      this.db.prepare('UPDATE results SET acknowledged=1 WHERE lease=?').run(h.lease);
      this.event(t.id,'result_stored',{lease:h.lease,outcome:h.outcome});
      return {acknowledged:true,duplicate:false};
    });
  }
  resources(task?: string): Resource[] { return this.db.prepare(`SELECT * FROM resources ${task ? 'WHERE task=?' : ''}`).all(...(task ? [task] : [])) as unknown as Resource[]; }
  own(r: Omit<Resource,'status'>) { const t = this.task(r.task); invariant(t.lease === r.lease && t.state === 'running', 'resource lease mismatch'); this.db.prepare('INSERT INTO resources VALUES(?,?,?,?,?,?,?)').run(r.id,r.task,r.lease,r.kind,r.path,r.identity,'owned'); }
  releaseResource(id: string, identity: string, status: 'released' | 'preserved') {
    const resource=this.db.prepare('SELECT kind FROM resources WHERE id=? AND identity=?').get(id,identity);
    invariant(resource && (status!=='preserved'||resource.kind!=='process'),'resource ownership mismatch or process still live');
    invariant(this.db.prepare("UPDATE resources SET status=? WHERE id=? AND identity=? AND status='owned'").run(status,id,identity).changes === 1,'resource ownership mismatch');
  }
  finishCleanup(id: string) {
    this.tx(() => {
      const t=this.task(id); invariant(['cleanup','recovering'].includes(t.state), 'not awaiting cleanup');
      invariant(!this.resources(id).some(r=>r.status==='owned'), 'owned resources remain');
      const stored=this.db.prepare('SELECT payload FROM results WHERE lease=?').get(t.lease);
      invariant(stored || t.state==='recovering', 'missing result');
      let state='ready', role=t.role, failures=t.failures, last=t.last_failure;
      if (!stored) { failures++; last='worker_lost'; }
      else {
        const h=JSON.parse(String(stored.payload)) as Handoff;
        if (h.outcome==='human') state='waiting_human';
        else if (h.outcome==='fail') { failures = h.failure!.code===last ? failures+1 : 1; last=h.failure!.code; role=h.failure!.route; }
        else { if(t.role==='evaluator'){failures=0;last=null;} role=successRole[t.role]; if(t.role==='finish') state='done'; }
      }
      if (t.control==='cancel') state='cancelled';
      const recoveryCost = stored ? 0 : t.reserve;
      if(state==='ready' && (failures>=3 || t.attempt>=t.max_attempts || t.spent+recoveryCost>=t.budget)) {
        state='waiting_human'; role='pm';
        this.db.prepare('INSERT INTO decisions(id,task,payload) VALUES(?,?,?)').run(randomUUID(),id,JSON.stringify({problem:'반복 실패 또는 실행 한도 도달',impact:'이 작업만 대기합니다.',options:['원인 재검토','취소'],recommendation:'원인 재검토',reason:'자동 재시도를 제한합니다.'}));
      }
      this.db.prepare('UPDATE tasks SET state=?,role=?,failures=?,last_failure=?,lease=NULL,owner=NULL,expires=NULL,spent=spent+?,reserve=0 WHERE id=?').run(state,role,failures,last,recoveryCost,id);
      this.event(id,'cleanup_complete',{state,role});
    });
  }
  control(id: string, command: 'pause'|'resume'|'cancel') {
    invariant(['pause','resume','cancel'].includes(command),'invalid control');
    this.tx(()=>{ const t=this.task(id); invariant(!['done','cancelled'].includes(t.state),'terminal task');
      this.db.prepare('UPDATE tasks SET control=? WHERE id=?').run(command==='resume'?'run':command,id);
      if(command==='cancel' && ['ready','waiting_human'].includes(t.state)) this.db.prepare("UPDATE tasks SET state='cancelled' WHERE id=?").run(id);
      this.event(id,'user_control',{command}); });
  }
  pauseProject(id: string, paused: boolean) { invariant(this.db.prepare('UPDATE projects SET paused=? WHERE id=?').run(Number(paused),id).changes===1,'unknown project'); }
  decide(id: string, answer: string, actor: string,source?:{type:string;data:unknown}) {
    this.tx(()=>{ const d=this.db.prepare('SELECT * FROM decisions WHERE id=?').get(id); invariant(d && !d.answer,'unknown/resolved decision');
      invariant(actor.trim() && JSON.parse(String(d.payload)).options.includes(answer),'invalid decision');
      const t=this.task(String(d.task)); invariant(t.state==='waiting_human','task not waiting');
      this.db.prepare('UPDATE decisions SET answer=?,actor=?,at=? WHERE id=?').run(answer,actor,Date.now(),id);
      this.db.prepare("UPDATE tasks SET state=?,control='run' WHERE id=?").run(answer==='취소'?'cancelled':'ready',t.id);
      this.event(t.id,'human_decision',{id,answer,actor});if(source)this.event(t.id,source.type,source.data); });
  }
  decisions() { return this.db.prepare('SELECT * FROM decisions WHERE answer IS NULL').all(); }
  logs(task?: string) { return this.db.prepare(`SELECT * FROM events ${task?'WHERE task=?':''} ORDER BY id`).all(...(task?[task]:[])); }
}
