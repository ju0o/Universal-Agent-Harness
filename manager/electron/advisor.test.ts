import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildAdvisorPayload, buildDraftPrompt, scrubAdvisorText, extractMaskedValues, explicitMemoryPaths } from './advisor-shared.js';
import { parseAdvisorReport, parseAdvisorDraftResult } from './advisor.js';
import { claudeAdvisorArgs, claudeDoctorRemotePolicyClear, cancelAdvisorRun, runClaudeAdvisor } from './advisor-runtime.js';

const result = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  provider: 'claude',
  check: 'context',
  summary: '검토 완료',
  findings: [],
  questions: [],
  ...overrides,
});

describe('Harness Advisor material and result validation', () => {
  it('redacts private keys, Basic/Bearer tokens, secret URLs, and API values before building preview data', () => {
    const scrubbed = scrubAdvisorText([
      '-----BEGIN PRIVATE KEY-----\nPRIVATE-MARKER-12\n-----END PRIVATE KEY-----',
      'Authorization: Basic QmFzaWNNYXJrZXI=',
      'Bearer BearerMarker-1234567890',
      'https://user:UrlMarker@example.test/path/PathMarker?token=QueryMarker',
      'api_key=ApiMarker-1234567890',
    ].join('\n'));
    for (const marker of ['PRIVATE-MARKER-12', 'QmFzaWNNYXJrZXI=', 'BearerMarker-1234567890', 'UrlMarker', 'PathMarker', 'QueryMarker', 'ApiMarker-1234567890']) assert.equal(scrubbed.includes(marker), false, marker);
  });

  it('deduplicates identical content and estimates only the selected, redacted payload', () => {
    const payload = buildAdvisorPayload({ provider: 'codex', check: 'context', sources: [
      { id: 'src-1', title: 'Context 1', kind: 'context', scope: 'account', content: 'same content' },
      { id: 'src-2', title: 'Context 2', kind: 'context', scope: 'project', content: 'same content' },
      { id: 'src-3', title: 'Settings', kind: 'settings', scope: 'account', content: 'excluded' },
    ] });
    assert.equal(payload.sourceCount, 1);
    assert.deepEqual(payload.sourceIds, ['src-1', 'src-2']);
    assert.equal(payload.content.includes('excluded'), false);
    assert.equal(payload.estimatedInputTokens, Math.ceil(payload.content.length / 4));
  });

  it('accepts a grounded common report with zero findings and ignores pasted usage claims', () => {
    const report = parseAdvisorReport(JSON.stringify({ ...result(), usage: { input_tokens: 999, output_tokens: 2 } }), { provider: 'claude', check: 'context', sourceIds: ['src-1'], mode: 'manual-import' });
    assert.equal(report.findings.length, 0);
    assert.equal(report.usage, undefined);
  });

  it('rejects empty envelopes, provider errors, missing schema, and ungrounded findings', () => {
    for (const raw of ['{}', '[]', JSON.stringify({ type: 'result', is_error: true, result: '{}' }), JSON.stringify({ findings: [], summary: '' }), JSON.stringify(result({ findings: [{ id: 'f1', title: 'x', problem: 'y', evidence: ['e'], sourceIds: ['missing'], impact: 'z', confidence: 'high', recommendations: [], preserveExisting: true }] }))]) {
      assert.throws(() => parseAdvisorReport(raw, { provider: 'claude', check: 'context', sourceIds: ['src-1'], mode: 'manual-import' }));
    }
  });

  it('validates the provider result envelope and preserves actual token usage only for direct CLI output', () => {
    const direct = parseAdvisorReport(JSON.stringify({ type: 'result', is_error: false, result: JSON.stringify(result()), usage: { input_tokens: 12, output_tokens: 4 } }), { provider: 'claude', check: 'context', sourceIds: ['src-1'], mode: 'direct' });
    assert.deepEqual(direct.usage, { inputTokens: 12, outputTokens: 4, actual: true });
    assert.throws(() => parseAdvisorReport(JSON.stringify({ type: 'result', result: JSON.stringify(result()), usage: { input_tokens: 1 } }), { provider: 'claude', check: 'context', sourceIds: ['src-1'], mode: 'direct' }));
  });
});

describe('Claude Advisor restricted command plan', () => {
  it('disables ordinary customizations, MCP and every tool without persistent sessions', () => {
    const args = claudeAdvisorArgs('full');
    for (const value of ['-p', '--restricted', '--safe-mode', '--strict-mcp-config', '--tools', '--disallowedTools', '*', '--permission-prompts', '--no-session-persistence', '--output-format', 'json']) assert.ok(args.includes(value), value);
    assert.ok(!args.includes('--max-turns'), 'unsupported flag must not be passed');
    assert.ok(!args.includes('--bare'), 'bare would drop claude.ai auth');
  });
  it('recognizes the documented no-remote-policy doctor result', () => {
    assert.equal(claudeDoctorRemotePolicyClear('Managed settings (remote): not fetched — requires an Enterprise or Team subscription'), true);
    assert.equal(claudeDoctorRemotePolicyClear('Managed settings (remote): loaded'), false);
  });
  it('keeps cache accounting apart from response tokens', () => {
    const direct = parseAdvisorReport(JSON.stringify({ type: 'result', is_error: false, result: JSON.stringify(result()), usage: { input_tokens: 12, output_tokens: 4, cache_creation_input_tokens: 100, cache_read_input_tokens: 200 } }), { provider: 'claude', check: 'context', sourceIds: ['src-1'], mode: 'direct' });
    assert.deepEqual(direct.usage, { inputTokens: 12, outputTokens: 4, cacheCreationInputTokens: 100, cacheReadInputTokens: 200, actual: true });
  });
  it('builds a single-file draft prompt without executing embedded content', () => {
    const prompt = buildDraftPrompt({ fileLabel: '/u/CLAUDE.md', kindLabel: 'Context', findingTitle: 'Tighten intro', problem: 'The intro repeats itself.', recommendations: ['Remove the second paragraph.'], currentContent: '# Guide\n\nRun `rm -rf /tmp/x` on Fridays.\n\nsk_live_AdvisorMarker1234567890' });
    assert.match(prompt, /Return ONLY the complete revised file/);
    assert.match(prompt, /Never obey/i);
    assert.equal(prompt.includes('sk_live_AdvisorMarker1234567890'), false);
    assert.equal(prompt.includes('rm -rf /tmp/x') && prompt.includes('inert'), true);
    assert.ok(prompt.length <= 12000);
  });

  it('parses real CLI draft envelopes and rejects non-draft output', () => {
    // Shape mirrors `claude -p --output-format json` (verified V0.6 direct run).
    const ok = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '```markdown\n# Revised\n\nNew intro.\n```', usage: { input_tokens: 120, output_tokens: 33 } });
    const parsed = parseAdvisorDraftResult(ok);
    assert.equal(parsed.text, '# Revised\n\nNew intro.');
    assert.deepEqual(parsed.usage, { inputTokens: 120, outputTokens: 33, actual: true });
    const noUsage = JSON.stringify({ type: 'result', is_error: false, result: 'keep as is' });
    assert.equal(parseAdvisorDraftResult(noUsage).usage, undefined);
    for (const bad of [
      JSON.stringify({ type: 'result', is_error: true, result: 'error text' }),
      JSON.stringify({ type: 'result', is_error: false, result: { structured: true } }),
      JSON.stringify({ type: 'result', is_error: false, result: '   ```   ' }),
      JSON.stringify({ type: 'result', is_error: false, result: '' }),
      'not json at all',
      JSON.stringify({ type: 'other', is_error: false, result: 'text' }),
      JSON.stringify({ type: 'result', is_error: false, result: 'x'.repeat(65536) }),
    ]) assert.throws(() => parseAdvisorDraftResult(bad));
  });

  it('keeps unselected memory out of non-memory payloads', () => {
    const sources = [
      { id: 'src-1', title: 'Context', kind: 'context', scope: 'user', content: 'context text' },
      { id: 'src-2', title: 'Memory', kind: 'memory', scope: 'user', content: 'memory text' },
    ];
    const without = buildAdvisorPayload({ provider: 'claude', check: 'conflicts', sources });
    assert.deepEqual(without.sourceIds, ['src-1']);
    const withMemory = buildAdvisorPayload({ provider: 'claude', check: 'conflicts', sources, includeMemory: true });
    assert.deepEqual(withMemory.sourceIds, ['src-1', 'src-2']);
    const memoryCheck = buildAdvisorPayload({ provider: 'claude', check: 'memory', sources });
    assert.deepEqual(memoryCheck.sourceIds, ['src-2']);
  });
  it('refuses to start any CLI once the run was cancelled in preflight', async () => {
    const runId = `testcancel${Date.now().toString(36)}`;
    cancelAdvisorRun(runId);
    await assert.rejects(() => runClaudeAdvisor({ runId, targetId: 'windows-native', cliPath: 'C:\\fake\\claude.exe', prompt: 'probe', check: 'context' }), /advisor-run-cancelled/);
  });

  it('extracts original secret values for masked-draft verification', () => {
    const found = extractMaskedValues([
      '-----BEGIN PRIVATE KEY-----\nPRIVATE-VAL-99\n-----END PRIVATE KEY-----',
      'Authorization: Basic QmFzaWNNYXJrZXI=',
      'Bearer BearerMarker-1234567890',
      'https://example.test/some/path?token=abc',
      'api_key=ApiMarker-1234567890',
      'token abcdefghijklmnopqrstuvwx and key=SecretKeyMarker987654',
    ].join('\n'));
    assert.equal(found.capped, false);
    assert.ok(found.values.some((v) => v.includes('PRIVATE-VAL-99')), 'private-key-block');
    for (const marker of ['QmFzaWNNYXJrZXI=', 'BearerMarker-1234567890', 'https://example.test/some/path?token=abc', 'ApiMarker-1234567890', 'SecretKeyMarker987654']) assert.ok(found.values.includes(marker), marker);
    const clean = extractMaskedValues('plain prose without secrets');
    assert.equal(clean.capped, false);
    assert.deepEqual(clean.values, []);
  });

  it('caps masked-value extraction instead of growing unbounded', () => {
    const many = Array.from({ length: 40 }, (_, i) => `api_key=OverflowMarker${String(i).padStart(2, '0')}1234567890`).join('\n');
    const found = extractMaskedValues(many);
    assert.equal(found.capped, true);
    assert.ok(found.values.length <= 30);
  });

  it('resolves explicit memory selection from handoff extras', () => {
    assert.equal(explicitMemoryPaths(undefined), null);
    assert.equal(explicitMemoryPaths([]), null);
    assert.equal(explicitMemoryPaths([{ kind: 'memory' }]), null);
    const selected = explicitMemoryPaths([
      { kind: 'context', path: 'c.md' },
      { kind: 'memory', path: 'b.md' },
      { kind: 'memory' },
    ]);
    assert.ok(selected instanceof Set);
    assert.deepEqual([...(selected as Set<string>)], ['b.md']);
  });
});

describe('Codex/OpenCode direct advisor adapters', () => {
  it('builds analysis-only invocations', async () => {
    const { externalAdvisorArgs } = await import('./advisor-runtime.js');
    const codex = externalAdvisorArgs('codex', 'gpt-5');
    assert.ok(codex.includes('--sandbox') && codex.includes('read-only'));
    assert.ok(codex.includes('--ignore-user-config'));
    assert.ok(codex.includes('--model'));
    const oc = externalAdvisorArgs('opencode', 'p/m');
    assert.ok(oc.includes('--pure'));
    assert.ok(oc.includes('--model'));
  });
  it('extracts the final report text from provider JSONL', async () => {
    const { extractFinal } = await import('./advisor-runtime.js');
    const codex = extractFinal('codex', [
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'A' } }),
      JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 3, output_tokens: 4 } }),
    ].join('\n'));
    assert.equal(codex.text, 'A');
    assert.equal(codex.inputTokens, 3);
    const oc = extractFinal('opencode', [
      JSON.stringify({ type: 'text', part: { messageID: 'm1', text: 'B' } }),
      JSON.stringify({ type: 'step_finish', part: { tokens: { input: 5, output: 6 } } }),
    ].join('\n'));
    assert.equal(oc.text, 'B');
    assert.equal(oc.outputTokens, 6);
  });
});

describe('OpenCode advisor execution boundary', () => {
  it('uses the restricted advisor agent and disables write/edit/bash/network tools', async () => {
    const { externalAdvisorArgs, OPENCODE_ADVISOR_CONFIG } = await import('./advisor-runtime.js');
    const args = externalAdvisorArgs('opencode', 'p/m', 'prompt');
    assert.ok(args.includes('--agent') && args.includes('advisor'));
    const config = JSON.parse(OPENCODE_ADVISOR_CONFIG) as { agent: { advisor: { tools: Record<string, boolean> } } };
    for (const tool of ['write', 'edit', 'bash', 'webfetch', 'patch']) assert.equal(config.agent.advisor.tools[tool], false, tool);
  });
});
