// Tests for display helpers: redaction never leaks, diff stays ordered.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { redactSecrets, lineDiff, maskSecretsInText, settingHelp, parseSkillMd } from '../src/ui-utils.js';

describe('redactSecrets', () => {
  it('masks secret keys recursively, keeps the rest', () => {
    const out = redactSecrets({ model: 'x', apiKey: 'sk-1', nested: { authToken: 't', ok: 1 }, list: [{ password: 'p' }] }) as Record<string, unknown>;
    assert.equal(out.model, 'x');
    assert.equal(out.apiKey, '***');
    assert.deepEqual(out.nested, { authToken: '***', ok: 1 });
    assert.deepEqual(out.list, [{ password: '***' }]);
  });
  it('does not mask lookalikes', () => {
    const out = redactSecrets({ author: 'kim', authenticate: true }) as Record<string, unknown>;
    assert.equal(out.author, 'kim');
    assert.equal(out.authenticate, true);
  });
});

describe('lineDiff', () => {
  it('shows prefix, changes in order, suffix', () => {
    const d = lineDiff('a\nb\nc', 'a\nB\nc');
    assert.deepEqual(d.map((x) => x.type), ['same', 'del', 'add', 'same']);
    assert.equal(d[1].text, 'b');
    assert.equal(d[2].text, 'B');
  });
  it('reports no-change and caps huge files', () => {
    assert.deepEqual(lineDiff('x', 'x').map((x) => x.type), ['same']);
    const big = Array(3000).fill('l').join('\n');
    assert.ok(lineDiff(big, big + '\n').length === 1);
  });
});

describe('maskSecretsInText and settingHelp', () => {
  it('masks token-like fragments in free text', () => {
    assert.ok(maskSecretsInText('run with --token abc123XYZ').includes('***'));
    assert.ok(!maskSecretsInText('run with --token abc123XYZ').includes('abc123XYZ'));
    assert.equal(maskSecretsInText('plain command ls -la'), 'plain command ls -la');
  });
  it('explains known settings, defers unknown ones', () => {
    assert.ok(settingHelp('model').includes('AI 모델'));
    assert.ok(settingHelp('nope-xyz').includes('고급 설정'));
  });
  it('moved parser still works from shared module', () => {
    assert.equal(parseSkillMd('---\nname: n\ndescription: d\n---\nx').name, 'n');
  });
});
