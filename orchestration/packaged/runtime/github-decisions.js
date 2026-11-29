import { invariant } from './types.js';
export async function importGitHubDecisions(store, transport, bindings) {
    invariant(bindings.length <= 20, 'at most twenty bound decisions');
    const results = [];
    // A reply must not become unambiguous merely because an earlier binding was answered in this batch.
    const pendingByIssue = new Map();
    for (const row of store.decisions()) {
        const issue = store.task(String(row.task)).issue;
        pendingByIssue.set(issue, (pendingByIssue.get(issue) ?? 0) + 1);
    }
    for (const b of bindings) {
        invariant(/^[a-zA-Z0-9-]{1,100}$/.test(b.decisionId) && Number.isSafeInteger(b.allowedUserId) && b.allowedUserId > 0 && Number.isSafeInteger(b.requestCommentId) && b.requestCommentId > 0 && Number.isFinite(Date.parse(b.requestedAt)), 'explicit decision request and human identity required');
        const d = store.decisions().find(d => d.id === b.decisionId);
        if (!d)
            continue;
        const task = store.task(String(d.task));
        invariant(task.issue === `https://github.com/${b.repo.toLowerCase()}/issues/${b.issue}`, 'decision/Issue mismatch');
        const choices = JSON.parse(String(d.payload)).options;
        let comments;
        try {
            const fetched = await transport.issueComments(b.repo, b.issue);
            invariant(Array.isArray(fetched) && fetched.length <= 1000 && fetched.every(c => c && typeof c === 'object'), 'invalid comments response');
            comments = fetched;
        }
        catch {
            results.push({ decision: b.decisionId, state: 'request-unavailable-preserved' });
            continue;
        }
        const request = comments.find(c => c.id === b.requestCommentId);
        if (request?.created_at !== b.requestedAt || request.html_url !== `https://github.com/${b.repo}/issues/${b.issue}#issuecomment-${b.requestCommentId}`) {
            results.push({ decision: b.decisionId, state: 'request-unverified-preserved' });
            continue;
        }
        // Plain choice is sufficient only when this Issue has exactly one pending decision,
        // including decisions not listed in the caller's bindings. No natural-language guessing.
        const unique = pendingByIssue.get(task.issue) === 1;
        const matches = comments.filter(c => Number.isSafeInteger(c.id) && c.id > b.requestCommentId && c.user?.id === b.allowedUserId && c.user.type === 'User' && Date.parse(c.created_at) >= Date.parse(b.requestedAt) && typeof c.body === 'string' && c.body.length <= 500).flatMap(c => { const prefix = `UAH ${b.decisionId}: `, answer = c.body.startsWith(prefix) ? c.body.slice(prefix.length).trim() : unique ? c.body.trim() : null; return answer && choices.includes(answer) ? [{ comment: c, answer }] : []; });
        const distinct = new Set(matches.map(m => m.answer));
        if (distinct.size > 1) {
            results.push({ decision: b.decisionId, state: 'ambiguous-preserved' });
            continue;
        }
        if (!matches.length)
            continue;
        const m = matches.sort((a, b) => a.comment.id - b.comment.id)[0];
        store.decide(b.decisionId, m.answer, 'github:' + m.comment.user.login, { type: 'github_decision_imported', data: { decision: b.decisionId, commentId: m.comment.id, url: `https://github.com/${b.repo}/issues/${b.issue}#issuecomment-${m.comment.id}`, actor: 'github:' + m.comment.user.login, answer: m.answer } });
        results.push({ decision: b.decisionId, state: 'answered', commentId: m.comment.id });
    }
    return results;
}
