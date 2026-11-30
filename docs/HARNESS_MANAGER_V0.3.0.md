# Harness Manager V0.3.0 — Native Harness Management

Date: 2026-11-30 · PR #35 · Windows x64 personal Portable candidate

## Implemented

The existing compact eight-function UI and guarded scan/edit/backup/restore pipeline remain in place.

- **Codex:** dedicated MCP configuration editor for `config.toml`; command Hooks from `hooks.json`; plugin enable state; structured root scalar settings. MCP and Hooks are configuration-only; nothing is connected or run.
- **OpenCode:** MCP entries in `mcp.servers` (including the official `disabled` flag), plugin references with enable/disable/removal, Agent roles as provider-native Markdown, and common structured JSON/JSONC settings. A JSONC-preserving update path keeps comments and unrelated config. Hook definitions are plugin code behavior; there is no separate declarative Hook manager here.
- **Claude Code:** memory topic Markdown body display, project association based on exact slug match, edit, backup-first removal, and restore. The provider-maintained `MEMORY.md` index cannot be removed. Codex's internal SQLite memory remains discovery-only/read-only.
- **Safety:** settings inspection is static. No MCP connection, plugin install, Hook execution, CLI invocation, or model call is part of these UI flows. Existing hash checks and backups protect writes. A deleted Claude memory topic is restorable only under a previously discovered Memory directory, with `MEMORY.md` excluded from creation/deletion.

Provider-specific semantics follow official documentation: [Codex Hooks](https://developers.openai.com/codex/hooks), [OpenCode Agents](https://opencode.ai/docs/agents/), [OpenCode MCP servers](https://opencode.ai/docs/mcp-servers/), and [OpenCode Plugins](https://opencode.ai/docs/plugins). OpenCode agent IDs come from filenames; MCP servers use `disabled`; plugin package behavior is not executed by Manager.

## Verification

- `npm test`: 88 passed, 0 failed (33 suites).
- `npm run build`: passed.
- Hidden-window Electron GUI fixtures, using isolated synthetic settings:
  - Codex: MCP create/edit/remove; command Hook create/edit/remove; custom Agent and structured model setting.
  - OpenCode: project MCP create/edit/remove with JSONC comment preservation; plugin reference create/remove; Agent role create/edit/delete/restore.
  - Claude Memory: topic body read; edit with backup; delete; latest backup restore. The successful final screenshot is `manager/artifacts/v0.3.0/memory-1/memory-restored.png`.
- A restore-policy gap found during the Claude Memory GUI flow was fixed and regression-tested.
- Portable packaged-app `--smoke-gui`: exit code 0.

All GUI changes used fixtures in isolated directories. Real user configuration and authentication data were not modified or read for content. CLI, MCP transports, Hooks, plugin packages, and model calls were not executed. No remote OS validation was performed.

## Portable

`manager/release/Harness-Manager-0.3.0-portable.exe` — Windows x64, 94,351,754 bytes, SHA-256 `D29DEE81E72B53ACE0051C7138DC441C63F3FAD923E24D4D09012AD34F2B1421`. Packaged `--smoke-gui` exited 0. Unsigned, so Windows may show the usual publisher prompt. Existing 0.1.0, 0.2.0, and 0.2.1 files are preserved.

## Remaining

Real provider behavior after settings are consumed, macOS/Linux GUI, remote environments, OpenCode plugin-code Hook lifecycle, cross-provider conflict diagnostics, sharing, and orchestration lineage remain incomplete or unverified. This is a personal V0.3.0 candidate, not a public release.
