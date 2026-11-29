// Implementation/verification are local facts. Merge/deployment require separate external evidence.
export function deliveryStatus(store, id, external) {
    const task = store.task(id);
    const rows = store.db.prepare('SELECT payload FROM results WHERE task=? ORDER BY rowid').all(id).map(x => JSON.parse(String(x.payload)));
    let builder = -1, evaluator = -1;
    rows.forEach((row, index) => { if (row.role === 'builder')
        builder = index; if (row.role === 'evaluator')
        evaluator = index; });
    return { task: id, implementation: builder >= 0 && rows[builder].outcome === 'pass' ? 'complete' : 'pending', verification: evaluator > builder && rows[evaluator].outcome === 'pass' ? 'complete' : 'pending', cleanup: task.state === 'done' ? 'complete' : 'pending', merge: external?.merged === true ? 'complete' : external?.merged === false ? 'not_merged' : 'unknown', deployment: external?.deployed === true ? 'complete' : external?.deployed === false ? 'not_deployed' : 'unknown', externalEvidence: external?.evidenceUrl ?? null };
}
