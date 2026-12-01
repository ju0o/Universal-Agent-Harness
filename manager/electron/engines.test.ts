import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  coerceEngine, parseEngineSettings, DEFAULT_ENGINE_SETTINGS, engineCacheScope,
  validateLocalSampleOutput, formatBytes, splitMarkdownPreserving,
  protectInline, restoreInline, assembleSegments, targetTokenizerFiles,
  LOCAL_MODEL_MANIFEST,
} from './engines.js';
import { translationCacheKey } from './translation.js';

describe('translation engine settings', () => {
  it('coerces unknown engines to my-ai and keeps known ones', () => {
    assert.equal(coerceEngine('local'), 'local');
    assert.equal(coerceEngine('disabled'), 'disabled');
    assert.equal(coerceEngine('my-ai'), 'my-ai');
    assert.equal(coerceEngine('bogus'), 'my-ai');
    assert.equal(coerceEngine(undefined), 'my-ai');
  });

  it('parses corrupt settings into safe defaults', () => {
    assert.deepEqual(parseEngineSettings(null), DEFAULT_ENGINE_SETTINGS);
    assert.deepEqual(parseEngineSettings('nope'), DEFAULT_ENGINE_SETTINGS);
    assert.deepEqual(parseEngineSettings({ engine: 'local', localModelVersion: 'v1' }), { engine: 'local', localModelVersion: 'v1' });
    assert.deepEqual(parseEngineSettings({ engine: 'local', localModelVersion: 5 }), { engine: 'local', localModelVersion: null });
  });

  it('scopes the cache by engine and installed model version', () => {
    assert.equal(engineCacheScope('local', 'v1'), 'local:v1');
    assert.equal(engineCacheScope('local', null), 'local:none');
    assert.equal(engineCacheScope('my-ai', null), 'my-ai');
    assert.equal(engineCacheScope('disabled', null), 'disabled');
    const base = { provider: 'claude' as const, accountId: '', docId: 'a', lang: 'ko' as const, mode: 'translate' as const };
    const localV1 = translationCacheKey({ ...base, engineScope: 'local:v1' });
    const localV2 = translationCacheKey({ ...base, engineScope: 'local:v2' });
    const myAi = translationCacheKey({ ...base, engineScope: 'my-ai' });
    const legacy = translationCacheKey(base);
    assert.notEqual(localV1, localV2);
    assert.notEqual(localV1, myAi);
    assert.notEqual(localV1, legacy);
  });
});

describe('local model self-test validation', () => {
  it('accepts Korean output containing the expected key term', () => {
    assert.equal(validateLocalSampleOutput('2, 4, 6 등은 짝수입니다.').ok, true);
  });
  it('rejects empty, non-Korean, and missing-term output', () => {
    assert.equal(validateLocalSampleOutput('').ok, false);
    assert.equal(validateLocalSampleOutput('2, 4, 6 are even numbers.').ok, false);
    assert.equal(validateLocalSampleOutput('그냥 문장입니다.').ok, false);
  });
});

describe('formatBytes', () => {
  it('formats byte counts for the install size notice', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(279147000), '266 MB');
    assert.equal(formatBytes(1024 * 1024 * 1024), '1.0 GB');
  });
});

describe('markdown structure preservation', () => {
  it('keeps frontmatter and fenced code verbatim, prose translatable', () => {
    const md = '---\ntitle: Guide\n---\n\nIntro line.\n\n```sh\necho hi\n```\n\nClosing prose.';
    const segs = splitMarkdownPreserving(md);
    const verbatim = segs.filter((s) => s.kind === 'verbatim').map((s) => s.text);
    assert.ok(verbatim.some((t) => t.includes('title: Guide')));
    assert.ok(verbatim.some((t) => t.includes('echo hi') && t.includes('```')));
    const prose = segs.filter((s) => s.kind === 'prose').map((s) => s.text).join('\n');
    assert.ok(prose.includes('Intro line.'));
    assert.ok(prose.includes('Closing prose.'));
    assert.equal(segs.map((s) => s.text).join('\n'), md);
  });

  it('protects inline code, links, and URLs across translation', () => {
    const { protected: p, values } = protectInline('Run `npm test` see https://example.com/docs and [link](https://x.y/z).');
    assert.equal(p.includes('npm test'), false);
    assert.equal(p.includes('https://example.com'), false);
    const restored = restoreInline(p, values);
    assert.ok(restored.includes('`npm test`'));
    assert.ok(restored.includes('https://example.com/docs'));
    assert.ok(restored.includes('[link](https://x.y/z)'));
  });

  it('reassembles segments with translated prose and verbatim code', () => {
    const segs = splitMarkdownPreserving('Hello.\n\n```\nx\n```');
    const out = assembleSegments(segs, ['안녕.']);
    assert.ok(out.includes('안녕.'));
    assert.ok(out.includes('```\nx\n```'));
  });
});

describe('local model manifest integrity', () => {
  it('pins sha256 and byte size for every file', () => {
    assert.ok(LOCAL_MODEL_MANIFEST.files.length > 0);
    const paths = new Set<string>();
    for (const f of LOCAL_MODEL_MANIFEST.files) {
      assert.match(f.sha256, /^[a-f0-9]{64}$/, f.path);
      assert.ok(f.bytes > 0, f.path);
      assert.match(f.url, /^https:\/\//, f.path);
      assert.equal(f.path.includes('\\'), false);
      assert.equal(paths.has(f.path), false, `duplicate ${f.path}`);
      paths.add(f.path);
    }
    assert.ok(LOCAL_MODEL_MANIFEST.files.some((f) => f.path === 'onnx/encoder_model_quantized.onnx'));
    assert.ok(LOCAL_MODEL_MANIFEST.files.some((f) => f.path === 'tgt/tokenizer.json'));
    const total = LOCAL_MODEL_MANIFEST.files.reduce((sum, f) => sum + f.bytes, 0);
    assert.ok(Math.abs(total - LOCAL_MODEL_MANIFEST.approximateBytes) < 10_000_000);
  });

  it('lists target tokenizer helper files that exist in the manifest', () => {
    const helpers = targetTokenizerFiles(LOCAL_MODEL_MANIFEST);
    assert.ok(helpers.length >= 1);
    for (const h of helpers) assert.ok(LOCAL_MODEL_MANIFEST.files.some((f) => f.path === h.source));
  });

  it('uses a Korean-content self-test sample', () => {
    assert.ok(LOCAL_MODEL_MANIFEST.sample.expectIncludes.length > 0);
  });
});
