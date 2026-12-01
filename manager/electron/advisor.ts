import { createHash } from 'node:crypto';
import { scrubAdvisorText, type AdvisorCheck, type AdvisorProvider } from './advisor-shared.js';
export type { AdvisorCheck, AdvisorProvider, AdvisorSource, AdvisorPayload } from './advisor-shared.js';

export interface AdvisorFinding {
  id: string;
  title: string;
  problem: string;
  evidence: string[];
  sourceIds: string[];
  impact: string;
  confidence: 'high' | 'medium' | 'low';
  recommendations: string[];
  preserveExisting: boolean;
}

export interface AdvisorReport {
  schemaVersion: 1;
  id: string;
  provider: AdvisorProvider;
  check: AdvisorCheck;
  createdAt: string;
  summary: string;
  findings: AdvisorFinding[];
  questions: string[];
  usage?: { inputTokens?: number; outputTokens?: number; cacheCreationInputTokens?: number; cacheReadInputTokens?: number; actual: boolean };
  sourceIds: string[];
  mode: 'direct' | 'manual-import';
}

const scrub = scrubAdvisorText;

function arrayOfStrings(value: unknown, max = 8): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, max).map((item) => scrub(item).slice(0, 500)) : [];
}

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(trimmed); } catch { /* try an embedded JSON object */ }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
  throw new Error('advisor-result-not-json');
}

export function parseAdvisorReport(raw: string, input: {
  provider: AdvisorProvider;
  check: AdvisorCheck;
  sourceIds: string[];
  mode: AdvisorReport['mode'];
  now?: string;
}): AdvisorReport {
  const envelope = extractJson(raw) as Record<string, unknown>;
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) || envelope.is_error === true || envelope.error) throw new Error('advisor-provider-reported-error');
  const providerEnvelope = typeof envelope.result === 'string' || envelope.type === 'result' || envelope.structured_output !== undefined;
  if (input.mode === 'direct' && (envelope.type !== 'result' || envelope.is_error !== false)) throw new Error('advisor-cli-result-envelope-invalid');
  const inner = typeof envelope.result === 'string' ? extractJson(envelope.result) as Record<string, unknown>
    : envelope.structured_output && typeof envelope.structured_output === 'object' ? envelope.structured_output as Record<string, unknown>
      : envelope;
  if (!inner || typeof inner !== 'object' || Array.isArray(inner) || inner.schemaVersion !== 1 || inner.provider !== input.provider || inner.check !== input.check || typeof inner.summary !== 'string' || !Array.isArray(inner.findings) || !Array.isArray(inner.questions)) throw new Error('advisor-result-schema-invalid');
  const validIds = new Set(input.sourceIds);
  const findings: AdvisorFinding[] = Array.isArray(inner.findings) ? inner.findings.slice(0, 50).map((item, index) => {
    const row = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    const confidence = row.confidence === 'high' || row.confidence === 'medium' || row.confidence === 'low' ? row.confidence : null;
    const submittedSourceIds = arrayOfStrings(row.sourceIds, 20);
    const sourceIds = submittedSourceIds.filter((id) => validIds.has(id));
    if (typeof row.title !== 'string' || typeof row.problem !== 'string' || typeof row.impact !== 'string' || !Array.isArray(row.evidence) || !Array.isArray(row.sourceIds) || !Array.isArray(row.recommendations) || confidence === null || typeof row.preserveExisting !== 'boolean' || !sourceIds.length || sourceIds.length !== submittedSourceIds.length || !arrayOfStrings(row.evidence, 12).length) throw new Error(`advisor-finding-schema-invalid:${index + 1}`);
    return {
      id: typeof row.id === 'string' ? scrub(row.id).slice(0, 80) : `finding-${index + 1}`,
      title: typeof row.title === 'string' ? scrub(row.title).slice(0, 160) : '제목 없음',
      problem: typeof row.problem === 'string' ? scrub(row.problem).slice(0, 1200) : '',
      evidence: arrayOfStrings(row.evidence), sourceIds,
      impact: typeof row.impact === 'string' ? scrub(row.impact).slice(0, 500) : '',
      confidence, recommendations: arrayOfStrings(row.recommendations), preserveExisting: row.preserveExisting,
    };
  }) : [];
  const usage = input.mode === 'direct' && providerEnvelope && envelope.usage && typeof envelope.usage === 'object' ? envelope.usage as Record<string, unknown> : null;
  const num = (key: string) => typeof usage?.[key] === 'number' && (usage[key] as number) >= 0 ? usage[key] as number : undefined;
  const inputTokens = num('input_tokens');
  const outputTokens = num('output_tokens');
  // Cache accounting is kept apart from response tokens so billed/estimated
  // totals are never mixed with prompt-caching figures in the UI.
  const cacheCreationInputTokens = num('cache_creation_input_tokens');
  const cacheReadInputTokens = num('cache_read_input_tokens');
  return {
    schemaVersion: 1,
    id: createHash('sha256').update(`${input.provider}:${input.check}:${input.now ?? Date.now()}:${raw.slice(0, 200)}`).digest('hex').slice(0, 20),
    provider: input.provider, check: input.check, createdAt: input.now ?? new Date().toISOString(),
    summary: typeof inner.summary === 'string' ? scrub(inner.summary).slice(0, 2000) : '', findings,
    questions: arrayOfStrings(inner.questions),
    ...(inputTokens !== undefined || outputTokens !== undefined || cacheCreationInputTokens !== undefined || cacheReadInputTokens !== undefined ? { usage: { ...(inputTokens === undefined ? {} : { inputTokens }), ...(outputTokens === undefined ? {} : { outputTokens }), ...(cacheCreationInputTokens === undefined ? {} : { cacheCreationInputTokens }), ...(cacheReadInputTokens === undefined ? {} : { cacheReadInputTokens }), actual: true } } : {}),
    sourceIds: input.sourceIds.filter((id) => validIds.has(id)), mode: input.mode,
  };
}

export function emptyAdvisorReport(provider: AdvisorProvider, check: AdvisorCheck, sourceIds: string[], now = new Date().toISOString()): AdvisorReport {
  return { schemaVersion: 1, id: createHash('sha256').update(`${provider}:${check}:${now}`).digest('hex').slice(0, 20), provider, check, createdAt: now, summary: '', findings: [], questions: [], sourceIds: [...sourceIds], mode: 'manual-import' };
}

export interface AdvisorDraftResult {
  text: string;
  usage?: { inputTokens?: number; outputTokens?: number; actual: boolean };
}

/**
 * Extracts a file draft from a direct CLI JSON envelope. Mirrors the real
 * `claude -p --output-format json` shape ({type:'result', is_error:false,
 * result:'...', usage}). Anything else — provider errors, malformed bodies,
 * empty or suspiciously cap-sized output — is rejected, never drafted.
 */
export function parseAdvisorDraftResult(stdout: string): AdvisorDraftResult {
  let envelope: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('advisor-draft-envelope-invalid');
    envelope = parsed as Record<string, unknown>;
  } catch (e) {
    if (e instanceof Error && e.message === 'advisor-draft-envelope-invalid') throw e;
    throw new Error('advisor-draft-envelope-invalid');
  }
  if (envelope.type !== 'result' || envelope.is_error !== false) throw new Error('advisor-draft-envelope-invalid');
  const inner = envelope.result;
  if (typeof inner !== 'string') throw new Error('advisor-draft-envelope-invalid');
  if (inner.length >= 65536) throw new Error('advisor-draft-incomplete');
  const text = inner.trim().replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '').trim();
  if (!text) throw new Error('advisor-draft-empty');
  const usage = envelope.usage && typeof envelope.usage === 'object' ? envelope.usage as Record<string, unknown> : null;
  const num = (key: string) => typeof usage?.[key] === 'number' && (usage[key] as number) >= 0 ? usage[key] as number : undefined;
  const inputTokens = num('input_tokens');
  const outputTokens = num('output_tokens');
  return { text, ...(inputTokens !== undefined || outputTokens !== undefined ? { usage: { ...(inputTokens === undefined ? {} : { inputTokens }), ...(outputTokens === undefined ? {} : { outputTokens }), actual: true as const } } : {}) };
}
