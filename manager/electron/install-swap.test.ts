import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { commitInstall } from './install-swap.js';

function dirs() {
  const base = mkdtempSync(join(tmpdir(), 'uah-swap-'));
  return { base, root: join(base, 'model'), tmp: join(base, 'model.tmp') };
}

describe('install swap keeps the previous good model safe', () => {
  let ctx: ReturnType<typeof dirs>;
  beforeEach(() => { ctx = dirs(); });

  it('activates a new tree and removes the backup on success', () => {
    mkdirSync(ctx.root); writeFileSync(join(ctx.root, 'v'), 'old');
    mkdirSync(ctx.tmp); writeFileSync(join(ctx.tmp, 'v'), 'new');
    const res = commitInstall(ctx.tmp, ctx.root);
    assert.equal(res.replaced, true);
    assert.equal(readFileSync(join(ctx.root, 'v'), 'utf8'), 'new');
    assert.equal(existsSync(ctx.tmp), false);
    assert.equal(existsSync(`${ctx.root}.bak`), false);
  });

  it('works when there is no previous install', () => {
    mkdirSync(ctx.tmp); writeFileSync(join(ctx.tmp, 'v'), 'new');
    const res = commitInstall(ctx.tmp, ctx.root);
    assert.equal(res.replaced, false);
    assert.equal(readFileSync(join(ctx.root, 'v'), 'utf8'), 'new');
  });

  it('restores the previous install when activation fails', () => {
    mkdirSync(ctx.root); writeFileSync(join(ctx.root, 'v'), 'old');
    // tmp does not exist -> rename(tmp, root) throws after moving root aside.
    assert.throws(() => commitInstall(ctx.tmp, ctx.root));
    assert.equal(readFileSync(join(ctx.root, 'v'), 'utf8'), 'old', 'old install must survive');
    assert.equal(existsSync(`${ctx.root}.bak`), false);
  });

  it('leaves the existing install untouched when tmp is missing', () => {
    mkdirSync(ctx.root); writeFileSync(join(ctx.root, 'm'), 'keep');
    assert.throws(() => commitInstall(join(ctx.base, 'nope'), ctx.root));
    assert.equal(readFileSync(join(ctx.root, 'm'), 'utf8'), 'keep');
  });
});
