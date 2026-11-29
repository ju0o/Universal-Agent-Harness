// Pure UI helpers (DOM-free). Tested here; the renderer re-exports them.
export interface FileStatusLike {
  exists: boolean;
  size?: number;
  readable?: boolean;
  parse?: string;
  error?: string;
}

export function statusText(s: FileStatusLike): string {
  if (!s.exists) return '없음';
  if (s.readable === false) return s.error === 'auth-not-read' || s.error === 'sensitive-not-read' ? '있음 · 읽지 않음' : '있음 · 읽기 불가';
  if (s.parse === 'json-error') return '있음 · 형식 오류';
  if (s.parse === 'json-ok') return '있음 · 정상';
  return '있음';
}

export interface DiffLine { type: 'same' | 'add' | 'del'; text: string }

/** Ordered line diff: common prefix/suffix trimmed, middle shown as del+add. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const b = before.split('\n');
  const a = after.split('\n');
  if (b.length > 2000 || a.length > 2000) {
    return [{ type: 'same', text: `(큰 파일: 변경 전 ${b.length}줄 → 변경 후 ${a.length}줄, 미리보기 생략)` }];
  }
  let p = 0;
  while (p < b.length && p < a.length && b[p] === a[p]) p++;
  let s = 0;
  while (s < b.length - p && s < a.length - p && b[b.length - 1 - s] === a[a.length - 1 - s]) s++;
  const out: DiffLine[] = [];
  if (p > 0) out.push({ type: 'same', text: `… 앞 ${p}줄 동일` });
  const del = b.slice(p, b.length - s);
  const add = a.slice(p, a.length - s);
  const shown = 200;
  del.slice(0, shown).forEach((text) => out.push({ type: 'del', text }));
  add.slice(0, shown).forEach((text) => out.push({ type: 'add', text }));
  if (del.length > shown || add.length > shown) out.push({ type: 'same', text: `… 삭제 ${del.length}줄 · 추가 ${add.length}줄 중 일부만 표시` });
  if (s > 0) out.push({ type: 'same', text: `… 뒤 ${s}줄 동일` });
  if (out.length === 0) out.push({ type: 'same', text: '(변경 없음)' });
  return out;
}

const SECRET_KEY = /(^|[_-])(token|secret|password|passwd|api[_-]?key|auth[_-]?token|bearer|credential|private[_-]?key|oauth[_-]?token|session[_-]?key|access[_-]?key)([_-]|$)/i;

/** Recursively masks secret-looking values for DISPLAY. Storage round-trips the original. */
export function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY.test(k) ? '***' : redactSecrets(v);
    return out;
  }
  return value;
}
