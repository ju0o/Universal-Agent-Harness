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

  it('preserves UNC roots and Linux path case below the WSL share', () => {
    const report = inspectHarness({ provider: 'claude', files: [
      file({ id: 'root', provider: 'claude', scope: 'project', kind: 'context', path: '//wsl$/Ubuntu/home/u/project/CLAUDE.md', pathCaseSensitive: true, content: 'Read @rules/TEAM.md for the team policy.' }),
      file({ id: 'lower', provider: 'claude', scope: 'project', kind: 'rules', path: '//WSL$/ubuntu/home/u/project/rules/team.md', pathCaseSensitive: true }),
      file({ id: 'upper', provider: 'claude', scope: 'project', kind: 'rules', path: '//wsl$/Ubuntu/home/u/project/rules/TEAM.md', pathCaseSensitive: true }),
    ] });
    assert.equal(report.relationships[0].status, 'resolved');
    assert.equal(report.relationships[0].toFileId, 'upper');
  });

  it('matches structured provider references and classifies remote targets without fetching them', () => {
    const report = inspectHarness({ provider: 'opencode', files: [
      file({ id: 'config', provider: 'opencode', scope: 'project', kind: 'settings', path: '/repo/opencode.jsonc', references: [
        { targetPath: '/repo/docs/guide.md', source: 'instructions[0]' },
        { targetPath: 'https://example.test/rules.md', source: 'instructions[1]', external: true },
      ] }),
      file({ id: 'guide', provider: 'opencode', scope: 'project', kind: 'context', path: '/repo/docs/guide.md' }),
    ] });
    assert.deepEqual(report.relationships.map((item) => item.status), ['resolved', 'external']);
  });

  it('reports scanner-confirmed missing paths and resolves a known target outside the item inventory', () => {
    const report = inspectHarness({ provider: 'opencode', files: [
      file({ id: 'config', provider: 'opencode', scope: 'project', kind: 'settings', path: '/repo/opencode.jsonc', references: [
        { targetPath: '/repo/rules/missing.md', source: 'instructions[0]', targetExists: false },
        { targetPath: '/repo/rules/verified.md', source: 'instructions[1]', targetExists: true },
      ] }),
    ] });
    assert.deepEqual(report.relationships.map((item) => item.status), ['missing', 'resolved']);
    assert.ok(report.findings.some((item) => item.code === 'broken-explicit-reference'));
    assert.equal(report.relationships[1].toFileId, undefined);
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

  it('keeps case-sensitive paragraphs distinct and reports only narrow opposite-directive candidates', () => {
    const report = inspectHarness({ provider: 'claude', files: [
      file({ id: 'one', provider: 'claude', scope: 'user', kind: 'context', path: '/repo/one.md', content: 'Always preserve the existing project configuration before making changes.' }),
      file({ id: 'two', provider: 'claude', scope: 'project', kind: 'context', path: '/repo/two.md', content: 'Never preserve the existing project configuration before making changes.' }),
      file({ id: 'three', provider: 'claude', scope: 'project', kind: 'context', path: '/repo/three.md', content: 'always preserve the existing project configuration before making changes.' }),
    ] });
    assert.equal(report.findings.filter((item) => item.code === 'direct-instruction-conflict-candidate').length, 2);
    assert.equal(report.findings.filter((item) => item.code === 'duplicate-instruction-text').length, 0);
    assert.equal(new Set(report.findings.map((item) => item.id)).size, report.findings.length);
  });

  it('returns plugin inventory without implying runtime application', () => {
    const report = inspectHarness({ provider: 'codex', files: [], plugins: [
      { name: 'sample', source: 'config-enabled', scope: 'account', enabled: 'enabled', application: 'unknown' },
    ] });
    assert.deepEqual(report.plugins, [{ name: 'sample', source: 'config-enabled', scope: 'account', enabled: 'enabled', application: 'unknown' }]);
    assert.equal(report.application, 'not-verified');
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

  it('surfaces codex config key notices as candidates without deletion advice', () => {
    const report = inspectHarness({ provider: 'codex', files: [
      file({ id: 'cfg', provider: 'codex', scope: 'account', kind: 'settings', path: 'C:/home/config.toml', notices: [
        { kind: 'deprecated-key', section: 'features', key: 'multi_agent', detail: 'deprecated 보고 대조' },
        { kind: 'ignored-key', section: 'windows', key: 'sandbox_private_desktop', detail: '무시 보고 대조' },
      ] }),
    ] });
    assert.ok(report.findings.some((item) => item.code === 'deprecated-config-key-candidate' && item.certainty === 'candidate'));
    assert.ok(report.findings.some((item) => item.code === 'ignored-config-key-candidate' && item.certainty === 'candidate'));
    assert.ok(report.findings.every((item) => !/삭제하세요/.test(item.resolution)));
  });

  it('links codex role definitions with agent files as overlap candidates', () => {
    const report = inspectHarness({ provider: 'codex', files: [
      file({ id: 'cfg', provider: 'codex', scope: 'account', kind: 'settings', path: 'C:/home/config.toml', accountId: 'test-account', notices: [
        { kind: 'role-definition', section: 'agents.explorer', key: 'explorer', detail: '역할 정의 대조' },
      ] }),
      file({ id: 'role', provider: 'codex', scope: 'account', kind: 'roles', path: 'C:/home/agents/explorer.toml', accountId: 'test-account' }),
    ] });
    const overlap = report.findings.find((item) => item.code === 'role-definition-overlap-candidate');
    assert.ok(overlap && overlap.certainty === 'candidate');
    assert.ok(overlap.evidence.some((line) => line.includes('C:/home/config.toml')));
    assert.ok(overlap.evidence.some((line) => line.includes('explorer.toml')));
  });
});
