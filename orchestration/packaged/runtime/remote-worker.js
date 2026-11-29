import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { invariant, validateHandoff } from './types.js';
const MAX_FRAME = 262_144;
const MAX_RECORD = 1_048_576;
const LOCK_NAME = '.uah-remote-workspace.lock';
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
function code(error) { return error instanceof ProtocolError ? error.message : 'storage-or-callback-error'; }
class ProtocolError extends Error {
}
function requireThat(value, message) { if (!value)
    throw new ProtocolError(message); }
function object(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
function label(value, name) { requireThat(typeof value === 'string' && value.length > 0 && value.length <= 512 && !/[\x00-\x1f\x7f]/.test(value), `invalid-${name}`); }
function bounded(value, fallback, max = 300_000) { const n = value ?? fallback; requireThat(Number.isInteger(n) && n >= 20 && n <= max, 'invalid-deadline'); return n; }
function canonical(value) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string')
        return JSON.stringify(value);
    if (typeof value === 'number') {
        requireThat(Number.isFinite(value), 'non-json-number');
        return JSON.stringify(value);
    }
    if (Array.isArray(value))
        return '[' + value.map(canonical).join(',') + ']';
    requireThat(object(value) && Object.getPrototypeOf(value) === Object.prototype, 'non-json-value');
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
function hash(value) { return createHash('sha256').update(canonical(value)).digest('hex'); }
function freeze(value) { if (value && typeof value === 'object') {
    for (const item of Object.values(value))
        freeze(item);
    Object.freeze(value);
} return value; }
function binding(assignment) {
    return { executionId: assignment.executionId, host: assignment.host, workspace: assignment.workspace, ownerRoot: assignment.ownerRoot, ownerId: assignment.ownerId, taskId: assignment.task.id, lease: assignment.task.lease };
}
function validateAssignment(value) {
    requireThat(object(value) && value.version === 1 && object(value.task), 'invalid-assignment');
    for (const key of ['executionId', 'host', 'workspace', 'ownerRoot', 'ownerId'])
        label(value[key], key);
    requireThat(idPattern.test(value.executionId) && idPattern.test(value.ownerId), 'invalid-execution-or-owner-id');
    requireThat(isAbsolute(value.workspace) && isAbsolute(value.ownerRoot), 'absolute-paths-required');
    label(value.task.id, 'task-id');
    label(value.task.lease, 'lease');
    requireThat(value.task.state === 'running' && ['planner', 'builder', 'evaluator', 'finish', 'pm'].includes(String(value.task.role)), 'assignment-not-running');
    requireThat(Buffer.byteLength(canonical(value)) < MAX_FRAME - 1024, 'assignment-too-large');
}
function privateStat(path, directory) {
    const stat = lstatSync(path);
    requireThat(!stat.isSymbolicLink() && (directory ? stat.isDirectory() : stat.isFile()), 'unsafe-state-path');
    if (process.platform !== 'win32')
        requireThat(stat.uid === process.getuid() && (stat.mode & 0o077) === 0, 'state-not-private');
    if (!directory)
        requireThat(stat.size <= MAX_RECORD, 'record-too-large');
    return stat;
}
function read(path) { privateStat(path, false); return JSON.parse(readFileSync(path, 'utf8')); }
function syncDirectory(path) {
    if (process.platform === 'win32')
        return;
    const fd = openSync(path, 'r');
    try {
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
}
function exclusive(path, value) {
    const data = canonical(value);
    requireThat(Buffer.byteLength(data) <= MAX_RECORD, 'record-too-large');
    const fd = openSync(path, 'wx', 0o600);
    try {
        writeFileSync(fd, data);
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
    syncDirectory(dirname(path));
}
function receiptWrite(path, receipt) {
    const temp = path + '.tmp-' + randomBytes(16).toString('hex');
    exclusive(temp, receipt);
    // Atomic, no replacement of an existing receipt. Partial files remain fail-closed.
    linkSync(temp, path);
    syncDirectory(dirname(path));
    unlinkSync(temp);
    syncDirectory(dirname(path));
}
function verifiedProof(value, a) {
    return object(value) && value.executionId === a.executionId && value.lease === a.task.lease && value.allExited === true && value.remaining === 0 && Array.isArray(value.evidence) && value.evidence.length > 0 && value.evidence.length <= 64 && value.evidence.every(e => typeof e === 'string' && e.length > 0 && e.length <= 4096);
}
export function validateRemoteReceipt(value, assignment) {
    validateAssignment(assignment);
    requireThat(object(value) && value.version === 1 && value.bindingHash === hash(assignment), 'receipt-binding-mismatch');
    for (const [key, expected] of Object.entries(binding(assignment)))
        requireThat(value[key] === expected, 'receipt-identity-mismatch');
    requireThat(['completed', 'aborted', 'failed', 'unverified'].includes(String(value.status)), 'invalid-receipt-status');
    label(value.reason, 'receipt-reason');
    label(value.startedAt, 'started-at');
    label(value.finishedAt, 'finished-at');
    requireThat(Number.isFinite(Date.parse(value.startedAt)) && Number.isFinite(Date.parse(value.finishedAt)), 'invalid-receipt-time');
    requireThat(object(value.cleanup) && typeof value.cleanup.verified === 'boolean' && typeof value.cleanup.workspaceReleased === 'boolean' && Array.isArray(value.cleanup.evidence), 'invalid-cleanup-record');
    if (value.cleanup.verified)
        requireThat(value.cleanup.workspaceReleased === true && verifiedProof({ ...value.cleanup, executionId: value.executionId, lease: value.lease }, assignment), 'invalid-cleanup-proof');
    else
        requireThat(value.cleanup.workspaceReleased === false && value.status === 'unverified' && value.cleanup.allExited === null && value.cleanup.remaining === null && value.cleanup.evidence.length === 0, 'unverified-cleanup-cannot-release');
    requireThat((value.status === 'unverified') === !value.cleanup.verified, 'receipt-status-cleanup-conflict');
    if (value.status === 'completed') {
        requireThat(value.cleanup.verified, 'completed-without-cleanup');
        validateHandoff(value.handoff);
        const handoff = value.handoff;
        requireThat(handoff.taskId === assignment.task.id && handoff.lease === assignment.task.lease && handoff.role === assignment.task.role, 'handoff-identity-mismatch');
    }
    else
        requireThat(value.handoff === null, 'noncompleted-handoff');
    requireThat(Buffer.byteLength(canonical(value)) < MAX_FRAME - 1024, 'receipt-too-large');
}
function prepare(options) {
    label(options.ownerRoot, 'owner-root');
    label(options.workspace, 'workspace');
    label(options.host, 'host');
    label(options.ownerId, 'owner-id');
    requireThat(idPattern.test(options.ownerId) && isAbsolute(options.ownerRoot) && isAbsolute(options.workspace), 'explicit-owner-and-paths-required');
    const workspace = realpathSync(options.workspace);
    requireThat(workspace === resolve(options.workspace) && !lstatSync(options.workspace).isSymbolicLink() && lstatSync(workspace).isDirectory() && dirname(workspace) !== workspace, 'unsafe-workspace');
    mkdirSync(options.ownerRoot, { recursive: true, mode: 0o700 });
    privateStat(options.ownerRoot, true);
    const root = realpathSync(options.ownerRoot);
    requireThat(root === resolve(options.ownerRoot) && root !== workspace && dirname(root) !== root, 'unsafe-owner-root');
    const owner = { version: 1, ownerRoot: root, ownerId: options.ownerId, host: options.host, workspace };
    const marker = join(root, 'owner.json');
    if (!existsSync(marker)) {
        requireThat(readdirSync(root).length === 0, 'unowned-nonempty-root');
        exclusive(marker, owner);
    }
    requireThat(canonical(read(marker)) === canonical(owner), 'owner-binding-mismatch');
    for (const name of ['executions', 'leases']) {
        const path = join(root, name);
        mkdirSync(path, { recursive: true, mode: 0o700 });
        privateStat(path, true);
    }
    return owner;
}
function assertOwner(owner) {
    privateStat(owner.ownerRoot, true);
    requireThat(realpathSync(owner.ownerRoot) === owner.ownerRoot && realpathSync(owner.workspace) === owner.workspace, 'owner-path-changed');
    requireThat(canonical(read(join(owner.ownerRoot, 'owner.json'))) === canonical(owner), 'owner-binding-mismatch');
    for (const name of ['executions', 'leases'])
        privateStat(join(owner.ownerRoot, name), true);
}
function release(owner, claim) {
    assertOwner(owner);
    const stat = privateStat(claim.lock, false);
    requireThat(stat.dev === claim.dev && stat.ino === claim.ino && readFileSync(claim.lock, 'utf8') === claim.content, 'workspace-lock-ownership-mismatch');
    unlinkSync(claim.lock);
    syncDirectory(owner.workspace);
}
function acquire(owner, a) {
    assertOwner(owner);
    const directory = join(owner.ownerRoot, 'executions', a.executionId), digest = hash(a);
    const lock = join(owner.workspace, LOCK_NAME);
    if (existsSync(directory)) {
        privateStat(directory, true);
        const manifest = read(join(directory, 'assignment.json'));
        requireThat(object(manifest) && manifest.bindingHash === digest && canonical(manifest.binding) === canonical(binding(a)), 'assignment-binding-conflict');
        requireThat(existsSync(join(directory, 'receipt.json')), 'incomplete-execution-requires-reconciliation');
        const receipt = read(join(directory, 'receipt.json'));
        validateRemoteReceipt(receipt, a);
        if (receipt.cleanup.workspaceReleased && existsSync(lock)) {
            const current = read(lock);
            requireThat(!object(current) || current.executionId !== a.executionId || current.ownerRoot !== owner.ownerRoot, 'receipt-disagrees-with-workspace-lock');
        }
        return receipt;
    }
    const token = randomBytes(16).toString('hex');
    const lockRecord = { version: 1, ...binding(a), bindingHash: digest, token };
    try {
        exclusive(lock, lockRecord);
    }
    catch (error) {
        if (error.code === 'EEXIST')
            throw new ProtocolError('workspace-busy-no-takeover');
        throw error;
    }
    const stat = privateStat(lock, false);
    const claim = { directory, lock, token, content: canonical(lockRecord), dev: stat.dev, ino: stat.ino, startedAt: new Date().toISOString() };
    try {
        const leasePath = join(owner.ownerRoot, 'leases', hash({ taskId: a.task.id, lease: a.task.lease }) + '.json');
        requireThat(!existsSync(leasePath), 'lease-already-bound');
        exclusive(leasePath, { version: 1, executionId: a.executionId, bindingHash: digest });
        mkdirSync(directory, { mode: 0o700 });
        exclusive(join(directory, 'assignment.json'), { version: 1, binding: binding(a), bindingHash: digest, token, startedAt: claim.startedAt });
        return claim;
    }
    catch (error) {
        // No callback has run yet. Only this exact just-acquired lock can be returned.
        release(owner, claim);
        throw error;
    }
}
/** One connection, one assignment, no SQLite, auth discovery, subprocess launch or stale takeover. */
export async function startWorkerProtocol(execute, options) {
    const input = options.input ?? process.stdin, output = options.output ?? process.stdout;
    const assignmentMs = bounded(options.assignmentTimeoutMs, 5000, 60_000), heartbeatMs = bounded(options.heartbeatTimeoutMs, 10_000, 60_000);
    const executionMs = bounded(options.executionTimeoutMs, 300_000), graceMs = bounded(options.abortGraceMs, 5000, 60_000);
    const abort = new AbortController();
    let reason = '', finished = false, ready = false, received, sequence = 0, bytes = 0, pending = '';
    let firstResolve, firstReject;
    const first = new Promise((resolve, reject) => { firstResolve = resolve; firstReject = reject; });
    const decoder = new StringDecoder('utf8');
    let heartbeat, deadline, grace;
    const stop = (why) => { if (finished || abort.signal.aborted)
        return; reason = why; abort.abort(new Error(why)); firstReject(new ProtocolError(why)); };
    const emit = (frame) => { try {
        output.write(canonical(frame) + '\n');
    }
    catch {
        stop('output-disconnected');
    } };
    const refresh = () => { clearTimeout(heartbeat); if (ready)
        heartbeat = setTimeout(() => stop('heartbeat-timeout'), heartbeatMs); };
    const initial = setTimeout(() => stop('assignment-timeout'), assignmentMs);
    const data = (chunk) => {
        if (finished)
            return;
        bytes += Buffer.byteLength(chunk);
        if (bytes > 4_194_304) {
            stop('input-limit');
            return;
        }
        pending += typeof chunk === 'string' ? chunk : decoder.write(chunk);
        if (Buffer.byteLength(pending) > MAX_FRAME && !pending.includes('\n')) {
            stop('frame-too-large');
            return;
        }
        while (pending.includes('\n') && !abort.signal.aborted) {
            const index = pending.indexOf('\n'), line = pending.slice(0, index);
            pending = pending.slice(index + 1);
            try {
                requireThat(Buffer.byteLength(line) <= MAX_FRAME, 'frame-too-large');
                const frame = JSON.parse(line);
                requireThat(object(frame) && frame.version === 1, 'invalid-frame');
                if (!received) {
                    requireThat(frame.type === 'assignment', 'assignment-required');
                    validateAssignment(frame.assignment);
                    received = freeze(JSON.parse(canonical(frame.assignment)));
                    clearTimeout(initial);
                    refresh();
                    firstResolve(received);
                }
                else {
                    requireThat(frame.executionId === received.executionId && frame.lease === received.task.lease, 'heartbeat-binding-mismatch');
                    if (frame.type === 'cancel') {
                        stop('controller-cancelled');
                        return;
                    }
                    requireThat(frame.type === 'heartbeat' && Number.isSafeInteger(frame.sequence) && Number(frame.sequence) > sequence, 'invalid-heartbeat');
                    sequence = Number(frame.sequence);
                    refresh();
                }
            }
            catch (error) {
                stop(error instanceof ProtocolError ? error.message : 'invalid-json-frame');
            }
        }
        if (Buffer.byteLength(pending) > MAX_FRAME)
            stop('frame-too-large');
    };
    const eof = () => stop('transport-eof'), inputError = () => stop('input-disconnected'), outputError = () => stop('output-disconnected'), cancelled = () => stop('worker-cancelled');
    input.on('data', data);
    input.once('end', eof);
    input.once('close', eof);
    input.on('error', inputError);
    output.on('error', outputError);
    output.once('close', outputError);
    options.signal?.addEventListener('abort', cancelled, { once: true });
    if (options.signal?.aborted)
        cancelled();
    let result;
    try {
        const a = await first;
        requireThat(!abort.signal.aborted, reason);
        const owner = prepare(options);
        requireThat(a.host === owner.host && a.workspace === owner.workspace && a.ownerRoot === owner.ownerRoot && a.ownerId === owner.ownerId, 'assignment-owner-binding-mismatch');
        const claimed = acquire(owner, a);
        if ('status' in claimed)
            result = { kind: 'receipt', receipt: claimed, replayed: true };
        else {
            const claim = claimed;
            // Durable preparation is synchronous. An earlier heartbeat timer could
            // expire during fsync and win against already queued heartbeat/EOF input.
            // Start the liveness window when the worker can actually process input.
            ready = true;
            refresh();
            emit({ version: 1, type: 'accepted', executionId: a.executionId, bindingHash: hash(a) });
            deadline = setTimeout(() => stop('execution-timeout'), executionMs);
            const timedOut = new Promise(resolve => {
                const arm = () => { grace = setTimeout(() => resolve({ kind: 'unresponsive' }), graceMs); };
                abort.signal.addEventListener('abort', arm, { once: true });
                if (abort.signal.aborted)
                    arm();
            });
            const execution = Promise.resolve().then(() => abort.signal.aborted
                ? { cleanup: { executionId: a.executionId, lease: a.task.lease, allExited: true, remaining: 0, evidence: ['callback-not-started'] } }
                : execute(a, abort.signal)).then(value => ({ kind: 'result', value: value }), () => ({ kind: 'error' }));
            const settled = await Promise.race([execution, timedOut]);
            const proof = settled.kind === 'result' ? settled.value?.cleanup : undefined;
            let verified = verifiedProof(proof, a), handoff = null;
            let status = abort.signal.aborted ? 'aborted' : 'failed';
            let finalReason = reason || (settled.kind === 'error' ? 'callback-failed' : 'invalid-result');
            if (!abort.signal.aborted && settled.kind === 'result') {
                try {
                    validateHandoff(settled.value.handoff);
                    const h = settled.value.handoff;
                    requireThat(h.taskId === a.task.id && h.lease === a.task.lease && h.role === a.task.role, 'handoff-identity-mismatch');
                    handoff = JSON.parse(canonical(h));
                    status = 'completed';
                    finalReason = 'completed';
                }
                catch {
                    finalReason = 'invalid-handoff';
                }
            }
            if (verified) {
                try {
                    release(owner, claim);
                }
                catch {
                    verified = false;
                    finalReason = 'workspace-lock-release-unverified';
                }
            }
            if (!verified) {
                status = 'unverified';
                handoff = null;
                finalReason = settled.kind === 'unresponsive' ? 'abort-grace-exceeded' : finalReason === 'completed' ? 'cleanup-unverified' : finalReason;
            }
            if (status !== 'completed')
                handoff = null;
            const receipt = { version: 1, ...binding(a), bindingHash: hash(a), status, reason: finalReason, handoff, cleanup: { verified, workspaceReleased: verified, allExited: verified ? true : null, remaining: verified ? 0 : null, evidence: verified && proof ? proof.evidence : [] }, startedAt: claim.startedAt, finishedAt: new Date().toISOString() };
            validateRemoteReceipt(receipt, a);
            assertOwner(owner);
            privateStat(claim.directory, true);
            receiptWrite(join(claim.directory, 'receipt.json'), receipt);
            result = { kind: 'receipt', receipt, replayed: false };
        }
    }
    catch (error) {
        result = { kind: 'error', code: code(error) };
    }
    finally {
        finished = true;
        clearTimeout(initial);
        clearTimeout(heartbeat);
        clearTimeout(deadline);
        clearTimeout(grace);
        input.off('data', data);
        input.off('end', eof);
        input.off('close', eof);
        input.pause();
        options.signal?.removeEventListener('abort', cancelled);
        // Keep inert error handlers: pipe EPIPE can arrive asynchronously after a final write.
    }
    emit({ version: 1, type: result.kind, ...result });
    return result;
}
/** Bounded local/SSH client. SSH stdin remains open while heartbeats are sent. */
export async function runRemoteAssignment(assignment, options, signal) {
    validateAssignment(assignment);
    const a = freeze(JSON.parse(canonical(assignment)));
    const heartbeatMs = bounded(options.heartbeatMs, 1000, 30_000), timeoutMs = bounded(options.timeoutMs, 315_000, 600_000), disconnectMs = bounded(options.disconnectGraceMs, 10_000, 60_000);
    label(options.command, 'transport-command');
    requireThat(!/\.(cmd|bat|ps1)$/i.test(options.command), 'native-transport-required');
    requireThat(Array.isArray(options.args) && options.args.every(x => typeof x === 'string' && !x.includes('\0')), 'invalid-transport-argv');
    requireThat(!signal?.aborted, 'controller-cancelled');
    return new Promise((resolvePromise, reject) => {
        const child = spawn(options.command, options.args, { cwd: options.cwd, env: options.env ?? process.env, shell: false, windowsHide: true, stdio: 'pipe' });
        let output = '', outputBytes = 0, stderrBytes = 0, sequence = 0, receipt, failure, cancelling = false, finished = false, started = false, inputDisconnected = false;
        const decoder = new StringDecoder('utf8');
        let closeTimer, killTimer, inputDrainTimer;
        const send = (frame) => { if (!inputDisconnected && !child.stdin.destroyed && !child.stdin.writableEnded) {
            if (child.stdin.writableLength > MAX_FRAME) {
                fail('transport-input-backpressure');
                return;
            }
            child.stdin.write(canonical(frame) + '\n');
        } };
        const finish = () => {
            if (finished)
                return;
            finished = true;
            clearInterval(beat);
            clearTimeout(deadline);
            clearTimeout(closeTimer);
            clearTimeout(killTimer);
            clearTimeout(inputDrainTimer);
            signal?.removeEventListener('abort', cancel);
            child.stdin.destroy();
            child.stdout.destroy();
            child.stderr.destroy();
            if (failure)
                reject(failure);
            else if (receipt)
                resolvePromise(receipt);
            else
                reject(new ProtocolError(inputDisconnected ? 'transport-input-disconnected' : 'transport-exited-without-receipt'));
        };
        const terminate = () => {
            child.stdin.end();
            if (child.exitCode === null && child.signalCode === null)
                child.kill('SIGTERM');
            killTimer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null)
                child.kill('SIGKILL'); finish(); }, 1000);
        };
        const fail = (why) => { if (finished || failure)
            return; failure = new ProtocolError(why); clearInterval(beat); terminate(); };
        const cancel = () => {
            if (finished || cancelling || receipt)
                return;
            cancelling = true;
            clearInterval(beat);
            if (inputDisconnected)
                return; // The existing drain deadline must not be extended by cancellation.
            if (started)
                send({ version: 1, type: 'cancel', executionId: a.executionId, lease: a.task.lease });
            closeTimer = setTimeout(() => fail('cancel-cleanup-receipt-missing'), disconnectMs);
        };
        const beat = setInterval(() => { if (started)
            send({ version: 1, type: 'heartbeat', executionId: a.executionId, lease: a.task.lease, sequence: ++sequence }); }, heartbeatMs);
        const deadline = setTimeout(cancel, timeoutMs);
        signal?.addEventListener('abort', cancel, { once: true });
        child.once('spawn', () => { send({ version: 1, type: 'assignment', assignment: a }); started = true; if (cancelling)
            send({ version: 1, type: 'cancel', executionId: a.executionId, lease: a.task.lease });
        else if (signal?.aborted)
            cancel(); });
        child.stdin.on('error', () => {
            if (finished || failure || receipt || inputDisconnected)
                return;
            // SSH/worker stdin can close while its final receipt is still buffered on
            // stdout. Stop sending, but allow a bounded drain with normal validation.
            inputDisconnected = true;
            clearInterval(beat);
            inputDrainTimer = setTimeout(() => fail('transport-input-disconnected'), disconnectMs);
        });
        child.once('error', () => { failure = new ProtocolError('transport-launch-failed'); finish(); });
        child.stderr.on('data', (data) => { stderrBytes += data.length; if (stderrBytes > MAX_FRAME)
            fail('transport-stderr-limit'); });
        child.stdout.on('data', (data) => {
            outputBytes += data.length;
            if (outputBytes > MAX_RECORD) {
                fail('transport-output-limit');
                return;
            }
            output += decoder.write(data);
            while (output.includes('\n') && !failure) {
                const index = output.indexOf('\n'), line = output.slice(0, index);
                output = output.slice(index + 1);
                try {
                    requireThat(Buffer.byteLength(line) <= MAX_FRAME, 'transport-frame-limit');
                    const frame = JSON.parse(line);
                    requireThat(object(frame) && frame.version === 1, 'invalid-worker-frame');
                    if (frame.type === 'accepted')
                        requireThat(!receipt && frame.executionId === a.executionId && frame.bindingHash === hash(a), 'accepted-binding-mismatch');
                    else if (frame.type === 'receipt') {
                        requireThat(!receipt, 'duplicate-receipt');
                        validateRemoteReceipt(frame.receipt, a);
                        receipt = freeze(frame.receipt);
                        clearInterval(beat);
                        clearTimeout(deadline);
                        clearTimeout(closeTimer);
                        clearTimeout(inputDrainTimer);
                        child.stdin.end();
                        closeTimer = setTimeout(() => fail('worker-did-not-exit-after-receipt'), disconnectMs);
                    }
                    else
                        throw new ProtocolError(frame.type === 'error' && typeof frame.code === 'string' ? frame.code : 'unexpected-worker-frame');
                }
                catch (error) {
                    fail(code(error));
                }
            }
            if (Buffer.byteLength(output) > MAX_FRAME)
                fail('transport-frame-limit');
        });
        child.once('exit', exitCode => {
            if (exitCode !== 0 && !failure)
                failure = new ProtocolError('worker-exit-nonzero');
            clearTimeout(closeTimer);
            closeTimer = setTimeout(() => { failure ??= new ProtocolError('transport-pipes-not-closed'); finish(); }, 1000);
        });
        child.once('close', () => { if (output.trim() && !failure)
            failure = new ProtocolError('trailing-worker-output'); finish(); });
    });
}
/** No central resources are mutated here. The caller records/reconciles verified receipts. */
export function createRemoteExecutor(options) {
    return async (task, signal) => {
        const receipt = await runRemoteAssignment({ version: 1, ...options.bind(task), task }, options, signal);
        await options.onReceipt(receipt);
        invariant(receipt.status === 'completed' && receipt.cleanup.verified && receipt.cleanup.workspaceReleased && !signal.aborted, 'remote execution not verified; reconcile durable receipt before release');
        return receipt.handoff;
    };
}
export { createRemoteExecutor as remoteTransport };
