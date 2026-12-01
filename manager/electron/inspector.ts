/**
 * Deterministic, static-only Harness Inspector primitives.
 *
 * This module does not access the filesystem, execute provider CLIs, run hooks,
 * connect MCP servers, or invoke AI. Callers pass only the discovered content
 * and metadata they are allowed to inspect.
 */

export type InspectorProvider = 'claude' | 'codex' | 'opencode';
export type InspectorScope = 'managed' | 'install' | 'user' | 'account' | 'project' | 'unknown';
export type InspectorKind = 'context' | 'rules' | 'settings' | 'memory' | 'skills' | 'hooks' | 'plugins' | 'roles' | 'tools' | 'other';
export type InspectorSeverity = 'info' | 'warning' | 'error';
export type InspectorCertainty = 'confirmed' | 'candidate';

export interface InspectorFile {
  id: string;
  provider: InspectorProvider;
  scope: InspectorScope;
  /** Account identity is explicit metadata; no credential data belongs here. */
  accountId?: string;
  projectId?: string;
  path: string;
  /** WSL UNC paths have case-insensitive authority/share but case-sensitive Linux children. */
  pathCaseSensitive?: boolean;
  kind: InspectorKind;
  exists: boolean;
  readable: boolean;
  content?: string;
  modifiedAt?: string;
  /** Only an actual provider/app runtime observation may populate this. */
  application?: 'loaded' | 'not-loaded' | 'unknown';
  /** Structured activity metadata is optional and provider-specific. */
  lastUsedAt?: string;
  enabled?: boolean;
  /** Provider-documented references extracted from structured config, never executed. */
  references?: Array<{ targetPath: string; source: string; line?: number; external?: boolean; optional?: boolean; targetExists?: boolean }>;
  /** Static config notices derived from section/key structure. Values are never kept. */
  notices?: Array<{ kind: 'deprecated-key' | 'ignored-key' | 'duplicate-section' | 'role-definition'; section: string; key: string; detail: string }>;
}

export interface InspectorPlugin {
  name: string;
  source: string;
  scope: InspectorScope;
  enabled: 'enabled' | 'disabled' | 'unknown';
  application: 'loaded' | 'not-loaded' | 'unknown';
}

export interface InspectorPrecedenceRule {
  provider: InspectorProvider;
  /** Scope at higher precedence, then the scope it overrides. */
  higherScope: InspectorScope;
  lowerScope: InspectorScope;
  /** Caller must cite a provider source that establishes this exact relation. */
  source: string;
  appliesTo?: InspectorKind[];
  description?: string;
}

export interface InspectorInput {
  provider: InspectorProvider;
  files: InspectorFile[];
  /** Set only when the caller has evidence that the corresponding inventory is complete. */
  completeScopes?: InspectorScope[];
  precedence?: InspectorPrecedenceRule[];
  plugins?: InspectorPlugin[];
  now?: string;
  staleAfterDays?: number;
}

export interface InspectorFinding {
  id: string;
  provider: InspectorProvider;
  code: string;
  severity: InspectorSeverity;
  certainty: InspectorCertainty;
  title: string;
  summary: string;
  evidence: string[];
  affectedFileIds: string[];
  affectedScopes: InspectorScope[];
  /** No Inspector rule is allowed to infer that a file is active at runtime. */
  actualApplication: 'loaded' | 'not-loaded' | 'unknown';
  resolution: string;
}

export interface InspectorRelationship {
  fromFileId: string;
  toFileId?: string;
  targetPath: string;
  status: 'resolved' | 'missing' | 'not-in-inventory' | 'external' | 'conditional';
  certainty: InspectorCertainty;
  evidence: string;
}

export interface InspectorReport {
  provider: InspectorProvider;
  findings: InspectorFinding[];
  relationships: InspectorRelationship[];
  plugins: InspectorPlugin[];
  /** Static discovery never establishes runtime application. */
  application: 'not-verified';
}

const instructionKinds = new Set<InspectorKind>(['context', 'rules']);
function comparePath(path: string, caseSensitive = false): string {
  const slash = path.replace(/\\/g, '/');
  const unc = slash.startsWith('//');
  const drive = /^[A-Za-z]:/.exec(slash)?.[0] ?? '';
  const rooted = !unc && !drive && slash.startsWith('/');
  const rest = drive ? slash.slice(drive.length) : unc ? slash.slice(2) : slash;
  const parts: string[] = [];
  for (const part of rest.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (parts.length) parts.pop(); else if (!rooted && !unc && !drive) parts.push('..'); }
    else parts.push(part);
  }
  const normalized = `${drive}${unc ? '//' : rooted ? '/' : ''}${parts.join('/')}`.replace(/\/$/, '');
  // WSL's UNC authority/share are Windows names, while paths below the share are Linux names.
  if (unc && caseSensitive) {
    const parts = normalized.slice(2).split('/');
    return `//${parts.slice(0, 2).join('/').toLocaleLowerCase('en-US')}/${parts.slice(2).join('/')}`.replace(/\/$/, '');
  }
  return (drive || unc) && !caseSensitive ? normalized.toLocaleLowerCase('en-US') : normalized;
}

function dirname(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
  const index = normalized.lastIndexOf('/');
  return index < 0 ? '.' : index === 0 ? '/' : normalized.slice(0, index);
}

function resolveReference(sourcePath: string, raw: string): string {
  const source = sourcePath.replace(/\\/g, '/');
  const target = raw.replace(/\\/g, '/');
  const absolute = target.startsWith('/') || /^[a-zA-Z]:\//.test(target);
  const combined = absolute ? target : `${dirname(source)}/${target}`;
  const prefix = /^[a-zA-Z]:\//.exec(combined)?.[0] ?? (combined.startsWith('//') ? '//' : combined.startsWith('/') ? '/' : '');
  const parts: string[] = [];
  for (const part of combined.slice(prefix.length).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (parts.length) parts.pop(); else parts.push('..'); }
    else parts.push(part);
  }
  return `${prefix}${parts.join('/')}`;
}

function outsideCodeFences(text: string): string {
  let fenced = false;
  return text.split(/\r?\n/).map((line) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return ''; }
    return fenced ? '' : line;
  }).join('\n');
}

function explicitReferences(file: InspectorFile): Array<{ path: string; line?: number; token: string; source: string; external?: boolean; optional?: boolean; targetExists?: boolean }> {
  const found: Array<{ path: string; line?: number; token: string; source: string; external?: boolean; optional?: boolean }> = (file.references ?? []).map((ref) => ({
    path: ref.targetPath, ...(ref.line ? { line: ref.line } : {}), token: ref.targetPath, source: ref.source, external: ref.external, optional: ref.optional, targetExists: ref.targetExists,
  }));
  if (file.provider !== 'claude' || file.kind !== 'context' || !file.content) return found;
  const text = outsideCodeFences(file.content);
  text.split(/\r?\n/).forEach((line, index) => {
    // Claude Code documents @path references in memory/context files. Restrict
    // matches to Markdown-like paths, avoiding email addresses and code blocks.
    const re = /(?:^|\s)@((?:[A-Za-z]:)?(?:\.\.?\/|\/)?[\p{L}\p{N}_.\-/]+\.(?:md|markdown))[.?!,:;]*(?=$|\s|[)\]])/giu;
    let match: RegExpExecArray | null;
    while ((match = re.exec(line))) found.push({ path: resolveReference(file.path, match[1]), line: index + 1, token: `@${match[1]}`, source: 'Claude Code @path 참조' });
  });
  return found;
}

function finding(input: {
  provider: InspectorProvider;
  code: string;
  severity: InspectorSeverity;
  certainty: InspectorCertainty;
  title: string;
  summary: string;
  evidence: string[];
  files: InspectorFile[];
  resolution: string;
}): InspectorFinding {
  const affectedScopes = [...new Set(input.files.map((file) => file.scope))];
  const applications = new Set(input.files.map((file) => file.application ?? 'unknown'));
  const actualApplication = applications.size === 1 && applications.has('loaded') ? 'loaded'
    : applications.size === 1 && applications.has('not-loaded') ? 'not-loaded' : 'unknown';
  const identity = JSON.stringify([input.provider, input.code, input.files.map((file) => file.id).sort(), input.evidence]);
  let hash = 2166136261;
  for (let i = 0; i < identity.length; i++) { hash ^= identity.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return {
    id: `${input.provider}:${input.code}:${(hash >>> 0).toString(16)}`,
    provider: input.provider,
    code: input.code,
    severity: input.severity,
    certainty: input.certainty,
    title: input.title,
    summary: input.summary,
    evidence: input.evidence,
    affectedFileIds: [...new Set(input.files.map((file) => file.id))],
    affectedScopes,
    actualApplication,
    resolution: input.resolution,
  };
}

function isOld(date: string | undefined, now: number, days: number): boolean {
  if (!date) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && now - time > days * 24 * 60 * 60 * 1000;
}

function instructionParagraphs(file: InspectorFile): Array<{ text: string; line: number }> {
  if (!file.content) return [];
  const out: Array<{ text: string; line: number }> = [];
  let current: string[] = [];
  let start = 1;
  const flush = () => {
    const text = current.join(' ').trim().replace(/\s+/g, ' ');
    if (text.length >= 32 && !/^#{1,6}\s/.test(text)) out.push({ text, line: start });
    current = [];
  };
  outsideCodeFences(file.content).split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) { flush(); start = index + 2; }
    else { if (!current.length) start = index + 1; current.push(line.trim()); }
  });
  flush();
  return out;
}

export function inspectHarness(input: InspectorInput): InspectorReport {
  const files = input.files.filter((file) => file.provider === input.provider);
  const findings: InspectorFinding[] = [];
  const relationships: InspectorRelationship[] = [];
  const byPath = new Map<string, InspectorFile[]>();
  for (const file of files) {
    const key = comparePath(file.path, file.pathCaseSensitive);
    byPath.set(key, [...(byPath.get(key) ?? []), file]);
  }

  for (const file of files.filter((candidate) => candidate.exists && candidate.readable)) {
    for (const ref of explicitReferences(file)) {
      const targetPath = ref.path;
      if (ref.external) {
        relationships.push({ fromFileId: file.id, targetPath, status: 'external', certainty: 'confirmed', evidence: `${ref.source}: ${ref.token}` });
        continue;
      }
      const target = byPath.get(comparePath(targetPath, file.pathCaseSensitive))?.[0];
      const sourceEvidence = `${ref.source} · ${file.path}${ref.line ? `:${ref.line}` : ''}: ${ref.token}`;
      if (ref.targetExists === false && !ref.optional) {
        relationships.push({ fromFileId: file.id, ...(target ? { toFileId: target.id } : {}), targetPath, status: 'missing', certainty: 'confirmed', evidence: sourceEvidence });
        findings.push(finding({
          provider: input.provider, code: 'broken-explicit-reference', severity: 'warning', certainty: 'confirmed',
          title: '참조한 파일을 찾지 못함', summary: '공식 설정의 명시적 참조 대상을 검사했지만 현재 환경에 파일이 없습니다.',
          evidence: [sourceEvidence, `탐색 결과: ${targetPath} 없음`], files: [file, ...(target ? [target] : [])],
          resolution: '경로와 선택한 환경 범위를 확인하고, 의도된 파일인지 확인하세요. 자동 생성·삭제는 하지 않았습니다.',
        }));
      } else if (target?.exists || ref.targetExists === true) {
        relationships.push({ fromFileId: file.id, ...(target ? { toFileId: target.id } : {}), targetPath, status: 'resolved', certainty: ref.optional ? 'candidate' : 'confirmed', evidence: sourceEvidence });
      } else if (ref.optional) {
        relationships.push({ fromFileId: file.id, ...(target ? { toFileId: target.id } : {}), targetPath, status: 'conditional', certainty: 'candidate', evidence: sourceEvidence });
      } else if (target && !target.exists && (input.completeScopes ?? []).includes(target.scope)) {
        relationships.push({ fromFileId: file.id, toFileId: target.id, targetPath, status: 'missing', certainty: 'confirmed', evidence: sourceEvidence });
        findings.push(finding({
          provider: input.provider, code: 'broken-explicit-reference', severity: 'warning', certainty: 'confirmed',
          title: '참조한 파일을 찾지 못함', summary: `${file.path}에서 명시적으로 참조하지만 대상 파일이 현재 탐색 범위에 없습니다.`,
          evidence: [sourceEvidence, `탐색 결과: ${targetPath} 없음`], files: [file, target],
          resolution: '경로와 선택한 환경 범위를 확인하고, 의도된 파일인지 확인하세요. 자동 생성·삭제는 하지 않았습니다.',
        }));
      } else {
        relationships.push({ fromFileId: file.id, targetPath, status: 'not-in-inventory', certainty: 'candidate', evidence: sourceEvidence });
        findings.push(finding({
          provider: input.provider, code: 'reference-not-in-inventory', severity: 'info', certainty: 'candidate',
          title: '참조 대상이 이번 탐색에서 확인되지 않음', summary: '대상 파일이 누락된 것인지 탐색 범위 밖인지 확인되지 않았습니다.',
          evidence: [sourceEvidence, `대상: ${targetPath}`], files: [file],
          resolution: '해당 환경의 참조 규칙과 추가 탐색 범위를 확인하세요. 현재 정보만으로 누락을 단정하지 않습니다.',
        }));
      }
    }
  }

  const paragraphs = new Map<string, Array<{ file: InspectorFile; text: string; line: number }>>();
  const byPolarity = new Map<string, Array<{ file: InspectorFile; text: string; line: number; polarity: string }>>();
  for (const file of files.filter((candidate) => candidate.exists && candidate.readable && instructionKinds.has(candidate.kind))) {
    for (const { text, line } of instructionParagraphs(file)) {
      const match = { file, text, line };
      paragraphs.set(text, [...(paragraphs.get(text) ?? []), match]);
      const comparison = compareDirective(text);
      if (comparison) {
        const prior = (byPolarity.get(comparison.key) ?? []).find((item) => item.polarity !== comparison.polarity && item.file.id !== file.id);
        if (prior) findings.push(finding({
          provider: input.provider, code: 'direct-instruction-conflict-candidate', severity: 'warning', certainty: 'candidate',
          title: '서로 반대되는 지침 후보', summary: '두 문장이 제한된 부정·필수 표현만 다릅니다. 문맥과 적용 범위를 비교해야 실제 충돌인지 판단할 수 있습니다.',
          evidence: [`${prior.file.scope}: ${prior.file.path}:${prior.line} — ${prior.text}`, `${file.scope}: ${file.path}:${line} — ${text}`],
          files: [prior.file, file], resolution: '두 지침의 조건과 적용 범위를 비교하세요. Inspector는 어느 지침도 우선 적용하거나 변경하지 않습니다.',
        }));
        byPolarity.set(comparison.key, [...(byPolarity.get(comparison.key) ?? []), { ...match, polarity: comparison.polarity }]);
      }
    }
  }
  for (const matches of paragraphs.values()) {
    const distinct = [...new Map(matches.map((match) => [match.file.id, match])).values()];
    if (distinct.length < 2) continue;
    findings.push(finding({
      provider: input.provider, code: 'duplicate-instruction-text', severity: 'info', certainty: 'confirmed',
      title: '동일한 지침 문단이 여러 곳에 있음', summary: '같은 문장이 여러 파일에서 발견됐습니다. 이것만으로 실제 충돌이나 중복 적용이 증명되지는 않습니다.',
      evidence: distinct.map(({ file, line }) => `${file.scope}: ${file.path}:${line}`), files: distinct.map(({ file }) => file),
      resolution: '각 파일의 범위와 의도를 비교하세요. 통합·삭제는 직접 검토 후 결정합니다.',
    }));
  }

  const precedence = (input.precedence ?? []).filter((rule) => rule.provider === input.provider);
  for (const rule of precedence) {
    const higher = files.filter((file) => file.exists && file.scope === rule.higherScope && (!rule.appliesTo || rule.appliesTo.includes(file.kind)));
    const lower = files.filter((file) => file.exists && file.scope === rule.lowerScope && (!rule.appliesTo || rule.appliesTo.includes(file.kind)));
    if (!higher.length || !lower.length) continue;
    findings.push(finding({
      provider: input.provider, code: 'documented-precedence-overlap', severity: 'info', certainty: 'confirmed',
      title: '공식 우선순위가 다른 설정 범위와 겹침', summary: rule.description ?? `${rule.higherScope} 범위가 ${rule.lowerScope} 범위보다 우선한다고 전달된 공급자 규칙이 있습니다.`,
      evidence: [rule.source, ...higher.map((file) => `상위: ${file.path}`), ...lower.map((file) => `하위: ${file.path}`)], files: [...higher, ...lower],
      resolution: '각 범위의 값이 실제로 충돌하는지 비교하세요. Inspector는 값을 변경하거나 실행 적용을 단정하지 않습니다.',
    }));
  }

  const now = Date.parse(input.now ?? new Date().toISOString());
  const staleAfterDays = Math.max(30, input.staleAfterDays ?? 180);
  for (const file of files.filter((candidate) => candidate.exists && (candidate.kind === 'context' || candidate.kind === 'rules' || candidate.kind === 'skills' || candidate.kind === 'roles'))) {
    if (!isOld(file.modifiedAt, now, staleAfterDays)) continue;
    findings.push(finding({
      provider: input.provider, code: 'old-file-review-candidate', severity: 'info', certainty: 'candidate',
      title: '오래되어 검토할 수 있는 항목', summary: `${file.path}의 수정 시점이 ${staleAfterDays}일보다 이전입니다. 현재 사용 여부는 확인되지 않았습니다.`,
      evidence: [`마지막 수정: ${file.modifiedAt}`], files: [file],
      resolution: '현재 업무와 내용이 맞는지 검토하세요. 오래됐다는 이유만으로 비활성화하거나 삭제하지 않습니다.',
    }));
  }

  for (const file of files.filter((candidate) => candidate.exists && (candidate.kind === 'hooks' || candidate.kind === 'plugins'))) {
    if (file.enabled === true || file.enabled === false || file.application === 'loaded' || file.application === 'not-loaded') continue;
    findings.push(finding({
      provider: input.provider, code: 'hook-plugin-relevance-unknown', severity: 'info', certainty: 'candidate',
      title: file.kind === 'hooks' ? 'Hook의 현재 관련성이 확인되지 않음' : 'Plugin의 현재 관련성이 확인되지 않음',
      summary: '항목을 발견했지만 현재 프로젝트에서 사용하거나 실행하는지는 정적 탐색으로 확인할 수 없습니다.',
      evidence: [`발견된 위치: ${file.path}`, `범위: ${file.scope}`], files: [file],
      resolution: '설정 내용과 해당 공급자의 로딩 조건을 직접 확인하세요. Hook이나 Plugin 코드는 실행하지 않았습니다.',
    }));
  }

  for (const file of files.filter((candidate) => candidate.exists && (candidate.notices?.length ?? 0) > 0)) {
    for (const notice of file.notices ?? []) {
      if (notice.kind === 'deprecated-key') findings.push(finding({
        provider: input.provider, code: 'deprecated-config-key-candidate', severity: 'info', certainty: 'candidate',
        title: '사용 중단 예정 설정 키 후보', summary: `[${notice.section}] ${notice.key} 항목이 설정 구조에 있습니다. 공급자 로그가 deprecated로 보고하는지와 대조하세요.`,
        evidence: [`발견된 위치: ${file.path}`, `범위: ${file.scope}`, `구조: [${notice.section}] ${notice.key}`, notice.detail], files: [file],
        resolution: '해당 키를 삭제하거나 수정하지 않았습니다. 공급자 로그와 공식 문서에서 현재 동작을 확인한 뒤 직접 판단하세요.',
      }));
      else if (notice.kind === 'ignored-key') findings.push(finding({
        provider: input.provider, code: 'ignored-config-key-candidate', severity: 'info', certainty: 'candidate',
        title: '무시되는 설정 키 후보', summary: `[${notice.section}] ${notice.key} 항목이 설정 구조에 있습니다. 공급자 로그가 무시된다고 보고하는지와 대조하세요.`,
        evidence: [`발견된 위치: ${file.path}`, `범위: ${file.scope}`, `구조: [${notice.section}] ${notice.key}`, notice.detail], files: [file],
        resolution: '원인을 단정하지 않았고 설정을 수정하지 않았습니다. 공급자 로그와 공식 문서에서 적용 조건을 확인하세요.',
      }));
      else findings.push(finding({
        provider: input.provider, code: 'duplicate-config-section-candidate', severity: 'info', certainty: 'candidate',
        title: '동일 파일 내 중복 섹션 후보', summary: `[${notice.section}] 섹션이 동일 파일에 반복됩니다. 공급자가 동일 계층 중복 정의로 보고하는지와 대조하세요.`,
        evidence: [`발견된 위치: ${file.path}`, `범위: ${file.scope}`, `구조: [${notice.section}]`, notice.detail], files: [file],
        resolution: '중복 정의를 삭제하지 않았습니다. 어느 정의가 적용되는지는 공급자 로그와 문서로 확인하세요.',
      }));
    }
  }

  if (input.provider === 'codex') {
    const roleFiles = new Map<string, InspectorFile[]>();
    for (const file of files.filter((candidate) => candidate.exists && candidate.kind === 'roles')) {
      const marker = /([^\\/]+)\.toml$/i.exec(file.path.replace(/\\/g, '/'));
      if (!marker) continue;
      const name = marker[1].toLowerCase();
      roleFiles.set(name, [...(roleFiles.get(name) ?? []), file]);
    }
    const configRoles = new Map<string, InspectorFile[]>();
    for (const file of files.filter((candidate) => candidate.exists && (candidate.notices?.length ?? 0) > 0)) {
      for (const notice of file.notices ?? []) {
        if (notice.kind !== 'role-definition') continue;
        const name = notice.key.toLowerCase();
        configRoles.set(name, [...(configRoles.get(name) ?? []), file]);
      }
    }
    for (const [name, configs] of configRoles) {
      const roles = roleFiles.get(name) ?? [];
      if (!roles.length) continue;
      findings.push(finding({
        provider: input.provider, code: 'role-definition-overlap-candidate', severity: 'info', certainty: 'candidate',
        title: '역할 정의 겹침 후보', summary: `역할 '${name}'이(가) 설정 구조와 agents 파일에 함께 나타납니다. Codex 로그가 동일 계층 중복 정의로 보고하는지와 대조하세요.`,
        evidence: [...configs.map((file) => `설정: ${file.scope}: ${file.path} [agents.${name}]`), ...roles.map((file) => `역할 파일: ${file.scope}: ${file.path}`), '실제 적용 여부: 미검증'],
        files: [...configs, ...roles],
        resolution: '어느 정의가 적용되는지 Codex 로그와 공식 문서로 확인하세요. 중복 정의를 삭제하거나 설정을 수정하지 않았습니다.',
      }));
    }
  }

  return { provider: input.provider, findings, relationships, plugins: input.plugins ?? [], application: 'not-verified' };
}

function compareDirective(text: string): { key: string; polarity: string } | undefined {
  const words = text.toLocaleLowerCase().match(/\b(?:always|never|must(?:\s+not)?|should(?:\s+not)?|do(?:\s+not)?|don't|mustn't|shouldn't)\b/g);
  if (!words?.length) return undefined;
  const polarity = words.map((word) => /never|not|n't/.test(word) ? 'negative' : 'positive').join('|');
  const key = text.toLocaleLowerCase().replace(/\b(?:always|never|must(?:\s+not)?|should(?:\s+not)?|do(?:\s+not)?|don't|mustn't|shouldn't)\b/g, '<polarity>').replace(/\s+/g, ' ').trim();
  return { key, polarity };
}
