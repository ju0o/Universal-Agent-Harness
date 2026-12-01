/**
 * Experience Analyzer: static-only derivation of improvement candidates from
 * user-selected Memory and work experience. No filesystem, model, or network
 * access. Memory is never treated as ground truth: every candidate carries
 * its source, uncertainty, and a verification step.
 *
 * The caller passes ONLY explicitly selected material (memory files the user
 * checked, notes the user typed or pasted). Full session history is never
 * collected here.
 */
import { commonParagraph } from './improvement.js';

export type ExperienceKind =
  | 'repeated-task'
  | 'recurring-error'
  | 'stale-memory'
  | 'contradiction-candidate'
  | 'unresolved';

export interface ExperienceMemory {
  id: string;
  path: string;
  scope: string;
  content: string;
  modifiedAt?: string;
}

export interface ExperienceCandidate {
  id: string;
  kind: ExperienceKind;
  topic: string;
  evidence: string[];
  sourceIds: string[];
  suggestedDirection: string;
  uncertainty: string;
  createdAt: string;
}

const ERROR_HINT = /(실패|오류|에러|실수|안 됨|안됨|못했|못함|실패했|깨짐|고장|문제가 생|다시 발생|여전히|TODO|FIXME|미해결|unresolved|failed|failure|error\b|broke)/i;
const UNRESOLVED_HINT = /(\?|？|어떻게|왜|모르|확실하지|애매|TODO|FIXME|미해결|unresolved|help)/i;
const STALE_AFTER_DAYS = 180;

function shortHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function paragraphsOf(content: string): string[] {
  return content.split(/\r?\n\s*\r?\n/).map((part) => part.trim()).filter((part) => part.length >= 24);
}

/** Strip negation markers so opposite directives collapse to one comparison key. */
function stripNegation(text: string): string {
  return text
    .replace(/\b(always|never|not|n't|no|don't|doesn't|shouldn't|mustn't|cannot|can't|won't)\b/gi, '')
    .replace(/(항상|절대|반드시|무조건|않|못|말고|말 것|금지|불가|해서는 안|하지 마|하지마)/g, '')
    .replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

function isOld(modifiedAt: string | undefined, now: number): boolean {
  if (!modifiedAt) return false;
  const time = Date.parse(modifiedAt);
  return Number.isFinite(time) && now - time > STALE_AFTER_DAYS * 24 * 60 * 60 * 1000;
}

export function analyzeExperience(input: {
  memories: ExperienceMemory[];
  notes: string[];
  now?: string;
}): ExperienceCandidate[] {
  const now = input.now ?? new Date().toISOString();
  const nowMs = Date.parse(now);
  const out: ExperienceCandidate[] = [];
  const memories = input.memories.filter((m) => m.content.trim().length > 0);
  const key = (kind: string, topic: string) => `experience:${kind}:${shortHash(topic)}`;

  const texts = memories.map((m) => m.content);
  if (texts.length >= 2) {
    const shared = commonParagraph(texts.map((t) => t));
    if (shared) {
      const holders = memories.filter((m) => m.content.replace(/\s+/g, ' ').includes(shared.replace(/\s+/g, ' ').slice(0, 60)));
      out.push({
        id: key('repeated-task', shared.slice(0, 80)), kind: 'repeated-task',
        topic: `여러 기억에 반복되는 업무 방식: ${shared.slice(0, 80)}`,
        evidence: holders.map((m) => `${m.scope}: ${m.path}`),
        sourceIds: holders.map((m) => m.id),
        suggestedDirection: '기존 Skill 보완 또는 신규 Skill 초안 검토. 반복되면 Skill로 승격할 후보입니다.',
        uncertainty: '기억이 현재도 유효한지 확인되지 않았습니다. 반복 기록이 곧 Best Practice는 아닙니다.',
        createdAt: now,
      });
    }
  }

  for (const memory of memories) {
    const errorLines = memory.content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 12 && ERROR_HINT.test(l)).slice(0, 5);
    if (errorLines.length) {
      out.push({
        id: key('recurring-error', `${memory.id}:${errorLines[0].slice(0, 60)}`), kind: 'recurring-error',
        topic: `반복 오류 기록: ${errorLines[0].slice(0, 80)}`,
        evidence: [`${memory.scope}: ${memory.path}`, ...errorLines.slice(0, 3)],
        sourceIds: [memory.id],
        suggestedDirection: 'Rules 수정·추가 후보, 또는 실패 패턴을 피하는 업무 방식 정리.',
        uncertainty: '기록된 실패가 지금도 재현되는지 확인되지 않았습니다. 원인을 단정하지 마세요.',
        createdAt: now,
      });
    }
    if (isOld(memory.modifiedAt, nowMs)) {
      out.push({
        id: key('stale-memory', memory.id), kind: 'stale-memory',
        topic: `오래된 기억 검토: ${memory.path.split(/[\\/]/).pop() ?? memory.path}`,
        evidence: [`${memory.scope}: ${memory.path}`, `마지막 수정: ${memory.modifiedAt}`],
        sourceIds: [memory.id],
        suggestedDirection: 'Memory 수정·삭제 후보. 현재도 맞는지 확인 후 유지·수정·정리를 결정하세요.',
        uncertainty: '오래됐다는 이유만으로 불필요하다고 판단하지 마세요.',
        createdAt: now,
      });
    }
  }

  const sentences: Array<{ text: string; key: string; from: string; sid: string }> = [];
  for (const memory of memories) {
    for (const line of memory.content.split(/\r?\n/)) {
      const t = line.trim();
      if (t.length < 24 || t.length > 400) continue;
      const k = stripNegation(t);
      if (k.length < 16) continue;
      sentences.push({ text: t, key: k, from: `${memory.scope}: ${memory.path}`, sid: memory.id });
    }
  }
  const seen = new Set<string>();
  for (let i = 0; i < sentences.length; i++) {
    for (let j = i + 1; j < sentences.length; j++) {
      const a = sentences[i];
      const b = sentences[j];
      if (a.key !== b.key || a.text.replace(/\s+/g, ' ') === b.text.replace(/\s+/g, ' ')) continue;
      const pair = [a.text, b.text].sort().join('\n');
      if (seen.has(pair)) continue;
      seen.add(pair);
      if (out.length > 60) break;
      out.push({
        id: key('contradiction-candidate', pair.slice(0, 80)), kind: 'contradiction-candidate',
        topic: '서로 반대되는 기억 후보',
        evidence: [`${a.from} — ${a.text.slice(0, 200)}`, `${b.from} — ${b.text.slice(0, 200)}`],
        sourceIds: [...new Set([a.sid, b.sid])],
        suggestedDirection: '적용 범위·우선순위 확인 후 한쪽 유지 또는 Rules 통합 검토.',
        uncertainty: '부정 표현 차이만으로 실제 충돌이 확정되지 않습니다. 문맥을 비교하세요.',
        createdAt: now,
      });
    }
  }

  input.notes.map((n) => n.trim()).filter((n) => n.length >= 12).slice(0, 10).forEach((note, index) => {
    const kind: ExperienceKind = ERROR_HINT.test(note) ? 'recurring-error' : UNRESOLVED_HINT.test(note) ? 'unresolved' : 'repeated-task';
    out.push({
      id: `experience:note:${index}:${shortHash(note.slice(0, 120))}`, kind,
      topic: note.slice(0, 100),
      evidence: [`사용자 선택 경험 ${index + 1}`],
      sourceIds: [],
      suggestedDirection: kind === 'recurring-error'
        ? 'Rules 수정 후보 또는 Advisor 분석 권장.'
        : kind === 'unresolved'
          ? 'Advisor에서 분석하거나 추가 확인이 필요한 항목으로 기록하세요.'
          : '기존 Skill·Rules와 비교 후 Skill 승격 후보로 검토하세요.',
      uncertainty: '사용자 작성 메모는 선택된 범위에서만 유효합니다. 전체 세션 대표성이 없습니다.',
      createdAt: now,
    });
  });

  return out.slice(0, 60);
}

export const HARNESS_REVIEW_SKILL_DRAFT = `---
name: harness-review
description: 작업 경험을 Harness 개선 후보로 기록할 때 사용
---

# Harness Review

이 세션에서 반복된 작업, 실패와 해결, 오래되거나 모순되는 기억을 발견하면
아래 형식으로 정리하세요. 이 스킬은 파일을 바꾸지 않으며, 네트워크로
전송하지도 않습니다. 정리한 내용은 사용자가 Harness Manager Advisor의
수동 가져오기에 붙여넣거나 Experience 분석에 직접 입력합니다.

## 기록 형식

- 언제: 날짜와 작업 맥락 한 줄
- 무엇: 반복된 작업 또는 발생한 오류와 해결 과정
- 결과: 성공·실패·미해결 중 하나 (효과 미확인 시 성공으로 쓰지 않기)
- 반복 여부: 처음인지 반복인지, 관련 파일이 있다면 경로
- 하네스 관련: 기존 Skill·Rules·Memory 중 관련 항목 (없으면 없음)

## 주의

- 전체 세션 기록을 자동 수집하지 마세요. 사용자가 고른 내용만 다룹니다.
- 기억은 항상 사실이 아닙니다. 오래된 정보·모순 가능성에 불확실함을 함께 적으세요.
- 개선 제안은 권고일 뿐이며 적용은 Harness Manager의 승인 흐름을 따릅니다.

## 설치 방법

이 파일은 초안입니다. 사용자가 원할 때만 공식 Skill 위치에 저장하세요.
예: Claude Code 사용자 전역 \`~/.claude/skills/harness-review/SKILL.md\`,
Codex \`$CODEX_HOME/skills/harness-review/SKILL.md\`,
OpenCode 프로젝트 \`.opencode/skills/harness-review/SKILL.md\`.
`;
