import { parentPort, workerData } from 'node:worker_threads';
import { readManaged, writeManaged, createManaged, deleteManaged, listBackups, restoreBackup } from './files.js';
import { discoverCodexProfiles, registerCodexProfile, type CodexProfileRecord } from './profiles.js';
import { registerWslHome } from './targets.js';

type Request =
  | { operation: 'read'; path: string }
  | { operation: 'write'; path: string; text: string; hash: string }
  | { operation: 'create'; path: string; text: string }
  | { operation: 'delete'; path: string; hash: string }
  | { operation: 'backups'; path: string }
  | { operation: 'restore'; path: string; backup: string; hash?: string }
  | { operation: 'codex-profiles'; home: string; platform: NodeJS.Platform; env?: NodeJS.ProcessEnv; registered?: CodexProfileRecord[] }
  | { operation: 'register-codex-profile'; registryPath: string; homePath: string; platform: NodeJS.Platform; name?: string }
  | { operation: 'register-wsl-home'; registryPath: string; distribution: string; homePath: string };

try {
  const request = workerData as Request;
  let result: unknown;
  switch (request.operation) {
    case 'read': result = readManaged(request.path); break;
    case 'write': result = writeManaged(request.path, request.text, request.hash); break;
    case 'create': result = createManaged(request.path, request.text); break;
    case 'delete': result = deleteManaged(request.path, request.hash); break;
    case 'backups': result = listBackups(request.path); break;
    case 'restore': result = restoreBackup(request.path, request.backup, request.hash); break;
    case 'codex-profiles': result = discoverCodexProfiles(request); break;
    case 'register-codex-profile': result = registerCodexProfile(request.registryPath, request.homePath, request.platform, request.name); break;
    case 'register-wsl-home': result = registerWslHome(request.registryPath, request.distribution, request.homePath); break;
  }
  parentPort?.postMessage({ ok: true, result });
} catch (error) {
  parentPort?.postMessage({ ok: false, error: String(error).slice(0, 500) });
}
