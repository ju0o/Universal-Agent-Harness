import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { inspectHarness, type InspectorFile } from './inspector.js';

const file = (patch: Partial<InspectorFile> & Pick<InspectorFile, 'id' | 'provider' | 'scope' | 'path' | 'kind'>): InspectorFile => ({
  exists: true, readable: true, ...patch,
});

describe('static Harness Inspector', () => {
  it('links explicit Claude Markdown references and reports missing targets only for complete inventory', () => {
    const report = inspectHarness({
      provider: 'claude', completeScopes: ['user'], files: [
        file({ id: 'root', provider: 'claude', scope: 'user', kind: 'context', path: 'C:/home/.claude/CLAUDE.md', content: 'Read @rules/team.md for the team workflow.\n\n```md\n@ghost.md\n```' }),
        file({ id: 'missing', provider: 'claude', scope: 'user', kind: 'rules', path: 'C:/home/.claude/rules/team.md', exists: false, readable: false }),
      ],
    });
    assert.equal(report.application, 'not-verified');
    assert.equal(report.relationships.length, 1);
    assert.equal(report.relationships[0].status, 'missing');
    assert.equal(report.relationships[0].targetPath, 'C:/home/.claude/rules/team.md');
    assert.equal(report.findings[0].certainty, 'confirmed');
    assert.match(report.findings[0].resolution, /자동 생성·삭제/);
  });

  it('keeps references outside the inventory as candidates rather than confirmed missing files', () => {
    const report = inspectHarness({
      provider: 'claude', files: [
        file({ id: 'root', provider: 'claude', scope: 'user', kind: 'context', path: '/home/u/.claude/CLAUDE.md', content: 'See @../shared/WORKFLOW.md for details.' }),
      ],
    });
    assert.equal(report.relationships[0].status, 'not-in-inventory');
    assert.equal(report.relationships[0].certainty, 'candidate');
  });

  it('accepts sentence punctuation after an explicit reference without including it in the target path', () => {
    const report = inspectHarness({ provider: 'claude', files: [
      file({ id: 'root', provider: 'claude', scope: 'user', kind: 'context', path: '/home/u/.claude/CLAUDE.md', content: 'Also read @outside.md.' }),
    ] });
    assert.equal(report.relationships.length, 1);
    assert.equal(report.relationships[0].targetPath, '/home/u/.claude/outside.md');
    assert.equal(report.relationships[0].status, 'not-in-inventory');
  });

  it('does not interpret Claude @ references in Codex or OpenCode content', () => {
    for (const provider of ['codex', 'opencode'] as const) {
      const report = inspectHarness({ provider, files: [
        file({ id: 'root', provider, scope: 'user', kind: 'context', path: '/home/u/AGENTS.md', content: 'See @missing.md for details.' }),
      ] });
      assert.deepEqual(report.relationships, []);
    }
  });

  it('flags exact duplicated instruction text but does not claim an execution conflict', () => {
    const duplicated = 'Always preserve the existing user configuration before making any change.';
    const report = inspectHarness({ provider: 'codex', files: [
      file({ id: 'global', provider: 'codex', scope: 'user', kind: 'context', path: 'C:/home/.codex/AGENTS.md', content: duplicated }),
      file({ id: 'project', provider: 'codex', scope: 'project', projectId: 'repo', kind: 'context', path: 'C:/repo/AGENTS.md', content: duplicated }),
    ] });
    const finding = report.findings.find((item) => item.code === 'duplicate-instruction-text');
    assert.ok(finding);
    assert.equal(finding.certainty, 'confirmed');
    assert.deepEqual(new Set(finding.affectedScopes), new Set(['user', 'project']));
    assert.equal(finding.actualApplication, 'unknown');
    assert.match(finding.summary, /증명되지는 않습니다/);
  });

  it('uses only caller-provided documented precedence and keeps provider rules separate', () => {
    const files = [
      file({ id: 'user', provider: 'claude', scope: 'user', kind: 'settings', path: '/home/u/.claude/settings.json' }),
      file({ id: 'project', provider: 'claude', scope: 'project', kind: 'settings', path: '/repo/.claude/settings.json' }),
      file({ id: 'codex', provider: 'codex', scope: 'user', kind: 'settings', path: '/home/u/.codex/config.toml' }),
    ];
    const rule = { provider: 'claude' as const, higherScope: 'project' as const, lowerScope: 'user' as const, source: 'Claude settings docs#precedence', appliesTo: ['settings' as const] };
    const claude = inspectHarness({ provider: 'claude', files, precedence: [rule] });
    const codex = inspectHarness({ provider: 'codex', files, precedence: [rule] });
    assert.equal(claude.findings.filter((item) => item.code === 'documented-precedence-overlap').length, 1);
    assert.equal(codex.findings.filter((item) => item.code === 'documented-precedence-overlap').length, 0);
  });

  it('treats age and unknown Hook or Plugin relevance only as candidates without removal advice', () => {
    const report = inspectHarness({ provider: 'opencode', now: '2026-01-01T00:00:00Z', staleAfterDays: 90, files: [
      file({ id: 'old', provider: 'opencode', scope: 'user', kind: 'skills', path: '/home/u/.config/opencode/skill/old/SKILL.md', modifiedAt: '2020-01-01T00:00:00Z' }),
      file({ id: 'plugin', provider: 'opencode', scope: 'project', kind: 'plugins', path: '/repo/opencode.json', content: '{"plugin": ["sample"]}' }),
      file({ id: 'hook', provider: 'opencode', scope: 'project', kind: 'hooks', path: '/repo/.opencode/plugin/hook.ts' }),
    ] });
    assert.equal(report.findings.length, 3);
    assert.ok(report.findings.every((item) => item.certainty === 'candidate'));
    assert.ok(report.findings.every((item) => !/자동 삭제|삭제하세요/.test(item.resolution)));
    assert.equal(report.application, 'not-verified');
  });

  it('does not classify a discovered-but-unverified file as actually loaded', () => {
    const report = inspectHarness({ provider: 'claude', files: [
      file({ id: 'a', provider: 'claude', scope: 'user', kind: 'context', path: '/u/a.md', content: 'Follow this operating instruction whenever there is a relevant task.' }),
    ] });
    assert.equal(report.application, 'not-verified');
  });
});
