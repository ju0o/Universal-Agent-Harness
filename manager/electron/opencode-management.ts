/** OpenCode-local configuration helpers. These functions only parse and edit files; they never start OpenCode, MCP servers, or plugins. */
export type OpenCodeJson = null | boolean | number | string | OpenCodeJson[] | { [key: string]: OpenCodeJson };

type Token = { kind: 'punct' | 'string' | 'literal'; value: string; start: number; end: number };
type JsonNode = { kind: 'object' | 'array' | 'value'; start: number; end: number; props?: { key: string; keyToken: Token; value: JsonNode }[]; items?: JsonNode[] };

function tokenize(source: string): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < source.length;) {
    const c = source[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && source[i + 1] === '/') { i += 2; while (i < source.length && source[i] !== '\n') i++; continue; }
    if (c === '/' && source[i + 1] === '*') { const end = source.indexOf('*/', i + 2); if (end < 0) throw new Error('opencode-jsonc-comment-unclosed'); i = end + 2; continue; }
    const start = i;
    if ('{}[]:,'.includes(c)) { out.push({ kind: 'punct', value: c, start, end: ++i }); continue; }
    if (c === '"') {
      i++;
      while (i < source.length) { if (source[i] === '\\') { i += 2; continue; } if (source[i++] === '"') break; }
      if (source[i - 1] !== '"') throw new Error('opencode-jsonc-string-unclosed');
      const raw = source.slice(start, i);
      let value: string; try { value = JSON.parse(raw) as string; } catch { throw new Error('opencode-jsonc-string-invalid'); }
      out.push({ kind: 'string', value, start, end: i }); continue;
    }
    while (i < source.length && !/[\s{}\[\],:]/.test(source[i]) && !(source[i] === '/' && (source[i + 1] === '/' || source[i + 1] === '*'))) i++;
    if (i === start) throw new Error('opencode-jsonc-token-invalid');
    out.push({ kind: 'literal', value: source.slice(start, i), start, end: i });
  }
  return out;
}

function parseTree(source: string): { root: JsonNode; tokens: Token[] } {
  const tokens = tokenize(source); let i = 0;
  const peek = () => tokens[i];
  const consume = (value?: string) => { const t = tokens[i++]; if (!t || (value && t.value !== value)) throw new Error('opencode-jsonc-invalid'); return t; };
  const parse = (): JsonNode => {
    const first = peek(); if (!first) throw new Error('opencode-jsonc-invalid');
    if (first.value === '{') {
      const open = consume('{'); const props: NonNullable<JsonNode['props']> = [];
      while (peek()?.value !== '}') {
        if (!peek()) throw new Error('opencode-jsonc-invalid');
        const key = consume(); if (key.kind !== 'string') throw new Error('opencode-jsonc-key-invalid');
        consume(':'); const value = parse(); props.push({ key: key.value, keyToken: key, value });
        if (peek()?.value === ',') { consume(','); if (peek()?.value === '}') break; }
        else if (peek()?.value !== '}') throw new Error('opencode-jsonc-invalid');
      }
      const close = consume('}'); return { kind: 'object', start: open.start, end: close.end, props };
    }
    if (first.value === '[') {
      const open = consume('['); const items: JsonNode[] = [];
      while (peek()?.value !== ']') {
        if (!peek()) throw new Error('opencode-jsonc-invalid');
        items.push(parse());
        if (peek()?.value === ',') { consume(','); if (peek()?.value === ']') break; }
        else if (peek()?.value !== ']') throw new Error('opencode-jsonc-invalid');
      }
      const close = consume(']'); return { kind: 'array', start: open.start, end: close.end, items };
    }
    const token = consume();
    if (token.kind === 'literal' && !/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/.test(token.value)) throw new Error('opencode-jsonc-literal-invalid');
    return { kind: 'value', start: token.start, end: token.end };
  };
  const root = parse(); if (i !== tokens.length) throw new Error('opencode-jsonc-trailing-data');
  return { root, tokens };
}

function decodeNode(source: string, node: JsonNode): OpenCodeJson {
  if (node.kind === 'value') return JSON.parse(source.slice(node.start, node.end)) as OpenCodeJson;
  if (node.kind === 'array') return (node.items ?? []).map((item) => decodeNode(source, item));
  const value: Record<string, OpenCodeJson> = {};
  for (const prop of node.props ?? []) value[prop.key] = decodeNode(source, prop.value);
  return value;
}

export function parseOpenCodeConfig(text: string): Record<string, OpenCodeJson> {
  const { root } = parseTree(text);
  if (root.kind !== 'object') throw new Error('opencode-config-root-not-object');
  return decodeNode(text, root) as Record<string, OpenCodeJson>;
}

function safeKey(key: string): void {
  if (!key || ['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('opencode-config-key-invalid');
}

function findPath(root: JsonNode, path: string[]): JsonNode | undefined {
  let node = root;
  for (const key of path) {
    if (node.kind !== 'object') return undefined;
    node = node.props?.find((prop) => prop.key === key)?.value as JsonNode;
    if (!node) return undefined;
  }
  return node;
}

export function getOpenCodeSetting(text: string, path: string | string[]): OpenCodeJson | undefined {
  const parts = typeof path === 'string' ? path.split('.').filter(Boolean) : path;
  const { root } = parseTree(text); const node = findPath(root, parts);
  return node ? decodeNode(text, node) : undefined;
}

function indentAt(source: string, offset: number): string { return source.slice(source.lastIndexOf('\n', offset - 1) + 1, offset).match(/^\s*/)?.[0] ?? ''; }
function encode(value: OpenCodeJson, indent: string): string {
  return JSON.stringify(value, null, 2).replace(/\n/g, `\n${indent}`);
}

function setNode(source: string, path: string[], value: OpenCodeJson | undefined): string {
  if (!path.length) throw new Error('opencode-config-path-required');
  path.forEach(safeKey);
  const tree = parseTree(source); const existing = findPath(tree.root, path);
  if (existing) {
    if (value === undefined) {
      const parent = findPath(tree.root, path.slice(0, -1));
      if (!parent || parent.kind !== 'object') throw new Error('opencode-config-path-invalid');
      const props = parent.props ?? []; const index = props.findIndex((p) => p.key === path.at(-1));
      const prop = props[index]; const next = props[index + 1];
      if (next) {
        const comma = tree.tokens.find((t) => t.value === ',' && t.start >= prop.value.end && t.start < next.keyToken.start);
        return source.slice(0, prop.keyToken.start) + source.slice(comma?.end ?? prop.value.end);
      }
      if (index > 0) {
        const previous = props[index - 1];
        const comma = tree.tokens.find((t) => t.value === ',' && t.start >= previous.value.end && t.start < prop.keyToken.start);
        return source.slice(0, comma?.start ?? prop.keyToken.start) + source.slice(prop.value.end);
      }
      return source.slice(0, prop.keyToken.start) + source.slice(prop.value.end);
    }
    return source.slice(0, existing.start) + encode(value, indentAt(source, existing.start)) + source.slice(existing.end);
  }
  if (value === undefined) return source;
  const parent = findPath(tree.root, path.slice(0, -1));
  if (!parent || parent.kind !== 'object') throw new Error('opencode-config-parent-missing');
  const close = tree.tokens.find((t) => t.value === '}' && t.start < parent.end && t.end === parent.end);
  if (!close) throw new Error('opencode-config-invalid');
  const props = parent.props ?? []; const rootIndent = indentAt(source, parent.start); const childIndent = props[0] ? indentAt(source, props[0].keyToken.start) : `${rootIndent}  `;
  const last = props.at(-1); const lastToken = last && tree.tokens.find((t) => t.value === ',' && t.start >= last.value.end && t.start < close.start);
  const comma = last && !lastToken ? ',' : '';
  const prefix = props.length ? comma : '';
  const text = `${prefix}\n${childIndent}${JSON.stringify(path.at(-1))}: ${encode(value, childIndent)}`;
  return source.slice(0, close.start) + text + source.slice(close.start);
}

export function setOpenCodeSetting(text: string, path: string | string[], value: OpenCodeJson | undefined): string {
  const parts = typeof path === 'string' ? path.split('.').filter(Boolean) : path;
  if (parts.length > 1) {
    const current = findPath(parseTree(text).root, parts.slice(0, -1));
    if (!current) {
      const created = setOpenCodeSetting(text, parts.slice(0, -1), {});
      return setOpenCodeSetting(created, parts, value);
    }
  }
  return setNode(text, parts, value);
}

export type OpenCodeMcpInput = { name: string; type: 'local' | 'remote'; command?: string[]; url?: string; disabled?: boolean; timeout?: number };
export function updateOpenCodeMcp(text: string, input: OpenCodeMcpInput | null, sourceName?: string): string {
  const tree = parseTree(text); const config = decodeNode(text, tree.root) as Record<string, OpenCodeJson>;
  const servers = (config.mcp as Record<string, OpenCodeJson> | undefined)?.servers;
  const map = servers && !Array.isArray(servers) && typeof servers === 'object' ? servers as Record<string, OpenCodeJson> : {};
  if (sourceName && !Object.hasOwn(map, sourceName)) throw new Error('opencode-mcp-source-missing');
  if (input && !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(input.name)) throw new Error('opencode-mcp-name-invalid');
  if (input && input.name !== sourceName && Object.hasOwn(map, input.name)) throw new Error('opencode-mcp-name-exists');
  if (input?.type === 'local' && !input.command?.length) throw new Error('opencode-mcp-command-required');
  if (input?.type === 'remote' && (!input.url || !/^https?:\/\//i.test(input.url))) throw new Error('opencode-mcp-url-invalid');
  let next = text;
  if (sourceName && sourceName !== input?.name) next = setNode(next, ['mcp', 'servers', sourceName], undefined);
  if (input) {
    const old = map[sourceName ?? input.name]; const server = old && typeof old === 'object' && !Array.isArray(old) ? { ...(old as Record<string, OpenCodeJson>) } : {};
    server.type = input.type;
    if (input.disabled === undefined) {
      if (typeof server.disabled !== 'boolean') delete server.disabled;
    } else server.disabled = input.disabled;
    if (input.type === 'local') { server.command = input.command!; if (input.timeout !== undefined) server.timeout = input.timeout; delete server.url; }
    else { server.url = input.url!; if (input.timeout !== undefined) server.timeout = input.timeout; delete server.command; }
    if (findPath(parseTree(next).root, ['mcp', 'servers', input.name])) next = setNode(next, ['mcp', 'servers', input.name], server);
    else {
      if (!findPath(parseTree(next).root, ['mcp'])) next = setNode(next, ['mcp'], {});
      if (!findPath(parseTree(next).root, ['mcp', 'servers'])) next = setNode(next, ['mcp', 'servers'], {});
      next = setNode(next, ['mcp', 'servers', input.name], server);
    }
  }
  if (!input && sourceName) {
    const remaining = getOpenCodeSetting(next, ['mcp', 'servers']);
    if (remaining && typeof remaining === 'object' && !Array.isArray(remaining) && Object.keys(remaining).length === 0) {
      next = setNode(next, ['mcp', 'servers'], undefined);
      const mcp = getOpenCodeSetting(next, ['mcp']);
      if (mcp && typeof mcp === 'object' && !Array.isArray(mcp) && Object.keys(mcp).length === 0) next = setNode(next, ['mcp'], undefined);
    }
  }
  return next;
}

export interface OpenCodePlugin { id: string; source: string; disabled: boolean; configEntry: OpenCodeJson }
function pluginId(entry: OpenCodeJson): { id: string; disabled: boolean; source: string } | null {
  if (typeof entry === 'string') { const disabled = entry.startsWith('-'); return { id: entry.replace(/^-/, ''), disabled, source: 'config' }; }
  if (entry && typeof entry === 'object' && !Array.isArray(entry) && typeof entry.package === 'string') return { id: entry.package, disabled: false, source: 'config-object' };
  return null;
}
export function listOpenCodePlugins(text: string): OpenCodePlugin[] {
  const plugins = getOpenCodeSetting(text, ['plugins']);
  if (!Array.isArray(plugins)) return [];
  return plugins.map((entry) => { const p = pluginId(entry); return p ? { ...p, configEntry: entry } : null; }).filter((p): p is OpenCodePlugin => p !== null);
}

export function updateOpenCodePlugin(text: string, entry: OpenCodeJson | null, sourceId?: string): string {
  const parsed = parseOpenCodeConfig(text); const current = Array.isArray(parsed.plugins) ? parsed.plugins : [];
  if (entry !== null) {
    const meta = pluginId(entry); if (!meta?.id.trim()) throw new Error('opencode-plugin-entry-invalid');
    if (sourceId && sourceId !== meta.id && current.some((v) => pluginId(v)?.id === meta.id)) throw new Error('opencode-plugin-exists');
  }
  const next = [...current]; const index = sourceId ? next.findIndex((v) => pluginId(v)?.id === sourceId) : -1;
  if (sourceId && index < 0) throw new Error('opencode-plugin-not-found');
  const tree = parseTree(text); const array = findPath(tree.root, ['plugins']);
  if (!array) return entry === null ? text : setNode(text, ['plugins'], [entry]);
  if (array.kind !== 'array') throw new Error('opencode-plugin-list-invalid');
  const items = array.items ?? []; const close = tree.tokens.find((t) => t.value === ']' && t.end === array.end);
  if (!close) throw new Error('opencode-plugin-list-invalid');
  if (entry === null && index >= 0) {
    const item = items[index];
    if (items[index + 1]) {
      const comma = tree.tokens.find((t) => t.value === ',' && t.start >= item.end && t.start < items[index + 1].start);
      return text.slice(0, item.start) + text.slice(comma?.end ?? item.end);
    }
    if (index > 0) {
      const comma = tree.tokens.find((t) => t.value === ',' && t.start >= items[index - 1].end && t.start < item.start);
      return text.slice(0, comma?.start ?? item.start) + text.slice(item.end);
    }
    return setNode(text, ['plugins'], undefined);
  }
  if (entry !== null && index >= 0) return text.slice(0, items[index].start) + encode(entry, indentAt(text, items[index].start)) + text.slice(items[index].end);
  if (entry !== null) {
    const last = items.at(-1); const hasTrailingComma = last && tree.tokens.some((t) => t.value === ',' && t.start >= last.end && t.start < close.start);
    const childIndent = last ? indentAt(text, last.start) : `${indentAt(text, array.start)}  `;
    const addition = `${last && !hasTrailingComma ? ',' : ''}\n${childIndent}${encode(entry, childIndent)}`;
    return text.slice(0, close.start) + addition + text.slice(close.start);
  }
  return text;
}

export function setOpenCodePluginEnabled(text: string, id: string, enabled: boolean): string {
  const config = parseOpenCodeConfig(text); const list = Array.isArray(config.plugins) ? config.plugins : [];
  const index = list.findIndex((entry) => pluginId(entry)?.id === id);
  if (index < 0) throw new Error('opencode-plugin-not-found');
  const current = list[index]; if (typeof current !== 'string') throw new Error('opencode-plugin-object-toggle-unsupported');
  const base = current.replace(/^-/, ''); const next = enabled ? base : `-${base}`;
  const tree = parseTree(text); const array = findPath(tree.root, ['plugins']); const item = array?.kind === 'array' ? array.items?.[index] : undefined;
  if (!item) throw new Error('opencode-plugin-not-found');
  return text.slice(0, item.start) + JSON.stringify(next) + text.slice(item.end);
}

export type OpenCodeAgentMode = 'primary' | 'subagent' | 'all';
export interface OpenCodeAgentInput { name: string; description: string; instructions: string; mode?: OpenCodeAgentMode; model?: string; }
export interface OpenCodeAgent { name: string; description: string; instructions: string; mode?: OpenCodeAgentMode; model?: string; }
function yamlScalar(text: string): string {
  const q = text.match(/^([A-Za-z0-9_./:@+-]+)$/); return q ? q[1] : JSON.stringify(text);
}
export function parseOpenCodeAgent(text: string): OpenCodeAgent {
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---[^\S\r\n]*(?:\r?\n|$)/);
  if (!fm) throw new Error('opencode-agent-frontmatter-required');
  const meta: Record<string, string> = {};
  for (const line of fm[1].split(/\r?\n/)) { const m = line.match(/^([\w-]+):\s*(.*)$/); if (m) { try { meta[m[1]] = JSON.parse(m[2]) as string; } catch { meta[m[1]] = m[2].replace(/^['"]|['"]$/g, ''); } } }
  const mode = meta.mode;
  if (mode && !['primary', 'subagent', 'all'].includes(mode)) throw new Error('opencode-agent-mode-invalid');
  return { name: meta.name ?? '', description: meta.description ?? '', instructions: text.slice(fm[0].length).trim().replace(/\n$/, ''), ...(mode ? { mode: mode as OpenCodeAgentMode } : {}), ...(meta.model ? { model: meta.model } : {}) };
}
export function serializeOpenCodeAgent(input: OpenCodeAgentInput): string {
  const name = input.name.trim(); const description = input.description.trim(); const instructions = input.instructions.trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(name)) throw new Error('opencode-agent-name-invalid');
  if (!description) throw new Error('opencode-agent-description-required');
  if (!instructions) throw new Error('opencode-agent-instructions-required');
  if (input.mode && !['primary', 'subagent', 'all'].includes(input.mode)) throw new Error('opencode-agent-mode-invalid');
  return `---\ndescription: ${yamlScalar(description)}${input.mode ? `\nmode: ${yamlScalar(input.mode)}` : ''}${input.model?.trim() ? `\nmodel: ${yamlScalar(input.model.trim())}` : ''}\n---\n\n${instructions}\n`;
}
export function parseOpenCodeCommand(text: string): { description: string; agent?: string; model?: string; template: string } {
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/); const meta: Record<string, string> = {};
  if (fm) for (const line of fm[1].split(/\r?\n/)) { const m = line.match(/^([\w-]+):\s*(.*)$/); if (m) meta[m[1]] = m[2].replace(/^['"]|['"]$/g, ''); }
  return { description: meta.description ?? '', ...(meta.agent ? { agent: meta.agent } : {}), ...(meta.model ? { model: meta.model } : {}), template: fm ? text.slice(fm[0].length).trimStart() : text };
}
export function listOpenCodeAgentFiles(files: { path: string; text: string }[], scope: 'user' | 'project'): (OpenCodeAgent & { path: string; scope: 'user' | 'project' })[] {
  return files.map((file) => ({ ...parseOpenCodeAgent(file.text), name: file.path.replace(/\\/g, '/').split('/').at(-1)?.replace(/\.md$/i, '') ?? '', path: file.path, scope }));
}
export function listOpenCodeCommandFiles(files: { path: string; text: string }[], scope: 'user' | 'project'): ({ path: string; scope: 'user' | 'project' } & ReturnType<typeof parseOpenCodeCommand>)[] {
  return files.map((file) => ({ ...parseOpenCodeCommand(file.text), path: file.path, scope }));
}

/** OpenCode has programmatic plugin lifecycle hooks, not a standalone declarative hooks config. */
export const OPENCODE_HOOK_SUPPORT = 'plugin-api-only' as const;
