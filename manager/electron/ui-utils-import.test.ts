// Tests for display helpers: redaction never leaks, diff stays ordered.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { redactSecrets, lineDiff } from '../src/ui-utils.js';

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
