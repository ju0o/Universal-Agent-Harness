export interface FileStatus {
  exists: boolean;
  size?: number;
  readable?: boolean;
  /** Local file metadata only; absence does not imply a new file or missing content. */
  modifiedAt?: string;
  parse?: string;
  error?: string;
}

export {
  statusText, lineDiff, redactSecrets, maskSecretsInText, settingHelp, parseSkillMd, parseAgentFrontmatter, mdSections,
  setJsonKey, addPermissionRule, removePermissionRule, slugifyProjectDir, matchMemoryStore, analyzeSettings, stripJsonComments, setSkillInvocationDisabled, updateClaudeCommandHook,
  FUNC_CARDS, type DiffLine, type FuncId, type FuncItem, type FuncCard,
  type ClaudeCommandHook, updateClaudeProjectMcp, type ClaudeMcpServerInput, updateOpenCodeMcp, type OpenCodeMcpServerInput, codexAgentToml,
} from './ui-utils.js';
export { listCodexMcp, updateCodexMcp, listCodexHooks, updateCodexHook, listCodexPlugins, updateCodexPluginEnabled, readCodexSetting, setCodexSetting } from '../electron/codex-management.js';
export { inspectHarness, type InspectorFile, type InspectorReport, type InspectorFinding } from '../electron/inspector.js';
export { buildAdvisorPayload, buildDraftPrompt, scrubAdvisorText, extractMaskedValues, explicitMemoryPaths, type AdvisorCheck, type AdvisorProvider, type AdvisorSource, type AdvisorPayload, type AdvisorDraftInput } from '../electron/advisor-shared.js';
export type { AdvisorFinding, AdvisorReport } from '../electron/advisor.js';
export { buildImprovementProposals, commonParagraph, proposalsFromAdvisor, type ImprovementKind, type ImprovementProposal, type ImprovementStatus, type AdvisorHandoffReport, type AdvisorHandoffSource } from '../electron/improvement.js';
export { analyzeExperience, HARNESS_REVIEW_SKILL_DRAFT, type ExperienceCandidate, type ExperienceMemory } from '../electron/experience.js';
export { buildTranslationPrompt, buildExplainPrompt, translationCacheKey, lookupTranslationCache, pruneTranslationCache, type TranslationMode, type TranslationLang, type TranslationCacheEntry, type TranslationCacheKey, type TranslationLookup, type TranslationPromptInput } from '../electron/translation.js';
export { parseOpenCodeConfig, getOpenCodeSetting, setOpenCodeSetting, updateOpenCodeMcp as updateOpenCodeMcpJsonc, listOpenCodePlugins, updateOpenCodePlugin, setOpenCodePluginEnabled, serializeOpenCodeAgent, parseOpenCodeAgent, OPENCODE_HOOK_SUPPORT, type OpenCodeAgentInput, type OpenCodeJson } from '../electron/opencode-management.js';
export interface WorkspaceProjectDto {
  id: string;
  name: string;
  status: string;
  protected: boolean;
  reason: string;
  origin: string | null;
  primaryPath: string | null;
  plannedPath: string | null;
  exists: boolean;
  counts: { checkouts: number; worktrees: number; dirty_paths: number; unpushed_paths: number };
  checkouts: { path: string; branch?: string | null; dirty?: number; origin?: string }[];
  worktrees: { path: string; branch?: string; dirty?: number; ahead?: number; upstream?: string | null; ok?: boolean; removed_at?: string }[];
  path_migrated: boolean;
  archived: boolean;
  live_session: string | null;
  last_verified_at: string | null;
}

export interface WorkspaceStateDto {
  root: string | null;
  source: 'setting' | 'env' | 'auto' | 'none';
  exists: boolean;
  error?: string;
  registryHash?: string;
  generatedAt: string | null;
  host: string | null;
  summary: { projects: number; protected: number; byStatus: Record<string, number>; checkouts: number; worktrees: number } | null;
  projects: WorkspaceProjectDto[];
}

export interface GitInfoDto {
  path: string;
  engine: 'git' | 'wsl-git';
  checkedAt: string;
  isRepo: boolean;
  error?: string;
  toplevel: string | null;
  gitDir: string | null;
  commonDir: string | null;
  isLinkedWorktree: boolean;
  head: string | null;
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty: number;
  untracked: number;
  stash: number;
  statusClass: string;
}

export interface LaunchPlanDto {
  mode: 'terminal' | 'provider';
  provider: string | null;
  cwd: string;
  shell: 'powershell' | 'posix';
  command: string;
  args: string[];
  env: Record<string, string>;
  note: string;
}

export interface TaskDto {
  id: string;
  title: string;
  role: string;
  status: string;
  projectId: string;
  workspacePath: string;
  worktreePath: string | null;
  host: string;
  provider: string;
  accountId: string | null;
  nativeSession: string | null;
  tmuxSession: string | null;
  tmuxPane: string | null;
  startedAt: string | null;
  endedAt: string | null;
  lastCheckedAt: string | null;
  orchestrationTaskId: string | null;
  ownership: { processes: { pid: number; startedAt?: string; command?: string; verified?: boolean }[]; worktreePath: string | null; tempAssets: string[]; tmuxSession: string | null; tmuxPane: string | null };
  result: string | null;
  handoff: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TasksStateDto {
  root: string | null;
  exists: boolean;
  error?: string;
  registryHash?: string;
  summary: Record<string, number> | null;
  tasks: TaskDto[];
}

export interface MaintenanceCandidateDto {
  id: string;
  kind: 'worktree' | 'process' | 'temp';
  taskId: string;
  projectId: string;
  label: string;
  path?: string;
  pid?: number;
  estimatedBytes: number;
  memoryBytes: number;
  safety: 'safe' | 'preserve';
  reason: string;
}
export interface MaintenancePreviewDto {
  candidates: MaintenanceCandidateDto[];
  preserved: MaintenanceCandidateDto[];
  safeBytes: number;
  safeMemory: number;
  totalBytes: number;
  totalMemory: number;
}
export interface MaintenanceResultDto { id: string; kind: string; status: 'removed' | 'terminated' | 'preserved' | 'failed'; detail: string }

export interface OrchestrationStatusDto {
  available: boolean;
  error?: string;
  cliPath: string | null;
  source: 'setting' | 'env' | 'packaged' | 'dev';
  stateRoot: string;
  provider: 'system-node' | 'electron-node' | 'none';
  posix: boolean;
}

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
  kind: 'windows' | 'wsl' | 'wsl-windows-wrapper' | 'ssh-native';
  label: string;
  homePath: string;
  runtimeHome: string;
  distribution?: string;
  wrappers?: {
    codex?: { executable: string; profiles: { alias: string; home: string }[] };
    claude?: { executable: string; alias: string };
    opencode?: { executable: string; alias: string };
  };
  sshAlias?: string;
  connectionState?: string;
}
export interface WslDistribution { id: string; name: string }

declare global {
  interface Window {
  manager?: {
    harnessAssets: () => Promise<{root:string;generatedAt:string;rows:Array<{id:string;kind:string;path:string;status:'OK'|'MISSING'|'DIFFERS'|'WARN'|'UNKNOWN';detail:string;source?:string;hash?:string;target?:string}>;summary:{ok:number;missing:number;differs:number;warn:number;unknown:number}}>;
    updateCheck: (cfg?: {repo?:string;allowPrerelease?:boolean}) => Promise<{currentVersion:string;repo:string;latestVersion:string|null;releaseUrl:string|null;notes:string|null;assetName:string|null;assetUrl:string|null;sha256:string|null;checkedAt:string|null;supported:boolean;error:string|null}>;
    updateDownload: (state:any) => Promise<{filePath:string;sha256:string;verified:boolean;expectedSha256:string|null}>;
    updateOpenRelease: (url:string|null) => Promise<{ok:boolean}>;
    scan: (home?: string, projects?: string[], provider?: string, codexHome?: string, targetId?: string) => Promise<ClaudeScan>;
    targets: () => Promise<ExecutionTarget[]>;
    addSshHost: (alias: string, label?: string) => Promise<ExecutionTarget[]>;
    checkSshHost: (id: string) => Promise<ExecutionTarget[]>;
    removeSshHost: (id: string) => Promise<ExecutionTarget[]>;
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
    advisorRun: (input: { runId: string; targetId: string; provider: import('../electron/advisor-shared.js').AdvisorProvider; check: import('../electron/advisor-shared.js').AdvisorCheck; sources: import('../electron/advisor-shared.js').AdvisorSource[]; includeMemory?: boolean; model?: string; accountHome?: string | null }) => Promise<import('../electron/advisor.js').AdvisorReport>;
    advisorCancel: (runId: string) => Promise<boolean>;
    advisorImport: (input: { raw: string; provider: import('../electron/advisor.js').AdvisorProvider; check: import('../electron/advisor.js').AdvisorCheck; sourceIds: string[] }) => Promise<import('../electron/advisor.js').AdvisorReport>;
    advisorHistory: () => Promise<import('../electron/advisor.js').AdvisorReport[]>;
    advisorCopy: (text: string) => Promise<void>;
    translationGet: (input: { provider: import('../electron/advisor-shared.js').AdvisorProvider; accountId: string; docId: string; path: string; lang: 'ko'; mode: 'translate' | 'explain' }) => Promise<{ status: 'hit' | 'stale' | 'miss'; text?: string; createdAt?: string; sourceHash: string; masked?: boolean; usage?: { inputTokens?: number; outputTokens?: number; actual: boolean } }>;
    translationRun: (input: { runId: string; targetId: string; provider: import('../electron/advisor-shared.js').AdvisorProvider; accountId: string; docId: string; path: string; kindLabel?: string; lang: 'ko'; mode: 'translate' | 'explain' }) => Promise<{ status: 'fresh'; engine?: 'local' | 'my-ai'; text: string; createdAt: string; sourceHash: string; masked: boolean; usage?: { inputTokens?: number; outputTokens?: number; actual: boolean } }>;
    translationImport: (input: { provider: import('../electron/advisor-shared.js').AdvisorProvider; accountId: string; docId: string; path: string; lang: 'ko'; mode: 'translate' | 'explain'; raw: string; expectedHash?: string }) => Promise<{ status: 'fresh'; text: string; createdAt: string; sourceHash: string }>;
    translationEngineGet: () => Promise<{ settings: import('../electron/engines.js').EngineSettings; local: import('../electron/engines.js').LocalStatus }>;
    translationEngineSet: (engine: string) => Promise<{ settings: import('../electron/engines.js').EngineSettings; local: import('../electron/engines.js').LocalStatus }>;
    localMtInstall: () => Promise<{ settings: import('../electron/engines.js').EngineSettings; local: import('../electron/engines.js').LocalStatus }>;
    localMtRemove: () => Promise<{ settings: import('../electron/engines.js').EngineSettings; local: import('../electron/engines.js').LocalStatus }>;
    localMtTest: () => Promise<{ local: import('../electron/engines.js').LocalStatus; test: { ok: boolean; reason?: string; output?: string } }>;
    workspaceGet: () => Promise<WorkspaceStateDto>;
    workspaceChooseRoot: () => Promise<{ state: WorkspaceStateDto; canceled: boolean }>;
    workspaceClearRoot: () => Promise<WorkspaceStateDto>;
    workspaceSearch: (query: string, status?: string, protectedOnly?: boolean) => Promise<WorkspaceProjectDto[]>;
    workspaceRegister: (input: { id: string; name?: string; origin?: string; path: string; plannedPath?: string; protected?: boolean; expectedHash?: string }) => Promise<{ ok: boolean; error?: string; state: WorkspaceStateDto }>;
    workspacePlannedPath: (id: string, plannedPath: string, expectedHash?: string) => Promise<{ ok: boolean; error?: string; state: WorkspaceStateDto }>;
    workspaceOpen: (id: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
    workspaceGitStatus: (id: string, opts?: { offset?: number; limit?: number }) => Promise<{ ok: boolean; error?: string; checkedAt?: string; truncated?: boolean; total?: number; hasMore?: boolean; offset?: number; registryStatus?: string; lastVerifiedAt?: string | null; liveSession?: string | null; results?: GitInfoDto[] }>;
    workspaceLaunchPlan: (id: string, req: { mode: 'terminal' | 'provider' | 'wsl-tmux'; provider?: 'claude' | 'codex' | 'opencode'; codexHome?: string | null; session?: string | null }) => Promise<{ ok: boolean; error?: string; plan?: LaunchPlanDto }>;
    workspaceLaunch: (id: string, req: { mode: 'terminal' | 'provider' | 'wsl-tmux'; provider?: 'claude' | 'codex' | 'opencode'; codexHome?: string | null; session?: string | null }) => Promise<{ ok: boolean; error?: string; pid?: number; plan?: LaunchPlanDto }>;
    workspaceJournal: (tail?: number) => Promise<string[]>;
    tasksGet: () => Promise<TasksStateDto>;
    tasksList: (filter?: { query?: string; projectId?: string; host?: string; provider?: string; status?: string }) => Promise<TaskDto[]>;
    taskCreate: (input: { title: string; role?: string; projectId: string; workspacePath: string; worktreePath?: string | null; host?: string; provider?: string; accountId?: string | null; status?: string; tmuxSession?: string | null; tmuxPane?: string | null; nativeSession?: string | null; orchestrationTaskId?: string | null; expectedHash?: string }) => Promise<{ ok: boolean; error?: string; task?: TaskDto; state?: TasksStateDto }>;
    taskUpdate: (id: string, patch: { title?: string; role?: string; status?: string; result?: string; handoff?: string; orchestrationTaskId?: string; expectedHash?: string }) => Promise<{ ok: boolean; error?: string; task?: TaskDto; state?: TasksStateDto }>;
    taskComplete: (id: string, input: { result?: string | null; handoff?: string | null; expectedHash?: string }) => Promise<{ ok: boolean; error?: string; task?: TaskDto; state?: TasksStateDto }>;
    taskVerify: (id: string) => Promise<{ ok: boolean; error?: string; task?: TaskDto; state?: TasksStateDto; evidence?: { processes: unknown[]; tmux: string } }>;
    taskLinkProcess: (id: string, pid: number) => Promise<{ ok: boolean; error?: string; task?: TaskDto; state?: TasksStateDto }>;
    taskOwned: (id: string) => Promise<unknown>;
    maintenancePreview: (taskId?: string) => Promise<{ ok: boolean; error?: string; preview?: MaintenancePreviewDto; registeredTaskIds?: string[] }>;
    maintenanceExecute: (input: { ids: string[]; taskId?: string }) => Promise<{ ok: boolean; error?: string; warning?: string; results?: MaintenanceResultDto[]; summary?: { removed: number; terminated: number; preserved: number; failed: number; partial: boolean } }>;
    orchestrationStatus: (force?: boolean) => Promise<OrchestrationStatusDto>;
    orchestrationSettingsGet: () => Promise<{ settings: { cliPath: string | null; source: string }; cliPath: string | null; status: OrchestrationStatusDto }>;
    orchestrationSettingsSet: (input: { cliPath?: string | null; stateRoot?: string | null }) => Promise<OrchestrationStatusDto>;
    orchestrationOverview: (project?: string) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
    orchestrationWorkers: (project?: string) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
    orchestrationTree: (project: string) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
    orchestrationDecisions: (project?: string) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
    orchestrationDelivery: (project?: string, task?: string) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
    orchestrationLinkProject: (input: { projectId: string; root: string; slots?: number; priority?: number }) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
    orchestrationControl: (project: string, action: string, id: string) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
    orchestrationDecide: (project: string, id: string, choice: string, actor?: string) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
    orchestrationStart: (input: { project: string; provider: string; goal: string }) => Promise<{ ok: boolean; error?: string; taskId?: string; jobId?: string }>;
    orchestrationJob: (jobId: string) => Promise<{ id: string; project: string; state: 'running' | 'exited'; code: number | null; startedAt: string; endedAt: string | null; stdoutTail: string; stderrTail: string; engineTaskId: string | null; managerTaskId: string | null } | null>;
    orchestrationJobs: (project: string) => Promise<Array<{ id: string; project: string; state: 'running' | 'exited'; code: number | null; startedAt: string; endedAt: string | null; stdoutTail: string; stderrTail: string; engineTaskId: string | null; managerTaskId: string | null }>>;
    orchestrationLiveCheck: () => Promise<{ supported: boolean; posix: boolean; wsl: boolean; reasons: string[] }>;
    orchestrationLiveTemplate: (project: string, root: string) => Promise<{ ok: boolean; error?: string; config?: unknown }>;
    orchestrationStartLive: (project: string, configPath: string) => Promise<{ ok: boolean; error?: string; jobId?: string }>;
    orchestrationNativeCheck: () => Promise<{ supported: boolean; platform: string; providers: Array<{ provider: string; executable: string | null; available: boolean }>; accounts: Array<{ id: string; provider: string; model: string | null }>; reasons: string[] }>;
    orchestrationNativePlan: (input: { project: string; workspace: string; roles: Record<string, { provider: string; account?: string | null; model?: string | null }>; allowUnattended?: boolean; timeoutMs?: number; verifier?: { command: string; args?: string[] } }) => Promise<{ ok: boolean; error?: string; configPath?: string; config?: unknown }>;
    orchestrationStartNative: (input: { project: string; workspace: string; goal: string; roles: Record<string, { provider: string; account?: string | null; model?: string | null }>; allowUnattended?: boolean; timeoutMs?: number; verifier?: { command: string; args?: string[] } }) => Promise<{ ok: boolean; error?: string; taskId?: string; jobId?: string; configPath?: string; managerTaskId?: string | null }>;
    advisorDraft: (input: { runId: string; targetId: string; provider: import('../electron/advisor-shared.js').AdvisorProvider; check: import('../electron/advisor-shared.js').AdvisorCheck; path: string; kindLabel?: string; title?: string; problem?: string; recommendations?: string[] }) => Promise<{ text: string; hash: string; size: number; masked: boolean; sentContent: string; usage?: { inputTokens?: number; outputTokens?: number; actual: boolean } }>;
    improvementHistory: () => Promise<import('../electron/improvement.js').ImprovementProposal[]>;
    improvementSave: (input: unknown) => Promise<import('../electron/improvement.js').ImprovementProposal[]>;
    };
  }
}

export async function loadScan(provider: string, projectPaths: string[], codexHome?: string, targetId?: string): Promise<ClaudeScan> {
  if (!window.manager) throw new Error('manager-bridge-missing');
  return window.manager.scan(undefined, projectPaths, provider, codexHome, targetId);
}

export async function loadHarnessAssets() {
  if (!window.manager) throw new Error('manager-bridge-missing');
  return window.manager.harnessAssets();
}
export async function checkUpdate(cfg?: {repo?:string;allowPrerelease?:boolean}) { if(!window.manager) throw new Error('manager-bridge-missing'); return window.manager.updateCheck(cfg); }
export async function downloadUpdate(state:any) { if(!window.manager) throw new Error('manager-bridge-missing'); return window.manager.updateDownload(state); }
export async function openReleasePage(url:string|null) { if(!window.manager) throw new Error('manager-bridge-missing'); return window.manager.updateOpenRelease(url); }

export function friendlyError(e: unknown): string {
  const m = String(e);
  if (m.includes('simultaneous-change')) return '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 읽어주세요.';
  if (m.includes('auth-or-sensitive-excluded')) return '인증·민감 파일은 편집하지 않습니다.';
  if (m.includes('SyntaxError') || m.includes('Unexpected token')) return 'JSON 형식이 올바르지 않습니다. 저장하지 않았습니다.';
  if (m.includes('create-scope-denied')) return '이 위치에는 공식 파일만 만들 수 있습니다.';
  if (m.includes('already-exists')) return '이미 파일이 있습니다.';
  if (m.includes('backup-missing') || m.includes('ENOENT')) return '파일을 찾을 수 없습니다.';
  if (m.includes('translation-import-too-large')) return '번역할 원본이 너무 깁니다. 짧게 나눠서 시도하세요.';
  if (m.includes('translation-import-stale')) return '복사 이후 원본이 바뀌었습니다. 프롬프트를 다시 복사한 뒤 가져오세요.';
  if (m.includes('translation-engine-disabled')) return '번역 엔진이 "사용 안 함"입니다. 설정에서 엔진을 선택하세요.';
  if (m.includes('translation-local-not-installed')) return 'Local AI 모델이 설치되지 않았거나 버전이 다릅니다. 먼저 설치하세요.';
  if (m.includes('translation-local-explain-unsupported')) return '로컬 엔진은 한국어 번역만 지원합니다. 쉬운 설명은 My AI 엔진을 사용하세요.';
  if (m.includes('not-a-file') || m.includes('too-large')) return '읽을 수 없는 대상입니다.';
  if (m.includes('auth-required')) return 'SSH 인증이 필요합니다. 기존 SSH 키 또는 인증 설정을 확인하세요.';
  if (m.includes('permission-denied')) return '원격 파일 접근 권한이 부족합니다.';
  if (m.includes('timeout')) return 'SSH 연결 시간이 초과되었습니다. 원격 호스트 상태를 확인하세요.';
  if (m.includes('offline')) return '원격 호스트에 연결할 수 없습니다.';
  if (m.includes('agent-unavailable')) return 'SSH 접속은 되었지만 원격 Node.js를 찾지 못했습니다.';
  if (m.includes('path-not-discovered')) return '현재 스캔에서 확인한 설정 파일만 관리할 수 있습니다. 다시 탐색해 주세요.';
  if (m.includes('remote-layer-analysis-unsupported')) return '이 원격 환경의 전체 설정 우선순위 분석은 아직 지원하지 않습니다. 탐색된 개별 설정은 관리할 수 있습니다.';
  if (m.includes('remote-codex-profile-registration-unsupported')) return '원격 Codex 계정은 발견된 목록에서 선택할 수 있습니다. 새 경로 등록은 아직 지원하지 않습니다.';
  return `저장하지 않았습니다: ${m.slice(0, 160)}`;
}
