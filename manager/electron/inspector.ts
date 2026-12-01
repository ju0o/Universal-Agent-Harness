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
  status: 'resolved' | 'missing' | 'not-in-inventory';
  certainty: InspectorCertainty;
  evidence: string;
}

export interface InspectorReport {
  provider: InspectorProvider;
  findings: InspectorFinding[];
  relationships: InspectorRelationship[];
  /** Static discovery never establishes runtime application. */
  application: 'not-verified';
}

const instructionKinds = new Set<InspectorKind>(['context', 'rules']);
const comparePath = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLocaleLowerCase();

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
  const prefix = /^[a-zA-Z]:\//.exec(combined)?.[0] ?? (combined.startsWith('/') ? '/' : '');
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

function explicitReferences(file: InspectorFile): Array<{ path: string; line: number; token: string }> {
  if (file.provider !== 'claude' || file.kind !== 'context' || !file.content) return [];
  const text = outsideCodeFences(file.content);
  const found: Array<{ path: string; line: number; token: string }> = [];
  text.split(/\r?\n/).forEach((line, index) => {
    // Claude Code documents @path references in memory/context files. Restrict
    // matches to Markdown-like paths, avoiding email addresses and code blocks.
    const re = /(?:^|\s)@((?:\.\.?\/)?[\w.\-/]+\.(?:md|markdown))[.?!,:;]*(?=$|\s|[)\]])/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(line))) found.push({ path: resolveReference(file.path, match[1]), line: index + 1, token: `@${match[1]}` });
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
  return {
    id: `${input.provider}:${input.code}:${input.files.map((file) => file.id).sort().join('+')}`,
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

function instructionParagraphs(file: InspectorFile): string[] {
  if (!file.content) return [];
  return outsideCodeFences(file.content).split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .filter((part) => part.length >= 32 && !/^#{1,6}\s/.test(part));
}

export function inspectHarness(input: InspectorInput): InspectorReport {
  const files = input.files.filter((file) => file.provider === input.provider);
  const findings: InspectorFinding[] = [];
  const relationships: InspectorRelationship[] = [];
  const byPath = new Map<string, InspectorFile[]>();
  for (const file of files) {
    const key = comparePath(file.path);
    byPath.set(key, [...(byPath.get(key) ?? []), file]);
  }

  for (const file of files.filter((candidate) => candidate.exists && candidate.readable)) {
    for (const ref of explicitReferences(file)) {
      const targetPath = ref.path;
      const target = byPath.get(comparePath(targetPath))?.[0];
      if (target?.exists) {
        relationships.push({ fromFileId: file.id, toFileId: target.id, targetPath, status: 'resolved', certainty: 'confirmed', evidence: `${file.path}:${ref.line} ${ref.token}` });
      } else if (target && !target.exists && (input.completeScopes ?? []).includes(target.scope)) {
        relationships.push({ fromFileId: file.id, toFileId: target.id, targetPath, status: 'missing', certainty: 'confirmed', evidence: `${file.path}:${ref.line} ${ref.token}` });
        findings.push(finding({
          provider: input.provider, code: 'broken-explicit-reference', severity: 'warning', certainty: 'confirmed',
          title: '참조한 파일을 찾지 못함', summary: `${file.path}에서 명시적으로 참조하지만 대상 파일이 현재 탐색 범위에 없습니다.`,
          evidence: [`${file.path}:${ref.line}: ${ref.token}`, `탐색 결과: ${targetPath} 없음`], files: [file, target],
          resolution: '경로와 선택한 환경 범위를 확인하고, 의도된 파일인지 확인하세요. 자동 생성·삭제는 하지 않았습니다.',
        }));
      } else {
        relationships.push({ fromFileId: file.id, targetPath, status: 'not-in-inventory', certainty: 'candidate', evidence: `${file.path}:${ref.line} ${ref.token}` });
        findings.push(finding({
          provider: input.provider, code: 'reference-not-in-inventory', severity: 'info', certainty: 'candidate',
          title: '참조 대상이 이번 탐색에서 확인되지 않음', summary: '대상 파일이 누락된 것인지 탐색 범위 밖인지 확인되지 않았습니다.',
          evidence: [`${file.path}:${ref.line}: ${ref.token}`, `대상: ${targetPath}`], files: [file],
          resolution: '해당 환경의 참조 규칙과 추가 탐색 범위를 확인하세요. 현재 정보만으로 누락을 단정하지 않습니다.',
        }));
      }
    }
  }

  const paragraphs = new Map<string, Array<{ file: InspectorFile; text: string }>>();
  for (const file of files.filter((candidate) => candidate.exists && candidate.readable && instructionKinds.has(candidate.kind))) {
    for (const text of instructionParagraphs(file)) {
      const key = text.toLocaleLowerCase();
      paragraphs.set(key, [...(paragraphs.get(key) ?? []), { file, text }]);
    }
  }
  for (const matches of paragraphs.values()) {
    const distinct = [...new Map(matches.map((match) => [match.file.id, match])).values()];
    if (distinct.length < 2) continue;
    findings.push(finding({
      provider: input.provider, code: 'duplicate-instruction-text', severity: 'info', certainty: 'confirmed',
      title: '동일한 지침 문단이 여러 곳에 있음', summary: '같은 문장이 여러 파일에서 발견됐습니다. 이것만으로 실제 충돌이나 중복 적용이 증명되지는 않습니다.',
      evidence: distinct.map(({ file }) => `${file.scope}: ${file.path}`), files: distinct.map(({ file }) => file),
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

  return { provider: input.provider, findings, relationships, application: 'not-verified' };
}
