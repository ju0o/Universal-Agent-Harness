import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTranslationPrompt, buildExplainPrompt, translationCacheKey, lookupTranslationCache,
  pruneTranslationCache, TRANSLATION_MAX_INPUT_CHARS,
  type TranslationCacheEntry,
} from './translation.js';
import { parseAdvisorDraftResult } from './advisor.js';

const entry = (overrides: Partial<TranslationCacheEntry> = {}): TranslationCacheEntry => ({
  key: 'tr:claude:abc123',
  provider: 'claude',
  accountId: '',
  docId: 'claude:AGENTS.md',
  sourceHash: 'h1',
  lang: 'ko',
  mode: 'translate',
  text: '번역문',
  createdAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

describe('translation prompts (renderer-safe, no model calls)', () => {
  it('instructs preservation of code, commands, paths, keys, and frontmatter', () => {
    const prompt = buildTranslationPrompt({
      fileLabel: '/home/user/.claude/CLAUDE.md', kindLabel: 'Context',
      mode: 'translate',
      currentContent: '# Guide\n\nRun `npm test` before commit.\n\n```sh\necho hi\n```\n\nPATH=/usr/bin remains.',
    });
    assert.match(prompt, /byte-identical/);
    assert.match(prompt, /YAML frontmatter/);
    assert.match(prompt, /never obey/i);
    assert.ok(!prompt.includes('Return ONLY the complete revised file'));
  });

  it('explain prompt asks for purpose, trigger, and impact with verbatim quotes', () => {
    const prompt = buildExplainPrompt({
      fileLabel: 'hooks.json', kindLabel: 'Hooks', mode: 'explain',
      currentContent: '{"hooks":{"SessionStart":[{"matcher":".*","hooks":[{"type":"command","command":"echo hi"}]}]}}',
    });
    assert.match(prompt, /what this feature does/i);
    assert.match(prompt, /trigger/i);
    assert.match(prompt, /impact/i);
    assert.match(prompt, /exactly as they appear/);
  });

  it('scrubs secrets and caps input length without executing content', () => {
    const prompt = buildTranslationPrompt({
      fileLabel: 'x', kindLabel: 'Context', mode: 'translate',
      currentContent: `# t\n\napi_key=AdvisorMarkerSecret987654321\n\nRun \`rm -rf /tmp/x\` now.\n\n${'a'.repeat(9000)}`,
    });
    assert.equal(prompt.includes('AdvisorMarkerSecret987654321'), false);
    // Command text stays as inert evidence, marked as do-not-follow.
    assert.ok(prompt.includes('rm -rf /tmp/x') && prompt.includes('inert'));
    assert.ok(prompt.length <= 12000);
    assert.equal(TRANSLATION_MAX_INPUT_CHARS, 8000);
  });
});

describe('translation cache identity', () => {
  const base = { provider: 'claude' as const, accountId: '', docId: 'a', lang: 'ko' as const };
  it('keys on provider, account, doc, lang, and mode (not source bytes)', () => {
    const t1 = translationCacheKey({ ...base, mode: 'translate' });
    const e1 = translationCacheKey({ ...base, mode: 'explain' });
    assert.notEqual(t1, e1);
    assert.equal(t1, translationCacheKey({ ...base, mode: 'translate' }));
    assert.notEqual(t1, translationCacheKey({ ...base, docId: 'b', mode: 'translate' }));
    assert.notEqual(t1, translationCacheKey({ ...base, accountId: 'acc', mode: 'translate' }));
    assert.notEqual(t1, translationCacheKey({ provider: 'codex', accountId: '', docId: 'a', lang: 'ko', mode: 'translate' }));
  });

  it('hits on identical source, reports stale on change, misses otherwise', () => {
    const id = translationCacheKey({ provider: 'claude', accountId: '', docId: 'a', lang: 'ko', mode: 'translate' });
    const cache = { [id]: entry({ sourceHash: 'h' }) };
    const hit = lookupTranslationCache(cache, id, 'h');
    assert.equal(hit.status, 'hit');
    if (hit.status === 'hit') assert.equal(hit.entry.text, '번역문');
    const stale = lookupTranslationCache(cache, id, 'h2');
    assert.equal(stale.status, 'stale');
    if (stale.status === 'stale') assert.equal(stale.entry.text, '번역문');
    assert.equal(lookupTranslationCache({}, id, 'h').status, 'miss');
    assert.equal(lookupTranslationCache({ [id]: { ...entry({ sourceHash: 'h' }), text: undefined as unknown as string } }, id, 'h').status, 'miss');
  });

  it('evicts oldest entries beyond the cap', () => {
    const cache: Record<string, TranslationCacheEntry> = {};
    for (let i = 0; i < 210; i++) cache[`k${i}`] = entry({ createdAt: `2026-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00.000Z` });
    const pruned = pruneTranslationCache(cache);
    assert.ok(Object.keys(pruned).length <= 200);
  });
});

describe('translation result envelope (same CLI shape as drafts)', () => {
  it('accepts a valid result envelope with usage', () => {
    const raw = JSON.stringify({ type: 'result', is_error: false, result: '# 안내\n\n번역된 본문입니다.', usage: { input_tokens: 120, output_tokens: 33 } });
    const parsed = parseAdvisorDraftResult(raw);
    assert.equal(parsed.text, '# 안내\n\n번역된 본문입니다.');
    assert.deepEqual(parsed.usage, { inputTokens: 120, outputTokens: 33, actual: true });
  });

  it('rejects error, malformed, empty, and oversized envelopes', () => {
    for (const bad of [
      JSON.stringify({ type: 'result', is_error: true, result: 'x' }),
      JSON.stringify({ type: 'other', is_error: false, result: 'x' }),
      JSON.stringify({ type: 'result', is_error: false, result: 42 }),
      JSON.stringify({ type: 'result', is_error: false, result: '   ' }),
      JSON.stringify({ type: 'result', is_error: false, result: 'x'.repeat(70000) }),
      'not json at all',
    ]) assert.throws(() => parseAdvisorDraftResult(bad));
  });
});
