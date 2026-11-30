export interface FileStatus {
  exists: boolean;
  size?: number;
  readable?: boolean;
  parse?: string;
  error?: string;
}

export {
  statusText, lineDiff, redactSecrets, maskSecretsInText, settingHelp, parseSkillMd, parseAgentFrontmatter, mdSections,
  setJsonKey, addPermissionRule, removePermissionRule, slugifyProjectDir, matchMemoryStore, analyzeSettings, stripJsonComments, setSkillInvocationDisabled, updateClaudeCommandHook,
  FUNC_CARDS, type DiffLine, type FuncId, type FuncItem, type FuncCard, type SettingsLayer, type ScopeRow,
  type ClaudeCommandHook, updateClaudeProjectMcp, type ClaudeMcpServerInput, updateOpenCodeMcp, type OpenCodeMcpServerInput, codexAgentToml,
} from './ui-utils.js';
export { listCodexMcp, updateCodexMcp, listCodexHooks, updateCodexHook, listCodexPlugins, updateCodexPluginEnabled, readCodexSetting, setCodexSetting } from '../electron/codex-management.js';
export { parseOpenCodeConfig, getOpenCodeSetting, setOpenCodeSetting, updateOpenCodeMcp as updateOpenCodeMcpJsonc, listOpenCodePlugins, updateOpenCodePlugin, setOpenCodePluginEnabled, serializeOpenCodeAgent, parseOpenCodeAgent, OPENCODE_HOOK_SUPPORT, type OpenCodeAgentInput, type OpenCodeJson } from '../electron/opencode-management.js';
export interface ScannedFile {
  key: string;
  path: string;
  scope: string;
  kind: string;
  status: FileStatus;
  note?: string;
  children?: ScannedFile[];
  section?: string;
  summary?: string;
  sections?: { title: string; excerpt: string; line: number }[];
  rulePaths?: string[];
  agent?: { name?: string; description?: string; tools?: string; model?: string };
  skill?: { name?: string; description?: string; method?: string; model?: string; tools?: string; whenToUse?: string };
}
export interface MemoryEntry {
  title: string;
  file: string;
  line: number;
}
export interface MemoryStore {
  project: string;
  dir: string;
  index: MemoryEntry[];
  topics: string[];
}
export interface SettingsLayer {
  scope: 'managed' | 'user' | 'project' | 'local';
  path: string;
  exists: boolean;
  jsonOk: boolean;
}
export type { ScopeRow } from './ui-utils.js';
export interface McpServer {
  name: string;
  scope: string;
  transport: string;
  endpoint: string;
  status: string;
  source: string;
}
export interface PluginInfo {
  name: string;
  source: string;
}
export interface ClaudeScan {
  provider: 'claude' | 'codex' | 'opencode';
  home: string;
  configHome: string;
  runtime: { platform: string; kind: 'windows' | 'wsl' | 'macos' | 'linux'; label: string; home: string; invocationHome?: string };
  cli: { found: boolean | null; path: string | null; version: string | null; error?: string };
  files: ScannedFile[];
  projects: {
    input: string;
    exists: boolean;
    isGitWorktree: boolean;
    toplevel: string | null;
    worktrees: string[];
    files: ScannedFile[];
    error?: string;
  }[];
  memory: MemoryStore[];
  mcp: McpServer[];
  plugins: PluginInfo[];
  applied: string;
  appliedNote: string;
}

export interface CodexProfile {
  id: string;
  name: string;
  path: string;
  source: 'environment' | 'default' | 'discovered' | 'registered';
  active: boolean;
  registered: boolean;
  exists: boolean;
  configPresent: boolean;
  authFilePresent: boolean;
}

export interface ExecutionTarget {
  id: string;
  kind: 'windows' | 'wsl' | 'wsl-windows-wrapper';
  label: string;
  homePath: string;
  runtimeHome: string;
  distribution?: string;
  wrappers?: {
    codex?: { executable: string; profiles: { alias: string; home: string }[] };
    claude?: { executable: string; alias: string };
    opencode?: { executable: string; alias: string };
  };
}
export interface WslDistribution { id: string; name: string }

declare global {
  interface Window {
  manager?: {
    scan: (home?: string, projects?: string[], provider?: string, codexHome?: string, targetId?: string) => Promise<ClaudeScan>;
    targets: () => Promise<ExecutionTarget[]>;
    pickProjectDirectory: () => Promise<string | null>;
    wslDistributions: () => Promise<WslDistribution[]>;
    registerWslHome: (distribution: string, homePath?: string) => Promise<ExecutionTarget[]>;
    unregisterWslHome: (id: string) => Promise<ExecutionTarget[]>;
    codexProfiles: (targetId?: string) => Promise<CodexProfile[]>;
    registerCodexProfile: (name?: string, targetId?: string, path?: string) => Promise<CodexProfile[]>;
    unregisterCodexProfile: (id: string, targetId?: string) => Promise<CodexProfile[]>;
    layers: (home?: string, project?: string, targetId?: string) => Promise<SettingsLayer[]>;
      read: (path: string) => Promise<{ text: string; hash: string; size: number }>;
      write: (path: string, text: string, expectedHash: string) => Promise<{ hash: string; backup: string; bytes: number }>;
      create: (path: string, text: string) => Promise<{ hash: string; backup: null }>;
      delete: (path: string, expectedHash: string) => Promise<{ backup: string }>;
      backups: (path: string) => Promise<string[]>;
      restore: (path: string, backup: string, expectedHash?: string) => Promise<{ hash: string }>;
    };
  }
}

export async function loadScan(provider: string, projectPaths: string[], codexHome?: string, targetId?: string): Promise<ClaudeScan> {
  if (!window.manager) throw new Error('manager-bridge-missing');
  return window.manager.scan(undefined, projectPaths, provider, codexHome, targetId);
}

export function friendlyError(e: unknown): string {
  const m = String(e);
  if (m.includes('simultaneous-change')) return '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 읽어주세요.';
  if (m.includes('auth-or-sensitive-excluded')) return '인증·민감 파일은 편집하지 않습니다.';
  if (m.includes('SyntaxError') || m.includes('Unexpected token')) return 'JSON 형식이 올바르지 않습니다. 저장하지 않았습니다.';
  if (m.includes('create-scope-denied')) return '이 위치에는 공식 파일만 만들 수 있습니다.';
  if (m.includes('already-exists')) return '이미 파일이 있습니다.';
  if (m.includes('backup-missing') || m.includes('ENOENT')) return '파일을 찾을 수 없습니다.';
  if (m.includes('not-a-file') || m.includes('too-large')) return '읽을 수 없는 대상입니다.';
  return `저장하지 않았습니다: ${m.slice(0, 160)}`;
}
