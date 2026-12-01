import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildImprovementProposals, commonParagraph, type ImprovementInput } from './improvement.js';
import type { InspectorFile, InspectorFinding } from './inspector.js';

const file = (patch: Partial<InspectorFile> & Pick<InspectorFile, 'id' | 'provider' | 'scope' | 'path' | 'kind'>): InspectorFile => ({
  exists: true, readable: true, application: 'unknown', ...patch,
});

const finding = (patch: Partial<InspectorFinding> & Pick<InspectorFinding, 'id' | 'provider' | 'code'>): InspectorFinding => ({
  severity: 'info', certainty: 'candidate', title: 't', summary: 's', evidence: ['e'],
  affectedFileIds: [], affectedScopes: [], actualApplication: 'unknown', resolution: 'r', ...patch,
});

const DUP = 'Always preserve the existing user configuration before making any change.';

describe('improvement proposals (fixture)', () => {
  it('derives a merge proposal that removes the shared paragraph from later files only', () => {
    const a = file({ id: 'account:/g.md', provider: 'codex', scope: 'account', kind: 'context', path: '/g.md', content: `${DUP}\n\nGlobal intro for the fixture.` });
    const b = file({ id: 'account:/p.md', provider: 'codex', scope: 'account', kind: 'context', path: '/p.md', content: `Project intro for the fixture.\n\n${DUP}` });
    const f = finding({ id: 'codex:dup:1', provider: 'codex', code: 'duplicate-instruction-text', affectedFileIds: [a.id, b.id], affectedScopes: ['account'] });
    const rows = buildImprovementProposals({ provider: 'codex', findings: [f], files: [a, b] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'merge-duplicate');
    assert.deepEqual(rows[0].targetPaths, ['/p.md']);
    assert.ok((rows[0].afterText ?? '').includes('Project intro'));
    assert.equal((rows[0].afterText ?? '').includes(DUP), false);
    assert.equal((rows[0].beforeText ?? '').includes(DUP), true);
    assert.equal(rows[0].editable, true);
    assert.equal(rows[0].preserveExisting, true);
  });

  it('does not merge the same paragraph across different scopes', () => {
    const global = file({ id: 'user:/g.md', provider: 'claude', scope: 'user', kind: 'context', path: '/g.md', content: `${DUP}\n\nGlobal guidance.` });
    const project = file({ id: 'project:/p.md', provider: 'claude', scope: 'project', kind: 'context', path: '/p.md', content: `Project guidance.\n\n${DUP}` });
    const f = finding({ id: 'claude:dup:2', provider: 'claude', code: 'duplicate-instruction-text', affectedFileIds: [global.id, project.id], affectedScopes: ['user', 'project'] });
    const rows = buildImprovementProposals({ provider: 'claude', findings: [f], files: [global, project] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'review-only');
    assert.deepEqual(rows[0].targetPaths, []);
  });

  it('keeps codex config candidates as verify-only without file targets', () => {
    const cfg = file({ id: 'account:/c.toml', provider: 'codex', scope: 'account', kind: 'settings', path: '/c.toml', accountId: 'acc-1' });
    const role = file({ id: 'account:/agents/explorer.toml', provider: 'codex', scope: 'account', kind: 'roles', path: '/agents/explorer.toml', accountId: 'acc-1' });
    const f = finding({ id: 'codex:role:1', provider: 'codex', code: 'role-definition-overlap-candidate', affectedFileIds: [cfg.id, role.id], affectedScopes: ['account'] });
    const rows = buildImprovementProposals({ provider: 'codex', findings: [f], files: [cfg, role] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'keep-and-verify');
    assert.deepEqual(rows[0].targetPaths, []);
    assert.equal(rows[0].editable, false);
    assert.equal(rows[0].accountId, 'acc-1');
  });

  it('offers an editable fix draft for broken references without auto-fixing', () => {
    const doc = file({ id: 'user:/a.md', provider: 'claude', scope: 'user', kind: 'context', path: '/a.md', content: 'Read @missing.md for details.' });
    const f = finding({ id: 'claude:ref:1', provider: 'claude', code: 'broken-explicit-reference', affectedFileIds: [doc.id], affectedScopes: ['user'] });
    const rows = buildImprovementProposals({ provider: 'claude', findings: [f], files: [doc] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'fix-reference');
    assert.equal(rows[0].afterText, rows[0].beforeText);
  });

  it('marks stale and conflict findings as review-only', () => {
    const old = file({ id: 'user:/o.md', provider: 'opencode', scope: 'user', kind: 'skills', path: '/o.md' });
    const f = finding({ id: 'opencode:stale:1', provider: 'opencode', code: 'old-file-review-candidate', affectedFileIds: [old.id], affectedScopes: ['user'] });
    const rows = buildImprovementProposals({ provider: 'opencode', findings: [f], files: [old] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'review-only');
    assert.equal(rows[0].editable, false);
  });

  it('finds the longest shared paragraph deterministically', () => {
    assert.equal(commonParagraph(['only one']), null);
    assert.equal(commonParagraph(['short\n\nx', 'short\n\ny']), null);
  });
});
