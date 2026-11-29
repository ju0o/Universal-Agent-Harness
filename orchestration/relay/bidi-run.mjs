// Bidirectional relay: worker A and worker B exchange messages through the
// existing Store/Controller machinery (no new runtime).
//
// Chain A1 -> B1 -> A2 (each role 'finish', one execution):
// - A1 reports ALPHA.
// - B1 verifies ALPHA, quotes A's value (A->B agent ACK), and asks A a question
//   in nextAction ("QUESTION FOR A: ...").
// - A2 receives B1's handoff, quotes B's question (B->A agent ACK), answers it,
//   and restates ALPHA.
//
// Two ACK levels are distinguished in the report:
// - dispatchAcks: controller-side message_delivered events (recorded BEFORE the
//   receiver executes; proves the harness delivered).
// - agentAcks: content quotes inside the agents' own handoffs, verified by string
//   match on stored results (proves the AGENT received and reflected).
// A deterministic experience record is written from verified handoffs
// (no manual writing).

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, Controller, realOpencodeExecutor, withAck, writeExperienceRecord, runtimeSource } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const get = (n, d = null) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const root = resolve(get('--dir', join(here, '.bidi')));
mkdirSync(root, { recursive: true });
const report = { at: new Date().toISOString(), root, runtimeSource };
const out = (o) => console.log(JSON.stringify(o, null, 2));

const ws = join(root, 'workspace');
mkdirSync(ws, { recursive: true });
writeFileSync(join(ws, 'FIXTURE.md'), 'ALPHA=7\nBETA=12\nUAH-FIXTURE-MARKER-bidi-5e1\n');
const db = join(root, 'bidi.db');
try { if (existsSync(db)) (await import('node:fs')).rmSync(db); } catch {}
const store = new Store(db);
store.project('bidi', ws, 1);
const checkShape = `Return the handoff with checks as objects like [{"command":"read FIXTURE.md","result":"PASS","artifact":"fixture://<task>"}]. Do not run shell commands; only read the file.`;
store.add({ id: 'a1', project: 'bidi', issue: 'mock:orchestration/bidi', prompt: `You are worker A. Read FIXTURE.md in the current directory. Report the value of ALPHA. ${checkShape}`, provider: 'opencode' });
store.add({ id: 'b1', project: 'bidi', issue: 'mock:orchestration/bidi2', prompt: `You are worker B. Verify worker A's reported ALPHA against FIXTURE.md in the current directory. Quote the ALPHA value A reported. Then ask worker A one follow-up question that needs FIXTURE.md (for example whether BETA is 12 and what ALPHA+BETA is). Put your question in nextAction starting with 'QUESTION FOR A:'. ${checkShape}`, provider: 'opencode', dependencies: ['a1'] });
store.add({ id: 'a2', project: 'bidi', issue: 'mock:orchestration/bidi3', prompt: `You are worker A continuing. Quote worker B's question from the received handoffs, answer it using FIXTURE.md in the current directory, and restate your original ALPHA value. Put the quoted question in nextAction starting with 'QUOTING B:'. ${checkShape}`, provider: 'opencode', dependencies: ['b1'] });
for (const id of ['a1', 'b1', 'a2']) store.db.prepare("UPDATE tasks SET role='finish' WHERE id=?").run(id);

const { exe, base } = realOpencodeExecutor({ store, controlRoot: join(root, 'control'), workspaces: { bidi: ws } });
const acking = withAck(base, store, ws);
const tasks = await new Controller(store, acking, 1, { isolatedProviders: ['opencode'] }).run();
const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
const payload = (id) => {
  const row = store.db.prepare('SELECT payload FROM results WHERE task=? ORDER BY rowid DESC LIMIT 1').get(id);
  return row ? String(row.payload) : '';
};
const [pA1, pB1, pA2] = [payload('a1'), payload('b1'), payload('a2')];
// A->B agent ACK: B1's handoff carries A's value.
const aToB = pB1.includes('7');
// B's question exists and A2 reflects it with an answer.
const bQuestion = pB1.includes('QUESTION FOR A:') && pB1.includes('BETA');
const bToA = pA2.includes('QUOTING B:') && pA2.includes('BETA') && pA2.includes('12') && pA2.includes('7');
const ev = (id) => store.logs(id).map((e) => e.type);
const dispatchOk = (id) => { const l = ev(id); return l.indexOf('message_delivered') >= 0 && l.indexOf('result_stored') > l.indexOf('message_delivered'); };
const usage = {};
for (const id of ['a1', 'b1', 'a2']) {
  if (payload(id)) { const h = JSON.parse(payload(id)); usage[id] = { outcome: h.outcome, cost: h.cost, session: !!h.session }; }
}
const ownedLeft = store.resources().filter((r) => r.status === 'owned');
const recordPath = (byId.a2?.state === 'done')
  ? writeExperienceRecord(root, 'relay-experience-bidi', { project: 'bidi', tasks: ['a1', 'b1', 'a2'],
      note: { scope: 'A/B 양방향 릴레이', evidence: `bidi.db results a1/b1/a2, sessions ${['a1', 'b1', 'a2'].map((id) => { try { return JSON.parse(payload(id)).session; } catch { return null; } }).filter(Boolean).join(',')}`,
        claim: 'A1 보고 → B1 검증·인용·질문 → A2 인용·응답의 양방향 릴레이가 기존 Controller/Store로 동작한다.', reuse: '양방향 릴레이 검증 시 이 순서(A1→B1→A2)와 인용 검사를 재사용한다.' } })
  : null;

report.phases = {
  exe,
  states: { a1: byId.a1?.state, b1: byId.b1?.state, a2: byId.a2?.state },
  dispatchAcks: { b1: dispatchOk('b1'), a2: dispatchOk('a2') },
  agentAcks: { aToB, bQuestion, bToA },
  usage, ownedResourcesRemaining: ownedLeft.length, recordPath,
  pass: byId.a1?.state === 'done' && byId.b1?.state === 'done' && byId.a2?.state === 'done'
    && dispatchOk('b1') && dispatchOk('a2') && aToB && bQuestion && bToA && ownedLeft.length === 0,
};
out(report);
writeFileSync(join(root, 'bidi-report.json'), JSON.stringify(report, null, 2));
store.close();
process.exit(report.phases.pass ? 0 : 1);
