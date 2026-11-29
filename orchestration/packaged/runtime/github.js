import { ProcessRunner } from './process.js';
import { invariant } from './types.js';
import { randomUUID, createHash } from 'node:crypto';
const isProjectOperation = (op) => op.kind === 'card' || op.kind === 'field';
export function creationIdentity(op) {
    if (isProjectOperation(op))
        return null;
    const parts = op.kind === 'pr' ? [op.kind, op.repo.toLowerCase(), op.head, op.base] : [op.kind, op.repo.toLowerCase(), op.taskKey ?? [op.title, op.body]];
    return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}
export function authorize(policy, op) {
    invariant(policy.write === true && policy.testRepositories.includes(op.repo), 'GitHub writes disabled or repository not explicitly allowlisted');
    invariant(/^[\w.-]+\/[\w.-]+$/.test(op.repo), 'invalid repository');
    if (isProjectOperation(op)) {
        invariant(policy.testProjects.includes(op.project), 'test project not explicitly allowlisted');
        invariant([op.content, op.field, ...(op.kind === 'card' ? [op.option] : [])].every(x => typeof x === 'string' && x.length > 0), 'invalid card identifiers');
        if (op.kind === 'field')
            invariant(op.value && Object.keys(op.value).length === 1 && (('text' in op.value && typeof op.value.text === 'string') || ('singleSelectOptionId' in op.value && typeof op.value.singleSelectOptionId === 'string' && op.value.singleSelectOptionId.length > 0)), 'invalid field value');
    }
    if (op.kind === 'pr')
        invariant(Number.isSafeInteger(op.issue) && op.issue > 0 && /^[\w./-]+$/.test(op.head) && /^[\w./-]+$/.test(op.base), 'invalid PR references');
    if (!isProjectOperation(op))
        invariant(op.title.trim() && op.body.trim(), 'title/body required');
    if (op.kind === 'issue' && op.taskKey !== undefined)
        invariant(/^[\w-]{1,100}$/.test(op.taskKey), 'invalid issue task key');
}
export class GitHubOutbox {
    store;
    policy;
    transport;
    constructor(store, policy, transport) {
        this.store = store;
        this.policy = policy;
        this.transport = transport;
    }
    enqueue(key, op) {
        invariant(/^[\w-]{1,100}$/.test(key), 'invalid idempotency key');
        authorize(this.policy, op);
        return this.store.tx(() => {
            const existing = this.store.db.prepare('SELECT payload FROM outbox WHERE id=?').get(key);
            if (existing) {
                invariant(existing.payload === JSON.stringify(op), 'idempotency key payload mismatch');
                return key;
            }
            const identity = creationIdentity(op);
            if (identity)
                for (const row of this.store.db.prepare("SELECT id,payload FROM outbox WHERE json_extract(payload,'$.kind') IN ('issue','pr')").all()) {
                    if (creationIdentity(JSON.parse(String(row.payload))) === identity) {
                        invariant(row.payload === JSON.stringify(op), 'logical creation already exists with different payload; reconcile it explicitly');
                        return String(row.id);
                    }
                }
            if (isProjectOperation(op))
                this.store.db.prepare("UPDATE outbox SET state='superseded' WHERE json_extract(payload,'$.kind') IN ('card','field') AND json_extract(payload,'$.project')=? AND json_extract(payload,'$.content')=? AND json_extract(payload,'$.field')=?").run(op.project, op.content, op.field);
            this.store.db.prepare('INSERT INTO outbox(id,payload) VALUES(?,?)').run(key, JSON.stringify(op));
            return key;
        });
    }
    async flush(now = Date.now()) {
        // One claimed row at a time. A process crash leaves `sending`: reconcile only, never blindly recreate.
        const owner = randomUUID();
        const acquired = this.store.tx(() => { const lock = this.store.db.prepare('SELECT * FROM sync_lock WHERE id=1').get(); if (lock && Number(lock.expires) > Date.now())
            return false; this.store.db.prepare('INSERT OR REPLACE INTO sync_lock VALUES(1,?,?)').run(owner, Date.now() + 300_000); return true; });
        if (!acquired)
            return;
        const active = () => { const lock = this.store.db.prepare('SELECT owner,expires FROM sync_lock WHERE id=1').get(); return lock?.owner === owner && Number(lock.expires) > Date.now(); };
        const fence = () => invariant(active(), 'outbox sync lease lost');
        try {
            const rows = this.store.db.prepare("SELECT * FROM outbox WHERE state!='superseded' AND (state!='done' OR json_extract(payload,'$.kind') IN ('card','field')) AND next_at<=? ORDER BY rowid").all(now);
            for (const row of rows) {
                fence();
                this.store.db.prepare('UPDATE sync_lock SET expires=? WHERE owner=?').run(Date.now() + 300_000, owner);
                if (this.store.db.prepare('SELECT state FROM outbox WHERE id=?').get(row.id)?.state === 'superseded')
                    continue;
                const op = JSON.parse(String(row.payload));
                authorize(this.policy, op);
                const key = String(row.id);
                try {
                    const found = await this.transport.find(key, op);
                    fence();
                    if (found) {
                        this.store.db.prepare("UPDATE outbox SET state='done',error=NULL WHERE id=? AND state!='superseded'").run(key);
                        continue;
                    }
                    if (row.state === 'sending' || row.state === 'uncertain') {
                        if (!isProjectOperation(op))
                            continue; // uncertain creation requires reconciliation, never blind recreation
                        this.store.db.prepare("UPDATE outbox SET state='pending' WHERE id=? AND state IN ('sending','uncertain')").run(key);
                    }
                    if (row.state === 'done' && isProjectOperation(op))
                        this.store.db.prepare("UPDATE outbox SET state='pending' WHERE id=? AND state='done'").run(key);
                    const claimed = this.store.db.prepare("UPDATE outbox SET state='sending',attempts=attempts+1 WHERE id=? AND state='pending'").run(key).changes;
                    if (!claimed)
                        continue;
                    try {
                        await this.transport.apply(key, op);
                        fence();
                    }
                    catch (e) {
                        if (!active())
                            return;
                        this.store.db.prepare("UPDATE outbox SET state='uncertain',next_at=?,error=? WHERE id=? AND state='sending'").run(now, String(e), key);
                        continue;
                    }
                    const observed = await this.transport.find(key, op);
                    fence();
                    invariant(observed, 'remote postcondition not observed');
                    this.store.db.prepare("UPDATE outbox SET state='done',error=NULL WHERE id=? AND state!='superseded'").run(key);
                }
                catch (e) {
                    if (!active())
                        return;
                    this.store.db.prepare("UPDATE outbox SET next_at=?,error=? WHERE id=? AND state!='superseded'").run(now + Math.min(60_000, 1000 * 2 ** Number(row.attempts)), String(e), key);
                }
            }
        }
        finally {
            this.store.db.prepare('DELETE FROM sync_lock WHERE owner=?').run(owner);
        }
    }
}
// gh retains credentials in its existing secure storage; no token is read or copied by this adapter.
export class GhTransport {
    policy;
    environment;
    runner;
    constructor(policy = { write: false, testRepositories: [], testProjects: [] }, environment, runner = new ProcessRunner()) {
        this.policy = policy;
        this.environment = environment;
        this.runner = runner;
    }
    async api(endpoint, body) {
        const args = ['api', endpoint, ...(body ? ['--method', 'POST', '--input', '-'] : ['--paginate', '--slurp'])];
        const r = await this.runner.run('gh', args, { cwd: process.cwd(), env: this.environment, stdin: body ? JSON.stringify(body) : undefined, timeoutMs: 30_000, maxBytes: 4 * 1024 * 1024 });
        invariant(r.code === 0 && !r.timedOut && !r.descendantPipes, 'GitHub API request failed (details withheld to protect credentials)');
        const parsed = JSON.parse(r.stdout);
        invariant(!parsed.errors, 'GraphQL returned errors');
        return parsed;
    }
    async graphql(query, variables) { return (await this.api('graphql', { query, variables })).data; }
    async issueComments(repo, issue) {
        invariant(this.policy.testRepositories.includes(repo) && /^[\w.-]+\/[\w.-]+$/.test(repo) && Number.isSafeInteger(issue) && issue > 0, 'explicit test issue required');
        const pages = await this.api(`repos/${repo}/issues/${issue}/comments?per_page=100`);
        invariant(Array.isArray(pages), 'invalid comments response');
        return pages.flat();
    }
    async find(key, op) {
        if (!isProjectOperation(op)) {
            const pages = await this.api(`repos/${op.repo}/${op.kind === 'pr' ? 'pulls' : 'issues'}?state=all&per_page=100`);
            return pages.flat().some((x) => String(x.body).includes(`<!-- uah:${key} -->`) || String(x.body).includes(`<!-- uah-creation:${creationIdentity(op)} -->`) || (op.kind === 'pr' && x.head?.label === `${op.repo.split('/')[0]}:${op.head}` && x.base?.ref === op.base));
        }
        const data = await this.cardData(op);
        const actual = data.item?.fieldValues.nodes.find((x) => x.field?.id === op.field);
        return op.kind === 'card' ? actual?.optionId === op.option : 'text' in op.value ? actual?.text === op.value.text : actual?.optionId === op.value.singleSelectOptionId;
    }
    async cardData(op) {
        const data = await this.graphql(`query($content:ID!,$project:ID!){node(id:$content){... on Issue{id repository{nameWithOwner}}} project:node(id:$project){... on ProjectV2{id fields(first:100){nodes{... on ProjectV2Field{id name dataType} ... on ProjectV2SingleSelectField{id name dataType options{id}}} pageInfo{hasNextPage}} items(first:100){nodes{id content{... on Issue{id}} fieldValues(first:100){nodes{... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2FieldCommon{id}}} ... on ProjectV2ItemFieldSingleSelectValue{optionId field{... on ProjectV2FieldCommon{id}}}} pageInfo{hasNextPage}}} pageInfo{hasNextPage}}}}}`, { content: op.content, project: op.project });
        invariant(data.node?.repository?.nameWithOwner?.toLowerCase() === op.repo.toLowerCase(), 'card repository mismatch');
        invariant(data.project && !data.project.items.pageInfo.hasNextPage && !data.project.fields.pageInfo.hasNextPage, 'project too large; pagination required before mutation');
        const field = data.project.fields.nodes.find((x) => x.id === op.field);
        if (op.kind === 'card')
            invariant(field?.name === 'Status' && field.options?.some((x) => x.id === op.option), 'unknown Status option');
        else if ('text' in op.value)
            invariant(field?.dataType === 'TEXT', 'field is not text');
        else {
            const option = op.value.singleSelectOptionId;
            invariant(field?.options?.some((x) => x.id === option), 'unknown select option');
        }
        const item = data.project.items.nodes.find((x) => x.content?.id === op.content);
        invariant(!item?.fieldValues.pageInfo.hasNextPage, 'item fields require pagination');
        return { item };
    }
    async apply(key, op) {
        authorize(this.policy, op);
        const marker = `\n\n<!-- uah:${key} -->\n<!-- uah-creation:${creationIdentity(op)} -->`;
        if (op.kind === 'issue') {
            await this.api(`repos/${op.repo}/issues`, { title: op.title, body: op.body + marker });
            return;
        }
        if (op.kind === 'pr') {
            await this.api(`repos/${op.repo}/pulls`, { title: op.title, body: `${op.body}\n\n관련 Issue: #${op.issue}${marker}`, head: op.head, base: op.base, draft: true });
            return;
        }
        let item = (await this.cardData(op)).item?.id;
        if (!item)
            item = (await this.graphql('mutation($project:ID!,$content:ID!){addProjectV2ItemById(input:{projectId:$project,contentId:$content}){item{id}}}', { project: op.project, content: op.content })).addProjectV2ItemById.item.id;
        await this.graphql('mutation($project:ID!,$item:ID!,$field:ID!,$value:ProjectV2FieldValue!){updateProjectV2ItemFieldValue(input:{projectId:$project,itemId:$item,fieldId:$field,value:$value}){projectV2Item{id}}}', { project: op.project, item, field: op.field, value: op.kind === 'card' ? { singleSelectOptionId: op.option } : op.value });
    }
}
export function evidenceMarkdown(input) {
    if (input.visual) {
        invariant(input.before && input.after && input.conditions, 'same-condition Before/After evidence required');
        for (const url of [input.before, input.after, input.motion].filter(Boolean))
            invariant(/^https:\/\//.test(url), 'remote evidence URL required');
        return `조건: ${input.conditions}\n\n| Before — 수정 전 | After — 수정 후 |\n|---|---|\n| ![수정 전 실제 화면](${input.before}) | ![수정 후 실제 화면](${input.after}) |${input.motion ? '\n\n동작: ' + input.motion : ''}`;
    }
    invariant(input.tests?.length, 'nonvisual evidence required');
    return `화면 변경: 해당 없음\n\n${input.tests.join('\n')}`;
}
export function statusSync(box, bindings) {
    return (task) => {
        const binding = bindings[task.id];
        if (!binding)
            return;
        const expected = `https://github.com/${binding.repo.toLowerCase()}/issues/`;
        invariant(task.issue.startsWith(expected), 'task/board binding repository mismatch');
        const event = box.store.db.prepare('SELECT max(id) id FROM events WHERE task=?').get(task.id).id;
        box.enqueue(`state-${task.id}-${event}`, { kind: 'card', repo: binding.repo, project: binding.project, content: binding.content, field: binding.field, option: binding.options[task.state] });
    };
}
