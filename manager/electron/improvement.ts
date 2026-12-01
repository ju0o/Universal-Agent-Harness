/**
 * Deterministic Harness Improvement proposals.
 *
 * Static only: no filesystem, CLI, model, or network access. Callers pass
 * discovered file contents. Every proposal is a suggestion the user reviews,
 * edits, approves, holds, or rejects. Nothing here writes to disk.
 * Approval-gated application reuses the existing managed read/write/create
 * IPC (hash-checked, backup-first) in the UI layer.
 */
import type { InspectorFile, InspectorFinding } from './inspector.js';
import type { AdvisorFinding } from './advisor.js';

export type ImprovementKind =
  | 'merge-duplicate'
  | 'fix-reference'
  | 'new-draft'
  | 'keep-and-verify'
  | 'review-only'
  | 'advisor-suggestion';

export type ImprovementStatus = 'draft' | 'approved' | 'applied' | 'held' | 'rejected';

export interface ImprovementProposal {
  id: string;
  kind: ImprovementKind;
  status: ImprovementStatus;
  title: string;
  problem: string;
  evidence: string[];
  provider: InspectorFile['provider'];
  accountId?: string;
  scope: InspectorFile['scope'];
  /** Real managed paths this proposal touches. Empty for keep/verify-only. */
  targetPaths: string[];
  /** Current content loaded for editing. Undefined when no file edit applies. */
  beforeText?: string;
  /** Hash of beforeText at proposal time. Re-checked before apply. */
  loadedHash?: string;
  /** User-editable draft. Undefined for non-edit proposals. */
  afterText?: string;
  editable: boolean;
  reason: string;
  expectedEffect: string;
  needsCheck: string[];
  preserveExisting: boolean;
  findingCode: string;
  findingId: string;
  createdAt: string;
}

export interface AdvisorHandoffSource {
  id: string;
  title: string;
  kind: string;
  scope: string;
  path?: string;
}

export interface AdvisorHandoffReport {
  id: string;
  provider: InspectorFile['provider'];
  check: string;
  findings: AdvisorFinding[];
  createdAt: string;
  mode: 'direct' | 'manual-import';
}

export interface ImprovementInput {
  provider: InspectorFile['provider'];
  findings: InspectorFinding[];
  files: InspectorFile[];
  now?: string;
}

function shortHash(value: string): string {
  // FNV-1a (browser-safe; matches inspector.ts). IDs only need stability.
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function paragraphsOf(content: string): string[] {
  return content.split(/\r?\n\s*\r?\n/).map((part) => part.trim()).filter((part) => part.length >= 32);
}

/** Longest blank-line-separated block shared by every content (normalized). */
export function commonParagraph(contents: string[]): string | null {
  if (contents.length < 2) return null;
  const sets = contents.map((content) => new Set(paragraphsOf(content).map((p) => p.replace(/\s+/g, ' '))));
  const first = paragraphsOf(contents[0]).map((p) => p.replace(/\s+/g, ' '));
  let best: string | null = null;
  for (const candidate of first) {
    if (!candidate || candidate.length < 32) continue;
    if (sets.every((set) => set.has(candidate))) {
      if (!best || candidate.length > best.length) best = candidate;
    }
  }
  return best;
}

function removeFirstParagraph(content: string, paragraph: string): string | null {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ');
  const target = norm(paragraph);
  const blocks = content.split(/(\r?\n\s*\r?\n)/);
  for (let i = 0; i < blocks.length; i += 2) {
    if (norm(blocks[i]) === target) {
      const next = blocks.slice(0, i).join('') + blocks.slice(i + 2).join('');
      const cleaned = next.replace(/^\s*\r?\n/, '').replace(/\r?\n\s*$/, '\n');
      if (cleaned.trim() === content.trim()) return null;
      return cleaned;
    }
  }
  return null;
}

function proposalId(provider: string, kind: string, findingId: string, target: string): string {
  return `${provider}:${kind}:${shortHash(`${findingId}\n${target}`)}`;
}

const NO_AUTO_DELETE = '삭제·자동 병합은 하지 않았습니다. 적용은 사용자가 승인한 뒤 기존 백업·복구 흐름으로 수행합니다.';

/**
 * Connect Advisor findings to editable proposals bound to real managed files.
 * Only findings whose cited sources resolve to discovered files with loaded
 * content become editable drafts (prefilled with current content, never
 * auto-written). Everything else becomes read-only review material, and
 * findings that favor keeping the setup become keep-and-verify.
 */
export function proposalsFromAdvisor(input: {
  provider: InspectorFile['provider'];
  report: AdvisorHandoffReport;
  sources: AdvisorHandoffSource[];
  files: InspectorFile[];
  now?: string;
}): ImprovementProposal[] {
  const now = input.now ?? new Date().toISOString();
  const bySourceId = new Map(input.sources.map((s) => [s.id, s]));
  const byPath = new Map(input.files.filter((f) => f.exists).map((f) => [f.path, f]));
  const out: ImprovementProposal[] = [];
  for (const finding of input.report.findings.slice(0, 50)) {
    const resolved = [...new Set(finding.sourceIds.map((id) => bySourceId.get(id)?.path).filter((p): p is string => !!p))];
    const targets = resolved.map((p) => byPath.get(p)).filter((f): f is InspectorFile => !!f);
    const evidence = [...finding.evidence.slice(0, 8)];
    const recommendations = finding.recommendations.slice(0, 5);
    const uncertainty = finding.confidence === 'low'
      ? '확신도가 낮습니다. 제안보다 유지가 적절할 수 있습니다.'
      : finding.confidence === 'medium'
        ? '확신도가 중간입니다. 적용 전에 관련 항목을 직접 비교하세요.'
        : '근거가 확인된 제안도 적용 전에 직접 비교하세요.';
    if (!finding.preserveExisting && recommendations.length === 0) continue;
    if (finding.preserveExisting && recommendations.length === 0) {
      out.push({
        id: proposalId(input.provider, 'keep-and-verify', `advisor:${finding.id}`, resolved.join('|') || finding.id),
        kind: 'keep-and-verify', status: 'draft', title: `AI 제안 유지: ${finding.title}`.slice(0, 120),
        problem: finding.problem.slice(0, 1200), evidence,
        provider: input.provider, ...(targets[0]?.accountId ? { accountId: targets[0].accountId } : {}),
        scope: targets[0]?.scope ?? 'unknown', targetPaths: [], editable: false,
        reason: 'AI가 기존 설정을 유지할 수 있다고 판단했습니다. 변경안을 만들지 않았습니다.',
        expectedEffect: '변경 없음.',
        needsCheck: [...evidence.slice(0, 2), uncertainty, NO_AUTO_DELETE].slice(0, 6),
        preserveExisting: true, findingCode: 'advisor-finding', findingId: `advisor:${finding.id}`, createdAt: now,
      });
      continue;
    }
    if (targets.length === 1 && typeof targets[0].content === 'string') {
      const file = targets[0];
      const before = file.content as string;
      out.push({
        id: proposalId(input.provider, 'advisor-suggestion', `advisor:${finding.id}`, file.id),
        kind: 'advisor-suggestion', status: 'draft', title: `AI 제안 반영: ${finding.title}`.slice(0, 120),
        problem: finding.problem.slice(0, 1200), evidence,
        provider: input.provider, ...(file.accountId ? { accountId: file.accountId } : {}),
        scope: file.scope, targetPaths: [file.path],
        beforeText: before, loadedHash: shortHash(before), afterText: before, editable: true,
        reason: 'AI 제안을 현재 내용에 그대로 제시합니다. 무엇도 자동으로 고치지 않았습니다.',
        expectedEffect: '사용자가 수정·승인한 내용만 적용됩니다.',
        needsCheck: [...recommendations, `영향: ${finding.impact}`.slice(0, 500), uncertainty],
        preserveExisting: finding.preserveExisting, findingCode: 'advisor-finding', findingId: `advisor:${finding.id}`, createdAt: now,
      });
      continue;
    }
    if (!targets.length) continue;
    out.push({
      id: proposalId(input.provider, 'review-only', `advisor:${finding.id}`, resolved.join('|')),
      kind: 'review-only', status: 'draft', title: `AI 제안 직접 검토: ${finding.title}`.slice(0, 120),
      problem: finding.problem.slice(0, 1200), evidence,
      provider: input.provider, scope: targets[0]?.scope ?? 'unknown', targetPaths: [],
      editable: false,
      reason: '여러 파일에 걸치거나 내용을 열 수 없어 편집안을 만들지 않았습니다. 제안 목록을 직접 검토하세요.',
      expectedEffect: '효과 없음. 직접 확인용입니다.',
      needsCheck: [...recommendations, uncertainty].slice(0, 6),
      preserveExisting: finding.preserveExisting, findingCode: 'advisor-finding', findingId: `advisor:${finding.id}`, createdAt: now,
    });
  }
  return out;
}

export function buildImprovementProposals(input: ImprovementInput): ImprovementProposal[] {
  const now = input.now ?? new Date().toISOString();
  const byId = new Map(input.files.map((file) => [file.id, file]));
  const out: ImprovementProposal[] = [];

  for (const finding of input.findings) {
    if (finding.provider !== input.provider) continue;
    const files = finding.affectedFileIds.map((id) => byId.get(id)).filter((f): f is InspectorFile => !!f && f.exists);

    if (finding.code === 'duplicate-instruction-text') {
      const withContent = files.filter((f) => typeof f.content === 'string');
      if (withContent.length < 2) continue;
      const common = commonParagraph(withContent.map((f) => f.content as string));
      if (!common) continue;
      const sorted = [...withContent].sort((a, b) => a.id.localeCompare(b.id));
      const keeper = sorted[0];
      for (const target of sorted.slice(1)) {
        // Never merge across scopes (e.g. user-global vs project): the same
        // sentence in different scopes is not proven to be the same directive.
        if (target.scope !== keeper.scope) {
          out.push({
            id: proposalId(input.provider, 'review-only', finding.id, target.id),
            kind: 'review-only', status: 'draft', title: '범위가 다른 동일 문구 직접 확인',
            problem: '같은 문단이 사용자 전역과 프로젝트 등 서로 다른 범위에 있습니다. 범위별 의도가 다를 수 있어 자동으로 통합하지 않습니다.',
            evidence: [...finding.evidence, `범위 A (${keeper.scope}): ${keeper.path}`, `범위 B (${target.scope}): ${target.path}`],
            provider: input.provider, ...(target.accountId ? { accountId: target.accountId } : {}),
            scope: target.scope, targetPaths: [], editable: false,
            reason: '범위가 다르면 같은 문장이라도 적용 조건이 다를 수 있어 통합안을 만들지 않았습니다.',
            expectedEffect: '효과 없음. 직접 확인용입니다.',
            needsCheck: ['두 범위의 의도가 같은지 비교하세요. 같아도 한 곳을 지우기 전에 어느 범위가 우선하는지 확인하세요.', NO_AUTO_DELETE],
            preserveExisting: true, findingCode: finding.code, findingId: finding.id, createdAt: now,
          });
          continue;
        }
        const merged = removeFirstParagraph(target.content as string, common);
        if (!merged) continue;
        const before = target.content as string;
        out.push({
          id: proposalId(input.provider, 'merge-duplicate', finding.id, target.id),
          kind: 'merge-duplicate', status: 'draft',
          title: '중복 지침 통합', problem: finding.summary,
          evidence: [...finding.evidence, `유지: ${keeper.scope}: ${keeper.path}`, `정리 대상: ${target.scope}: ${target.path}`],
          provider: input.provider, ...(target.accountId ? { accountId: target.accountId } : {}),
          scope: target.scope, targetPaths: [target.path],
          beforeText: before, loadedHash: shortHash(before), afterText: merged, editable: true,
          reason: '같은 문단이 여러 파일에 있어 한 곳에서만 관리하도록 정리하는 안입니다. 의미 충돌 판단이 아니라 중복 제거 제안입니다.',
          expectedEffect: '지침이 한 파일에만 남아 이후 수정이 한 곳에서 이뤄집니다.',
          needsCheck: ['남길 파일의 문단이 최신 의도인지 확인하세요.', '정리 대상 파일의 나머지 내용은 그대로 둡니다.'],
          preserveExisting: true, findingCode: finding.code, findingId: finding.id, createdAt: now,
        });
      }
      continue;
    }

    if (finding.code === 'broken-explicit-reference') {
      const editable = files.filter((f) => typeof f.content === 'string');
      if (!editable.length) {
        for (const file of files) {
          out.push({
            id: proposalId(input.provider, 'review-only', finding.id, file.id),
            kind: 'review-only', status: 'draft', title: '끊긴 참조 직접 확인',
            problem: finding.summary, evidence: finding.evidence,
            provider: input.provider, ...(file.accountId ? { accountId: file.accountId } : {}),
            scope: file.scope, targetPaths: [], editable: false,
            reason: '파일 내용을 열 수 없어 경로를 자동으로 고치지 않습니다.', expectedEffect: '효과 없음. 직접 확인용입니다.',
            needsCheck: ['원본 파일에서 참조 경로를 확인하세요.'], preserveExisting: true,
            findingCode: finding.code, findingId: finding.id, createdAt: now,
          });
        }
        continue;
      }
      for (const file of editable) {
        const before = file.content as string;
        out.push({
          id: proposalId(input.provider, 'fix-reference', finding.id, file.id),
          kind: 'fix-reference', status: 'draft', title: '끊긴 참조 경로 수정',
          problem: finding.summary, evidence: finding.evidence,
          provider: input.provider, ...(file.accountId ? { accountId: file.accountId } : {}),
          scope: file.scope, targetPaths: [file.path],
          beforeText: before, loadedHash: shortHash(before), afterText: before, editable: true,
          reason: '참조 대상이 없어 경로를 고치거나 참조를 지우는 안을 직접 작성하도록 현재 내용을 그대로 제시합니다. 자동으로 고치지 않았습니다.',
          expectedEffect: '사용자가 수정한 뒤 승인하면 참조가 다시 연결됩니다.',
          needsCheck: ['올바른 대상 경로인지 확인하세요. 대상이 의도적으로 없는 경우 참조를 지우세요.'],
          preserveExisting: true, findingCode: finding.code, findingId: finding.id, createdAt: now,
        });
      }
      continue;
    }

    if (finding.code === 'reference-not-in-inventory') {
      for (const file of files) {
        out.push({
          id: proposalId(input.provider, 'new-draft', finding.id, file.id),
          kind: 'new-draft', status: 'draft', title: '미확인 참조 대상 초안 만들기',
          problem: finding.summary, evidence: finding.evidence,
          provider: input.provider, ...(file.accountId ? { accountId: file.accountId } : {}),
          scope: file.scope, targetPaths: [], beforeText: undefined, loadedHash: undefined,
          afterText: '', editable: true,
          reason: '탐색 범위 밖 대상이라 파일을 자동 생성하지 않습니다. 필요하면 사용자가 경로와 내용을 정해 초안을 만듭니다.',
          expectedEffect: '사용자가 만든 초안은 기존 생성·검증 흐름으로 저장됩니다.',
          needsCheck: ['어느 범위(사용자 전역/프로젝트)에 둘지 정하세요.', '공식 파일 이름 규칙을 따르세요.'],
          preserveExisting: true, findingCode: finding.code, findingId: finding.id, createdAt: now,
        });
      }
      continue;
    }

    if (finding.code === 'role-definition-overlap-candidate'
      || finding.code === 'deprecated-config-key-candidate'
      || finding.code === 'ignored-config-key-candidate'
      || finding.code === 'duplicate-config-section-candidate') {
      const affected = files.length ? files : [];
      const paths = affected.map((f) => f.path);
      out.push({
        id: proposalId(input.provider, 'keep-and-verify', finding.id, paths.join('|') || finding.id),
        kind: 'keep-and-verify', status: 'draft', title: '기존 설정 유지 + 대조 확인',
        problem: finding.summary, evidence: finding.evidence,
        provider: input.provider,
        ...(affected[0]?.accountId ? { accountId: affected[0].accountId } : {}),
        scope: affected[0]?.scope ?? 'unknown', targetPaths: [],
        editable: false,
        reason: '공급자 로그와 문서 대조가 필요한 후보라 설정을 바꾸는 안을 만들지 않았습니다. 유지가 적절할 수 있습니다.',
        expectedEffect: '변경 없음. 확인 후 유지·보류·반려를 기록합니다.',
        needsCheck: [...finding.resolution ? [finding.resolution] : [], NO_AUTO_DELETE],
        preserveExisting: true, findingCode: finding.code, findingId: finding.id, createdAt: now,
      });
      continue;
    }

    for (const file of files) {
      out.push({
        id: proposalId(input.provider, 'review-only', finding.id, file.id),
        kind: 'review-only', status: 'draft', title: '직접 검토',
        problem: finding.summary, evidence: finding.evidence,
        provider: input.provider, ...(file.accountId ? { accountId: file.accountId } : {}),
        scope: file.scope, targetPaths: [], editable: false,
        reason: '정적 분석만으로 변경안을 만들기 어려워 검토용으로만 제시합니다.',
        expectedEffect: '효과 없음. 직접 확인용입니다.',
        needsCheck: [finding.resolution], preserveExisting: true,
        findingCode: finding.code, findingId: finding.id, createdAt: now,
      });
    }
  }

  return out;
}
