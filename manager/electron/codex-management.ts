/**
 * Pure Codex configuration helpers.
 *
 * These functions only transform caller-provided text. They never spawn Codex,
 * connect to MCP, execute a Hook, or read authentication/configuration files.
 * Account and project isolation is provided by passing the selected config
 * root's own text; this module does not infer or merge roots.
 *
 * MCP support intentionally covers the common local command and remote URL
 * fields in config.toml. OAuth, headers, environment values, policy tables,
 * marketplaces, plugin installation and inline TOML Hooks remain opaque/raw
 * editor territory so secrets and unsupported TOML constructs stay intact.
 */

export type CodexMcpInput = {
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  envVars?: string[];
  url?: string;
  enabled?: boolean;
};

export type CodexCommandHookInput = {
  event: string;
  matcher?: string;
  command: string;
  timeout?: number;
  statusMessage?: string;
  async?: boolean;
  commandWindows?: string;
  source?: { event: string; groupIndex: number; hookIndex: number };
};

export type CodexPluginStateInput = { pluginId: string; enabled: boolean };

const CODEX_HOOK_EVENTS = new Set([
  'SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PermissionRequest',
  'PostToolUse', 'PreCompact', 'PostCompact', 'PreModelRequest', 'PostModelRequest',
  'SubagentStart', 'SubagentStop', 'Stop', 'Interrupt',
]);

function tomlString(value: string): string {
  return JSON.stringify(value);
}

function tomlArray(values: string[]): string {
  if (values.some((value) => typeof value !== 'string')) throw new Error('codex-toml-array-invalid');
  return `[${values.map(tomlString).join(', ')}]`;
}

function validName(name: string): string {
  const value = name.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_.@+-]{0,127}$/.test(value)) throw new Error('codex-name-invalid');
  return value;
}

function tableHeader(line: string): string | null {
  const match = line.trim().match(/^\[\s*mcp_servers\.(?:"((?:[^"\\]|\\.)+)"|'([^']+)'|([A-Za-z0-9_.@+-]+))\s*\]$/);
  if (!match) return null;
  try { return match[1] ? JSON.parse(`"${match[1]}"`) as string : match[2] ?? match[3] ?? null; }
  catch { return null; }
}

function isTableHeader(line: string): boolean {
  return /^\s*\[\[?[^\]]+\]\]?\s*(?:#.*)?$/.test(line);
}

function sectionEnd(lines: string[], start: number, parentHeader: string): number {
  const parent = parentHeader.slice(1, -1).replace(/\s/g, '');
  for (let i = start; i < lines.length; i++) {
    if (!isTableHeader(lines[i])) continue;
    const header = lines[i].trim().replace(/^\[\[?|\]\]$/g, '').replace(/\s/g, '');
    if (header === parent || header.startsWith(`${parent}.`)) continue;
    return i;
  }
  return lines.length;
}

function topLevelTableStart(lines: string[], from = 0): number {
  for (let i = from; i < lines.length; i++) if (isTableHeader(lines[i])) return i;
  return lines.length;
}

function serializeMcpFields(input: CodexMcpInput): string[] {
  const lines: string[] = [];
  if (input.transport === 'stdio') {
    if (!input.command?.trim()) throw new Error('codex-mcp-command-required');
    lines.push(`command = ${tomlString(input.command.trim())}`);
    if (input.args !== undefined) lines.push(`args = ${tomlArray(input.args)}`);
    if (input.envVars !== undefined) lines.push(`env_vars = ${tomlArray(input.envVars)}`);
    if (input.enabled !== undefined) lines.push(`enabled = ${input.enabled}`);
  } else {
    if (!input.url?.trim() || !/^https?:\/\//i.test(input.url.trim())) throw new Error('codex-mcp-url-required');
    lines.push(`url = ${tomlString(input.url.trim())}`);
    if (input.enabled !== undefined) lines.push(`enabled = ${input.enabled}`);
  }
  return lines;
}

/** Add/update/remove one top-level [mcp_servers.<name>] block in config.toml.
 * Nested tables and unknown options for retained servers are kept verbatim.
 * When transport changes, old connection-specific fields are removed; opaque
 * auth/policy fields remain untouched and may need raw editing.
 */
export function updateCodexMcp(text: string, input: CodexMcpInput | null, sourceName?: string): string {
  const lines = text ? text.split(/\r?\n/) : [];
  const source = sourceName ? validName(sourceName) : undefined;
  if (input) {
    const target = validName(input.name);
    // Validate the transport payload before reporting a duplicate destination.
    serializeMcpFields(input);
    if (target !== source && lines.some((line) => tableHeader(line) === target)) throw new Error('codex-mcp-name-exists');
  }
  const sections: { name: string; start: number; end: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const name = tableHeader(lines[i]);
    if (name !== null) {
      const end = sectionEnd(lines, i + 1, lines[i].trim());
      sections.push({ name, start: i, end });
      i = end - 1;
    }
  }
  const found = source ? sections.find((section) => section.name === source) : undefined;
  if (source && !found) throw new Error('codex-mcp-source-missing');
  if (!input && !found) throw new Error('codex-mcp-source-missing');
  const destinationName = input ? validName(input.name) : source!;
  const fields = input ? serializeMcpFields(input) : [];
  let next = lines;

  if (found) {
    const currentBlock = lines.slice(found.start, found.end);
    const newHeader = input ? `[mcp_servers.${tomlString(destinationName)}]` : null;
    const nestedStart = currentBlock.findIndex((line, index) => index > 0 && isTableHeader(line));
    const directLines = currentBlock.slice(1, nestedStart < 0 ? undefined : nestedStart);
    const nestedLines = nestedStart < 0 ? [] : currentBlock.slice(nestedStart).map((line) => {
      if (!input || destinationName === source) return line;
      const nested = line.match(/^(\s*\[\[?\s*)mcp_servers\.(?:"((?:[^"\\]|\\.)+)"|'([^']+)'|([A-Za-z0-9_.@+-]+))(\.[^\]]*)?(\]\]?\s*(?:#.*)?)$/);
      if (!nested) return line;
      const oldName = nested[2] ? JSON.parse(`"${nested[2]}"`) as string : nested[3] ?? nested[4];
      return oldName === source ? `${nested[1]}${tomlString(destinationName)}${nested[5] ?? ''}${nested[6]}` : line;
    });
    const removeKeys = input
      ? input.transport === 'stdio'
        ? new Set(['command', 'url', ...(input.args !== undefined ? ['args'] : []), ...(input.envVars !== undefined ? ['env_vars'] : [])])
        : new Set(['command', 'args', 'env_vars', 'url'])
      : new Set<string>();
    const kept = directLines.filter((line) => {
      const key = line.match(/^\s*([A-Za-z_][\w-]*)\s*=/)?.[1];
      return !key || !removeKeys.has(key);
    });
    if (input && input.enabled === undefined) {
      // Preserve the user's existing enabled toggle when the editor does not change it.
      const enabledLine = directLines.find((line) => /^\s*enabled\s*=/.test(line));
      if (enabledLine) kept.push(enabledLine);
    }
    const replacement = input ? [newHeader!, ...kept, ...fields, ...nestedLines] : [];
    next = [...lines.slice(0, found.start), ...replacement, ...lines.slice(found.end)];
  } else if (input) {
    const block = [`[mcp_servers.${tomlString(destinationName)}]`, ...fields];
    next = [...lines, ...(lines.length && lines.at(-1) !== '' ? [''] : []), ...block];
  }
  const result = next.join('\n');
  return result.endsWith('\n') || !result ? result : `${result}\n`;
}

function parseTomlString(value: string): string | undefined {
  const trimmed = value.trim().replace(/\s+#.*$/, '');
  if (trimmed.startsWith('"')) {
    try { const parsed: unknown = JSON.parse(trimmed); return typeof parsed === 'string' ? parsed : undefined; }
    catch { return undefined; }
  }
  if (trimmed.startsWith("'")) return trimmed.endsWith("'") ? trimmed.slice(1, -1) : undefined;
  return undefined;
}

function directValues(lines: string[], start: number, end: number): Map<string, string> {
  const values = new Map<string, string>();
  for (let index = start + 1; index < end && !isTableHeader(lines[index]); index++) {
    const match = lines[index].match(/^\s*([A-Za-z_][\w-]*)\s*=\s*(.*?)\s*(?:#.*)?$/);
    if (match) values.set(match[1], match[2]);
  }
  return values;
}

/** Return safe, non-secret MCP summaries from config.toml text. Environment
 * values, headers, OAuth material and policy fields are never returned.
 */
export function listCodexMcp(text: string): { name: string; transport: 'stdio' | 'http'; endpoint?: string; disabled?: boolean }[] {
  const lines = text.split(/\r?\n/);
  const out: { name: string; transport: 'stdio' | 'http'; endpoint?: string; disabled?: boolean }[] = [];
  for (let index = 0; index < lines.length; index++) {
    const name = tableHeader(lines[index]);
    if (name === null) continue;
    const end = sectionEnd(lines, index + 1, lines[index].trim());
    const values = directValues(lines, index, end);
    const url = parseTomlString(values.get('url') ?? '');
    const command = parseTomlString(values.get('command') ?? '');
    const transport = url ? 'http' : 'stdio';
    const endpoint = url ?? command;
    const enabledValue = values.get('enabled')?.trim();
    out.push({ name, transport, ...(endpoint ? { endpoint } : {}), ...(enabledValue === 'false' ? { disabled: true } : enabledValue === 'true' ? { disabled: false } : {}) });
    index = end - 1;
  }
  return out;
}

function asObject(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(message);
  return value as Record<string, unknown>;
}

/** Read hook summaries from hooks.json text. Returned values contain configured
 * commands but no execution or trust state; callers must not call this runtime
 * application proof. Other hook types are preserved by edits but not editable
 * through this command-hook form.
 */
export function readCodexCommandHooks(text: string): CodexCommandHookInput[] {
  const root = asObject(JSON.parse(text || '{}') as unknown, 'codex-hooks-root-invalid');
  const hooks = asObject(root.hooks ?? {}, 'codex-hooks-shape-invalid');
  const out: CodexCommandHookInput[] = [];
  for (const [event, rawGroups] of Object.entries(hooks)) {
    if (!CODEX_HOOK_EVENTS.has(event) || !Array.isArray(rawGroups)) continue;
    rawGroups.forEach((rawGroup, groupIndex) => {
      if (!rawGroup || typeof rawGroup !== 'object' || Array.isArray(rawGroup)) return;
      const group = rawGroup as Record<string, unknown>;
      if (!Array.isArray(group.hooks)) return;
      group.hooks.forEach((rawHook, hookIndex) => {
        if (!rawHook || typeof rawHook !== 'object' || Array.isArray(rawHook)) return;
        const hook = rawHook as Record<string, unknown>;
        if (hook.type !== 'command' || typeof hook.command !== 'string') return;
        out.push({
          event, ...(typeof group.matcher === 'string' ? { matcher: group.matcher } : {}),
          command: hook.command, ...(typeof hook.timeout === 'number' ? { timeout: hook.timeout } : {}),
          ...(typeof hook.statusMessage === 'string' ? { statusMessage: hook.statusMessage } : {}),
          ...(typeof hook.async === 'boolean' ? { async: hook.async } : {}),
          ...(typeof hook.commandWindows === 'string' ? { commandWindows: hook.commandWindows } : {}),
          source: { event, groupIndex, hookIndex },
        });
      });
    });
  }
  return out;
}

export function listCodexHooks(text: string): { event: string; index: number; command: string; matcher?: string; timeout?: number; statusMessage?: string; async?: boolean; commandWindows?: string; source: { event: string; groupIndex: number; hookIndex: number } }[] {
  return readCodexCommandHooks(text).map((hook, index) => ({
    event: hook.event, index, command: hook.command,
    ...(hook.matcher !== undefined ? { matcher: hook.matcher } : {}),
    ...(hook.timeout !== undefined ? { timeout: hook.timeout } : {}),
    ...(hook.statusMessage !== undefined ? { statusMessage: hook.statusMessage } : {}),
    ...(hook.async !== undefined ? { async: hook.async } : {}),
    ...(hook.commandWindows !== undefined ? { commandWindows: hook.commandWindows } : {}),
    source: hook.source!,
  }));
}

/** Edit hooks.json command handlers only. MCP tool, prompt/agent, unknown event
 * fields, descriptions, matcher groups and unrelated handlers survive.
 */
export function updateCodexCommandHook(text: string, input: CodexCommandHookInput | null, source?: CodexCommandHookInput['source']): string {
  const root = asObject(JSON.parse(text || '{}') as unknown, 'codex-hooks-root-invalid');
  const hooks = asObject(root.hooks ?? {}, 'codex-hooks-shape-invalid');
  const ref = source ?? input?.source;
  if (ref) {
    if (!CODEX_HOOK_EVENTS.has(ref.event) || !Number.isInteger(ref.groupIndex) || !Number.isInteger(ref.hookIndex)) throw new Error('codex-hook-source-invalid');
    const groups = Array.isArray(hooks[ref.event]) ? [...hooks[ref.event] as unknown[]] : [];
    const group = groups[ref.groupIndex];
    if (!group || typeof group !== 'object' || Array.isArray(group)) throw new Error('codex-hook-source-missing');
    const groupCopy = { ...(group as Record<string, unknown>) };
    const handlers = Array.isArray(groupCopy.hooks) ? [...groupCopy.hooks] : [];
    if (ref.hookIndex < 0 || ref.hookIndex >= handlers.length) throw new Error('codex-hook-source-missing');
    handlers.splice(ref.hookIndex, 1);
    if (handlers.length) { groupCopy.hooks = handlers; groups[ref.groupIndex] = groupCopy; }
    else groups.splice(ref.groupIndex, 1);
    if (groups.length) hooks[ref.event] = groups; else delete hooks[ref.event];
  }
  if (input) {
    const event = input.event.trim();
    if (!CODEX_HOOK_EVENTS.has(event)) throw new Error('codex-hook-event-invalid');
    if (!input.command.trim()) throw new Error('codex-hook-command-required');
    if (input.timeout !== undefined && (!Number.isFinite(input.timeout) || input.timeout <= 0)) throw new Error('codex-hook-timeout-invalid');
    const groups = Array.isArray(hooks[event]) ? [...hooks[event] as unknown[]] : [];
    const matcher = input.matcher?.trim() ?? '';
    const groupIndex = groups.findIndex((candidate) => candidate && typeof candidate === 'object' && !Array.isArray(candidate)
      && String((candidate as Record<string, unknown>).matcher ?? '') === matcher);
    const handler = {
      type: 'command', command: input.command.trim(),
      ...(input.timeout !== undefined ? { timeout: input.timeout } : {}),
      ...(input.statusMessage?.trim() ? { statusMessage: input.statusMessage.trim() } : {}),
      ...(input.async !== undefined ? { async: input.async } : {}),
      ...(input.commandWindows?.trim() ? { commandWindows: input.commandWindows.trim() } : {}),
    };
    if (groupIndex >= 0) {
      const group = { ...(groups[groupIndex] as Record<string, unknown>) };
      group.hooks = [...(Array.isArray(group.hooks) ? group.hooks : []), handler];
      groups[groupIndex] = group;
    } else groups.push({ ...(matcher ? { matcher } : {}), hooks: [handler] });
    hooks[event] = groups;
  }
  if (Object.keys(hooks).length) root.hooks = hooks; else delete root.hooks;
  return `${JSON.stringify(root, null, 2)}\n`;
}

export const updateCodexHook = updateCodexCommandHook;

/** Set a root-level Codex config.toml primitive/list value. Complex tables and
 * multiline values are intentionally left to the raw editor.
 */
export function setCodexSetting(text: string, key: string, value: string | number | boolean | string[]): string {
  if (!/^[A-Za-z_][\w-]*$/.test(key)) throw new Error('codex-setting-key-invalid');
  const serialized = typeof value === 'string' ? tomlString(value)
    : typeof value === 'boolean' ? String(value)
      : typeof value === 'number' && Number.isFinite(value) ? String(value)
        : Array.isArray(value) ? tomlArray(value) : null;
  if (!serialized) throw new Error('codex-setting-value-unsupported');
  const lines = text ? text.split(/\r?\n/) : [];
  let insideTable = false;
  const matches: { line: string; index: number }[] = [];
  lines.forEach((line, index) => {
    if (isTableHeader(line)) insideTable = true;
    if (!insideTable && /^\s*([A-Za-z_][\w-]*)\s*=/.exec(line)?.[1] === key) matches.push({ line, index });
  });
  if (matches.length > 1) throw new Error('codex-setting-duplicate-key');
  if (matches.length) lines[matches[0].index] = `${key} = ${serialized}`;
  else {
    const firstTable = lines.findIndex(isTableHeader);
    const before = firstTable < 0 ? lines : lines.slice(0, firstTable);
    const after = firstTable < 0 ? [] : lines.slice(firstTable);
    lines.splice(0, lines.length, ...before, `${key} = ${serialized}`, ...after);
  }
  const result = lines.join('\n');
  return result.endsWith('\n') || !result ? result : `${result}\n`;
}

/** Return one non-secret root scalar or string-list setting. Nested TOML,
 * dates, inline tables and unsupported values return null for raw editing.
 */
export function readCodexSetting(text: string, key: string): string | number | boolean | string[] | null {
  if (!/^[A-Za-z_][\w-]*$/.test(key) || /(token|secret|password|credential|auth|api.?key)/i.test(key)) return null;
  let insideTable = false;
  const matches = text.split(/\r?\n/).map((line) => {
    if (isTableHeader(line)) insideTable = true;
    if (insideTable) return undefined;
    const match = line.match(/^\s*([A-Za-z_][\w-]*)\s*=\s*(.*?)\s*(?:#.*)?$/);
    return match?.[1] === key ? match[2] : undefined;
  }).filter((value): value is string => value !== undefined);
  if (matches.length !== 1) return null;
  const raw = matches[0].trim();
  const stringValue = parseTomlString(raw);
  if (stringValue !== undefined) return stringValue;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
    const number = Number(raw);
    return Number.isFinite(number) ? number : null;
  }
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const body = raw.slice(1, -1).trim();
    if (!body) return [];
    const values: string[] = [];
    const matches = body.matchAll(/\s*("(?:[^"\\]|\\.)*"|'[^']*')\s*(?:,|$)/g);
    let consumed = 0;
    for (const match of matches) {
      if (match.index !== consumed) return null;
      const value = parseTomlString(match[1]);
      if (value === undefined) return null;
      values.push(value);
      consumed += match[0].length;
    }
    return consumed === body.length ? values : null;
  }
  return null;
}

/** Change a single Codex repo plugin enable value in config.toml. This does not
 * install/update plugins and does not trust plugin hooks. Marketplace plugin
 * identity uses Codex's documented `plugin@marketplace` table key.
 */
export function updateCodexPluginEnabled(text: string, input: CodexPluginStateInput): string {
  const pluginId = validName(input.pluginId);
  const expected = `[plugins.${tomlString(pluginId)}]`;
  const lines = text ? text.split(/\r?\n/) : [];
  const header = lines.findIndex((line) => line.trim() === expected || line.trim() === `[plugins.${pluginId}]`);
  if (header < 0) {
    const result = [...lines, ...(lines.length && lines.at(-1) !== '' ? [''] : []), expected, `enabled = ${input.enabled}`].join('\n');
    return result.endsWith('\n') || !result ? result : `${result}\n`;
  }
  const end = topLevelTableStart(lines, header + 1);
  const block = lines.slice(header + 1, end);
  const enabledIndex = block.findIndex((line) => /^\s*enabled\s*=/.test(line));
  if (enabledIndex >= 0) block[enabledIndex] = `enabled = ${input.enabled}`;
  else block.push(`enabled = ${input.enabled}`);
  const result = [...lines.slice(0, header + 1), ...block, ...lines.slice(end)].join('\n');
  return result.endsWith('\n') || !result ? result : `${result}\n`;
}

/** List plugin enable settings found in config.toml. This is local config only;
 * package/cache discovery and plugin execution are outside this helper.
 */
export function listCodexPlugins(text: string): { pluginId: string; enabled: boolean | null }[] {
  const lines = text.split(/\r?\n/);
  const out: { pluginId: string; enabled: boolean | null }[] = [];
  for (let index = 0; index < lines.length; index++) {
    const match = lines[index].trim().match(/^\[\s*plugins\.(?:"((?:[^"\\]|\\.)+)"|'([^']+)'|([A-Za-z0-9_.@+-]+))\s*\]$/);
    if (!match) continue;
    const pluginId = match[1] ? JSON.parse(`"${match[1]}"`) as string : match[2] ?? match[3];
    const end = topLevelTableStart(lines, index + 1);
    const enabledLine = lines.slice(index + 1, end).find((line) => /^\s*enabled\s*=/.test(line));
    const enabledText = enabledLine?.match(/^\s*enabled\s*=\s*(true|false)\b/)?.[1];
    out.push({ pluginId, enabled: enabledText === 'true' ? true : enabledText === 'false' ? false : null });
    index = end - 1;
  }
  return out;
}
