import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('../../scripts/', import.meta.url));
const guard = join(scripts, 'install-ownership.py');
const owner = 'UAH-CLI-ENV-20261127\n';
const header = '# UAH-CLI-ENV-20261127 managed environment\n';
const payload = 'export UAH_FIXTURE=synthetic\n';
const posix = { skip: process.platform !== 'linux' || process.getuid?.() === 0
  ? 'Requires an actual non-root Linux filesystem; Windows results are not Linux evidence' : false };

function fixture(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'uah-installer-fixture-'));
  // Every symlink target and cleanup path belongs to this exact newly created fixture.
  t.after(() => rmSync(root, { recursive: true }));
  const env = { PATH: '/usr/bin:/bin', HOME: root, LANG: 'C', LC_ALL: 'C', PYTHONDONTWRITEBYTECODE: '1' };
  const base = join(root, 'private install');
  const run = (action: string, destination = base, input = payload) => spawnSync('/usr/bin/python3',
    [guard, action, destination], { input, encoding: 'utf8', cwd: root, env, timeout: 10_000 });
  return { root, base, run, env };
}

function snapshot(root: string): unknown[] {
  const entries: unknown[] = [];
  function walk(path: string, relative: string) {
    const info = lstatSync(path);
    entries.push([relative, info.mode, info.uid, info.nlink, info.ino, info.mtimeMs,
      info.isSymbolicLink() ? readlinkSync(path) : info.isFile() ? readFileSync(path).toString('hex') : null]);
    if (info.isDirectory()) for (const name of readdirSync(path).sort()) walk(join(path, name), `${relative}/${name}`);
  }
  walk(root, '.');
  return entries;
}

function ownedBase(base: string) {
  mkdirSync(base, { recursive: true, mode: 0o700 });
  writeFileSync(join(base, '.uah-environment-owner'), owner, { mode: 0o600 });
}

test('first prepare creates private ownership; check and repeat are idempotent without installs', posix, t => {
  const { root, base, run } = fixture(t);
  const empty = snapshot(root);
  assert.equal(run('check').status, 0);
  assert.deepEqual(snapshot(root), empty);
  assert.equal(run('prepare').status, 0);
  assert.equal(readFileSync(join(base, '.uah-environment-owner'), 'utf8'), owner);
  for (const directory of ['', 'toolchain', 'downloads', 'bin', 'profiles', 'accounts']) {
    assert.equal(lstatSync(join(base, directory)).mode & 0o777, 0o700);
  }
  assert.equal(run('write-env').status, 0);
  assert.equal(readFileSync(join(base, 'env.sh'), 'utf8'), header + payload);
  assert.equal(lstatSync(join(base, 'env.sh')).mode & 0o777, 0o600);
  const before = snapshot(root);
  for (const action of ['prepare', 'write-env', 'check']) assert.equal(run(action).status, 0);
  assert.deepEqual(snapshot(root), before);
});

for (const nonempty of [false, true]) {
  test(`unmarked ${nonempty ? 'nonempty' : 'empty'} roots are never adopted or chmodded`, posix, t => {
    const { root, base, run } = fixture(t);
    mkdirSync(base, { mode: 0o755 });
    if (nonempty) writeFileSync(join(base, 'preserve.txt'), 'synthetic user work');
    const before = snapshot(root);
    for (const action of ['check', 'prepare', 'write-env']) assert.equal(run(action).status, 1);
    assert.deepEqual(snapshot(root), before);
  });
}

test('wrong marker and unsafe owner-marker permissions reject before missing directories are created', posix, t => {
  const { root, base, run } = fixture(t);
  ownedBase(base);
  const marker = join(base, '.uah-environment-owner');
  for (const contents of ['OTHER-TASK\n', owner]) {
    writeFileSync(marker, contents);
    if (contents === owner) chmodSync(marker, 0o666);
    const before = snapshot(root);
    assert.equal(run('prepare').status, 1);
    assert.deepEqual(snapshot(root), before);
  }
});

test('unknown env.sh is preserved before any layout change', posix, t => {
  const { root, base, run } = fixture(t);
  ownedBase(base);
  writeFileSync(join(base, 'env.sh'), 'export USER_SETTING=preserve\n', { mode: 0o644 });
  const before = snapshot(root);
  for (const action of ['check', 'prepare', 'write-env']) assert.equal(run(action).status, 1);
  assert.deepEqual(snapshot(root), before);
  assert(!existsSync(join(base, 'downloads')));
});

test('only exact legacy generated env.sh can migrate atomically in an already owned root', posix, t => {
  const { root, base, run } = fixture(t);
  ownedBase(base);
  const env = join(base, 'env.sh');
  writeFileSync(env, payload, { mode: 0o644 });
  const oldInode = lstatSync(env).ino;
  assert.equal(run('prepare').status, 0);
  assert.equal(readFileSync(env, 'utf8'), payload);
  assert.equal(run('write-env').status, 0);
  assert.notEqual(lstatSync(env).ino, oldInode);
  assert.equal(readFileSync(env, 'utf8'), header + payload);
  assert.equal(lstatSync(env).mode & 0o777, 0o600);
  const before = snapshot(root);
  assert.equal(run('write-env').status, 0);
  assert.deepEqual(snapshot(root), before);
  assert(!readdirSync(base).some(name => name.startsWith('.env-owned-')));
});

test('root and ancestor symlinks, including dangling links, cannot escape first-write checks', posix, t => {
  const { root, base, run } = fixture(t);
  const outside = join(root, 'other-project');
  mkdirSync(outside);
  writeFileSync(join(outside, 'sentinel'), 'untouched');
  symlinkSync(outside, base);
  symlinkSync(join(root, 'absent-target'), join(root, 'dangling'));
  const before = snapshot(root);
  for (const destination of [base, join(base, 'new-root'), join(root, 'dangling', 'new-root')]) {
    assert.equal(run('prepare', destination).status, 1);
  }
  assert.deepEqual(snapshot(root), before);
});

test('relative, traversal and home-root destinations reject without modifications', posix, t => {
  const { root, run } = fixture(t);
  const before = snapshot(root);
  for (const destination of ['relative', root, `${root}/../escape`, `${root}/./new-root`, `/${root}`]) {
    assert.equal(run('prepare', destination).status, 1);
  }
  assert.deepEqual(snapshot(root), before);
});

test('unsafe writable ancestors reject a missing root before creation', posix, t => {
  const { root, run } = fixture(t);
  const parent = join(root, 'unsafe-parent'); mkdirSync(parent);
  chmodSync(parent, 0o777);
  const before = snapshot(root);
  assert.equal(run('prepare', join(parent, 'new-install')).status, 1);
  assert.deepEqual(snapshot(root), before);
});

for (const name of ['.uah-environment-owner', 'env.sh']) {
  for (const kind of ['symbolic', 'hard']) {
    test(`${name} ${kind} link is rejected with its target intact`, posix, t => {
      const { root, base, run } = fixture(t);
      ownedBase(base);
      const target = join(root, 'preserved-file');
      writeFileSync(target, name === 'env.sh' ? payload : owner, { mode: 0o600 });
      const path = join(base, name);
      if (existsSync(path)) rmSync(path);
      if (kind === 'symbolic') symlinkSync(target, path); else linkSync(target, path);
      const before = snapshot(root);
      for (const action of ['prepare', 'write-env']) assert.equal(run(action).status, 1);
      assert.deepEqual(snapshot(root), before);
    });
  }
}

test('every installer writable directory rejects linked destinations before first write', posix, t => {
  const { root, run } = fixture(t);
  const target = join(root, 'outside-data'); mkdirSync(target);
  writeFileSync(join(target, 'sentinel'), 'untouched');
  for (const name of ['toolchain', 'downloads', 'bin', 'profiles', 'accounts']) {
    const base = join(root, `case-${name}`); ownedBase(base);
    symlinkSync(target, join(base, name));
    const before = snapshot(root);
    assert.equal(run('prepare', base).status, 1, name);
    assert.deepEqual(snapshot(root), before);
  }
});

test('existing native executable aliases inside owned toolchain remain compatible', posix, t => {
  const { root, base, run } = fixture(t);
  assert.equal(run('prepare').status, 0);
  const native = join(base, 'toolchain', 'native'); mkdirSync(native);
  const binary = join(native, 'binary'); writeFileSync(binary, 'synthetic native binary', { mode: 0o700 });
  symlinkSync('binary', join(native, 'cli'));
  const before = snapshot(root);
  assert.equal(run('prepare').status, 0);
  assert.deepEqual(snapshot(root), before);
});

test('nested external, dangling and directory aliases cannot redirect reused installer paths', posix, t => {
  const { root, base, run } = fixture(t);
  assert.equal(run('prepare').status, 0);
  const outside = join(root, 'outside'); mkdirSync(outside);
  writeFileSync(join(outside, 'file'), 'untouched');
  const alias = join(base, 'downloads', 'artifact');
  for (const destination of [join(outside, 'file'), join(root, 'missing'), outside]) {
    symlinkSync(destination, alias);
    const before = snapshot(root);
    assert.equal(run('prepare').status, 1);
    assert.deepEqual(snapshot(root), before);
    rmSync(alias);
  }
});

test('group/world-writable roots and reused files reject without repairing permissions', posix, t => {
  const { root, base, run } = fixture(t);
  assert.equal(run('prepare').status, 0);
  const artifact = join(base, 'downloads', 'artifact'); writeFileSync(artifact, 'synthetic');
  for (const target of [base, artifact]) {
    const original = lstatSync(target).mode & 0o777;
    chmodSync(target, 0o777);
    const before = snapshot(root);
    assert.equal(run('prepare').status, 1);
    assert.deepEqual(snapshot(root), before);
    chmodSync(target, original);
  }
});

for (const script of ['install-user-tools.sh', 'install-remote-tools.sh']) {
  test(`${script} --check runs real Bash ownership preflight without installations or writes`, posix, t => {
    const { root, env } = fixture(t);
    const base = join(root, '.local', 'share', 'uah');
    const check = () => spawnSync('/bin/bash', [join(scripts, script), '--check'], {
      encoding: 'utf8', env: { ...env, UAH_HOME: base }, cwd: root, timeout: 10_000,
    });
    const empty = snapshot(root);
    assert.equal(check().status, 0);
    assert.deepEqual(snapshot(root), empty);
    mkdirSync(base, { recursive: true, mode: 0o755 });
    writeFileSync(join(base, 'sentinel'), 'user work');
    const before = snapshot(root);
    assert.equal(check().status, 1);
    assert.deepEqual(snapshot(root), before);
    writeFileSync(join(base, '.uah-environment-owner'), owner, { mode: 0o600 });
    writeFileSync(join(base, 'env.sh'), 'export FOREIGN_ENV=preserve\n');
    const unknownEnv = snapshot(root);
    assert.equal(check().status, 1);
    assert.deepEqual(snapshot(root), unknownEnv);
  });
  test(`${script} accepts its exact legacy environment and unchanged repeat preflight`, posix, t => {
    const { root, run, env } = fixture(t);
    const base = join(root, '.local', 'share', 'uah');
    const prefix = `${base}/toolchain/npm`, claude = `${base}/toolchain/claude-home/.local/bin`;
    const searchPath = script === 'install-user-tools.sh'
      ? `${base}/bin:${base}/toolchain/node-v22.23.5-linux-${process.arch}/bin:${prefix}/bin:${claude}`
      : `${base}/bin:${prefix}/bin:${claude}:${root}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`;
    const generated = spawnSync('/bin/bash', ['-c',
      'printf \'export UAH_HOME=%q\\nexport PATH=%q:"$PATH"\\nexport DISABLE_AUTOUPDATER=1\\nexport OPENCODE_DISABLE_AUTOUPDATE=1\\n\' "$1" "$2"',
      'fixture', base, searchPath], { encoding: 'utf8', env, cwd: root, timeout: 10_000 });
    assert.equal(generated.status, 0);
    ownedBase(base);
    writeFileSync(join(base, 'env.sh'), generated.stdout, { mode: 0o644 });
    const check = () => spawnSync('/bin/bash', [join(scripts, script), '--check'], {
      encoding: 'utf8', env: { ...env, UAH_HOME: base }, cwd: root, timeout: 10_000,
    });
    const before = snapshot(root);
    assert.equal(check().status, 0);
    assert.equal(check().status, 0);
    assert.deepEqual(snapshot(root), before);
    assert.equal(run('write-env', base, generated.stdout).status, 0);
    assert.equal(readFileSync(join(base, 'env.sh'), 'utf8'), header + generated.stdout);
    const after = snapshot(root);
    assert.equal(check().status, 0);
    assert.deepEqual(snapshot(root), after);
  });
}

test('retired source overlay fails explicitly and preserves dirty source and manifests', posix, t => {
  const { root, env } = fixture(t);
  for (const directory of ['scripts', 'runtime', 'evals', '.qa/cli-environment']) mkdirSync(join(root, directory), { recursive: true });
  const script = join(root, 'scripts', 'stage-wsl-source.py');
  copyFileSync(join(scripts, 'stage-wsl-source.py'), script);
  for (const path of ['runtime/dirty.ts', 'package.json', 'package-lock.json', 'tsconfig.json', '.qa/cli-environment/snapshot-manifest.json']) {
    writeFileSync(join(root, path), `synthetic preserved dirty content ${path}\n`);
  }
  const before = snapshot(root);
  const result = spawnSync('/usr/bin/python3', ['-B', script], { encoding: 'utf8', env, cwd: root, timeout: 10_000 });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Source overlay disabled/);
  assert.match(result.stderr, /fresh immutable release/);
  assert.deepEqual(snapshot(root), before);
});
