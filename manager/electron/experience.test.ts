import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeExperience, HARNESS_REVIEW_SKILL_DRAFT } from './experience.js';
import { proposalsFromAdvisor } from './improvement.js';

describe('experience analyzer (fixture)', () => {
  it('finds repeated work across memories without inventing facts', () => {
    const shared = 'Always verify the backup exists before editing production configuration files.';
    const rows = analyzeExperience({ memories: [
      { id: 'm1', path: '/mem/a.md', scope: 'user', content: `${shared}\n\nFirst note.` },
      { id: 'm2', path: '/mem/b.md', scope: 'project', content: `Second note.\n\n${shared}` },
    ], notes: [] });
    const repeated = rows.filter((r) => r.kind === 'repeated-task');
    assert.equal(repeated.length, 1);
    assert.ok(repeated[0].evidence.some((e) => e.includes('/mem/a.md')));
    assert.ok(repeated[0].uncertainty.length > 0);
  });

  it('flags recurring errors, stale memories, and contradictions as candidates', () => {
    const rows = analyzeExperience({ memories: [
      { id: 'm1', path: '/mem/err.md', scope: 'user', content: 'Build failed twice with the same error on Friday.\n\nSome other line here.' },
      { id: 'm2', path: '/mem/old.md', scope: 'user', content: 'Old habit from last year that may still apply.', modifiedAt: '2020-01-01T00:00:00.000Z' },
      { id: 'm3', path: '/mem/c1.md', scope: 'user', content: 'Always preserve the existing user configuration before making any change in this workflow.' },
      { id: 'm4', path: '/mem/c2.md', scope: 'project', content: 'Never preserve the existing user configuration before making any change in this workflow.' },
    ], notes: ['Why does the deploy keep failing on Fridays?'] });
    assert.ok(rows.some((r) => r.kind === 'recurring-error'));
    assert.ok(rows.some((r) => r.kind === 'stale-memory'));
    assert.ok(rows.some((r) => r.kind === 'contradiction-candidate'));
    assert.ok(rows.some((r) => r.kind === 'unresolved'));
    assert.ok(rows.every((r) => r.uncertainty.length > 0 && !/자동 삭제|삭제하세요/.test(r.suggestedDirection)));
  });

  it('never treats notes as session-wide evidence', () => {
    const rows = analyzeExperience({ memories: [], notes: ['First note about Friday deploys failing.'] });
    assert.equal(rows.length, 1);
    assert.match(rows[0].uncertainty, /선택된 범위/);
  });
});

describe('advisor findings to proposals (fixture)', () => {
  it('binds a single-file finding to an editable draft with current content', () => {
    const rows = proposalsFromAdvisor({
      provider: 'claude',
      report: { id: 'r1', provider: 'claude', check: 'context', createdAt: '2026-01-01T00:00:00.000Z', mode: 'direct', findings: [
        { id: 'f1', title: 'Tighten context', problem: 'Context is too long.', evidence: ['src-1'], sourceIds: ['src-1'], impact: 'token waste', confidence: 'high', recommendations: ['Trim the intro.'], preserveExisting: false },
      ] },
      sources: [{ id: 'src-1', title: 'Context 1', kind: 'context', scope: 'user', path: '/a.md' }],
      files: [{ id: 'user:/a.md', provider: 'claude', scope: 'user', kind: 'context', path: '/a.md', exists: true, readable: true, content: '# Guide\n\nLong intro here.' }],
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'advisor-suggestion');
    assert.deepEqual(rows[0].targetPaths, ['/a.md']);
    assert.equal(rows[0].afterText, rows[0].beforeText);
    assert.equal(rows[0].editable, true);
  });

  it('keeps preserve-only findings without file edits', () => {
    const rows = proposalsFromAdvisor({
      provider: 'claude',
      report: { id: 'r2', provider: 'claude', check: 'context', createdAt: '2026-01-01T00:00:00.000Z', mode: 'manual-import', findings: [
        { id: 'f1', title: 'Keep setup', problem: 'Setup looks fine.', evidence: ['src-1'], sourceIds: ['src-1'], impact: 'none', confidence: 'high', recommendations: [], preserveExisting: true },
      ] },
      sources: [{ id: 'src-1', title: 'Context 1', kind: 'context', scope: 'user', path: '/a.md' }],
      files: [{ id: 'user:/a.md', provider: 'claude', scope: 'user', kind: 'context', path: '/a.md', exists: true, readable: true, content: '# Guide' }],
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'keep-and-verify');
    assert.deepEqual(rows[0].targetPaths, []);
  });

  it('drops findings whose sources do not resolve to discovered files', () => {
    const rows = proposalsFromAdvisor({
      provider: 'claude',
      report: { id: 'r3', provider: 'claude', check: 'context', createdAt: '2026-01-01T00:00:00.000Z', mode: 'direct', findings: [
        { id: 'f1', title: 'Ghost', problem: 'Unknown source.', evidence: ['x'], sourceIds: ['src-9'], impact: 'none', confidence: 'low', recommendations: ['Do something.'], preserveExisting: false },
      ] },
      sources: [],
      files: [],
    });
    assert.equal(rows.length, 0);
  });

  it('ships an opt-in review skill draft that changes nothing', () => {
    assert.match(HARNESS_REVIEW_SKILL_DRAFT, /harness-review/);
    assert.match(HARNESS_REVIEW_SKILL_DRAFT, /파일을 바꾸지 않/);
    assert.match(HARNESS_REVIEW_SKILL_DRAFT, /원할 때만/);
  });
});
