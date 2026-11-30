import { parentPort, workerData } from 'node:worker_threads';
import { scanClaude, scanSettingsLayers } from './scan.js';
import { scanCodex, scanOpencode } from './providers.js';
import type { ScanOptions } from './scan.js';

interface ScanRequest {
  operation?: 'scan';
  provider: 'claude' | 'codex' | 'opencode';
  home: string;
  configHome: string;
  projects: string[];
  options: ScanOptions;
}

interface LayersRequest {
  operation: 'layers';
  home: string;
  project?: string;
  configHome: string;
  managedConfigPath?: string;
}

try {
  const request = workerData as ScanRequest | LayersRequest;
  const result = request.operation === 'layers'
    ? scanSettingsLayers(request.home, request.project, request.configHome, request.managedConfigPath)
    : request.provider === 'codex'
      ? scanCodex(request.home, request.projects, request.configHome, request.options)
      : request.provider === 'opencode'
        ? scanOpencode(request.home, request.projects, request.configHome, request.options)
        : scanClaude(request.home, request.projects, request.configHome, request.options);
  parentPort?.postMessage({ ok: true, result });
} catch (error) {
  parentPort?.postMessage({ ok: false, error: String(error).slice(0, 500) });
}
