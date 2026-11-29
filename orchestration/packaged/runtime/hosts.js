import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ProcessRunner } from './process.js';
import { invariant } from './types.js';
export function shellQuote(value) { invariant(!value.includes('\0'), 'invalid SSH argument'); return "'" + value.replaceAll("'", "'\\''") + "'"; }
export function hostCommand(host, args) {
    if (host.kind === 'local')
        return { command: host.node, args };
    invariant(host.alias && /^[a-zA-Z0-9_-]+$/.test(host.alias) && host.sshConfig, 'explicit SSH host configuration required');
    const command = (host.envFile ? `. ${shellQuote(host.envFile)} && ` : '') + [host.node, ...args].map(shellQuote).join(' ');
    return { command: 'ssh', args: ['-F', host.sshConfig, '-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', host.alias, command] };
}
export class HostRegistry {
    root;
    file;
    constructor(root) {
        this.root = root;
        mkdirSync(root, { recursive: true, mode: 0o700 });
        this.file = join(root, 'hosts.json');
    }
    list() { return existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : []; }
    add(host) {
        invariant(/^[a-z][a-z0-9_-]{0,40}$/.test(host.id) && ['local', 'ssh'].includes(host.kind), 'invalid host');
        invariant(Number.isInteger(host.slots) && host.slots > 0 && host.slots <= 8, 'invalid host slots');
        invariant(host.root.startsWith('/') && host.node.startsWith('/') && !host.root.split('/').includes('..'), 'absolute POSIX host paths required');
        if (host.kind === 'ssh') {
            hostCommand(host, []);
            invariant(existsSync(host.sshConfig), 'SSH configuration does not exist');
        }
        const hosts = this.list(), prior = hosts.find(x => x.id === host.id);
        invariant(!prior || JSON.stringify(prior) === JSON.stringify(host), 'host already registered with different settings');
        if (!prior) {
            hosts.push(host);
            const temp = this.file + '.' + randomUUID();
            writeFileSync(temp, JSON.stringify(hosts, null, 2), { mode: 0o600, flag: 'wx' });
            renameSync(temp, this.file);
        }
    }
    get(id) { const host = this.list().find(x => x.id === id); invariant(host, 'unknown host'); return host; }
    async inspect(host) {
        const code = "const os=require('os'),cp=require('child_process'),fs=require('fs');const root=process.argv[1];const git=cp.spawnSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'});console.log(JSON.stringify({os:process.platform,arch:process.arch,node:process.version,nodePath:process.execPath,cpu:os.availableParallelism(),totalRam:os.totalmem(),freeRam:os.freemem(),rootPresent:fs.existsSync(root),commit:git.status===0?git.stdout.trim():null}));";
        const call = hostCommand(host, ['-e', code, host.root]);
        try {
            const r = await new ProcessRunner().run(call.command, call.args, { cwd: resolve('.'), timeoutMs: 15000 });
            invariant(r.code === 0 && !r.timedOut, 'host probe failed');
            return { id: host.id, reachable: true, ...JSON.parse(r.stdout) };
        }
        catch {
            return { id: host.id, reachable: false };
        }
    }
}
