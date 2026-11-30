# Harness Manager V0.4.0 — Multi-host Native Environment

Date: 2026-12-01 · based on `5119af5` · PR #35 remains unmerged

## Delivered

- The existing Windows Native, WSL Native, and WSL → Windows CLI wrapper targets remain. Existing CLI, tmux, authentication, and WSL settings were not changed.
- The environment manager can register a host alias already present in the Windows user's OpenSSH config, check it, select it in the existing top-bar environment menu, and remove only its Manager registry entry.
- Remote targets use a bounded one-request SSH call and a short-lived Node process on the host. No daemon, relay, terminal, CLI invocation, Hook/MCP/plugin execution, or model request was added.
- Claude Code, Codex, and OpenCode scans reuse the existing provider scanners and eight-function UI. Remote paths are shown with a host-scoped virtual prefix; Codex homes remain host-specific. Projects are stored separately per target.
- File operations use the latest scan allowlist, SHA-256 stale-write detection, format validation, same-directory backups, restore checks, and path/symlink boundary checks. Credential/session/database files are excluded. Large or unreadable files show a limited/permission state instead of a missing-file claim.
- Remote snapshots have depth, file-count, per-file, total-byte, and request-time bounds. The temporary local mirror is removed after scanning.

## Verification

- `npm test`: **93 passed, 0 failed** across 33 suites.
- `npm run build-core`, `npm run build-ui`, and `git diff --check`: passed.
- Real Mac via the existing `mac` SSH alias: Claude scan found the configured Native environment and CLI path by filesystem inspection. Codex profiles and OpenCode settings scanned without running provider CLIs.
- Packaged Electron GUI test in isolated `UAH_TEST_USERDATA`: SSH alias registration, bounded connection status, Claude/Codex/OpenCode target switching, host-scoped paths, and test metadata removal passed.
- Packaged `--smoke-gui`: exit code 0. Packaged remote-host GUI flow: exit code 0.
- Isolated remote Mac `/tmp` fixture: create, read, edit with backup, and exact restore passed; two backups were observed. The exact fixture directory was then removed. No user config files were edited.
- The packaged GUI screenshot was visually inspected from a temporary test folder. Test screenshots and isolated Manager data were removed after inspection.

The app only checks remote CLI executable paths; it does not run `--version` or start an AI. Authentication is not inferred from configuration presence. Codex `auth.json` is existence-only metadata. Provider configuration contents are handled by the same scanner/editor safeguards as local environments.

## Hosts and limits

| Host | State | Evidence |
|---|---|---|
| MainPC Windows Native | Retained | Existing local target and configuration code; no environment edits |
| MainPC WSL Native | Retained | Existing WSL target/filesystem worker; no WSL restart or configuration edit |
| MainPC WSL → Windows CLI wrapper | Retained | Existing literal wrapper-to-Windows-home mapping |
| Mac macOS Native | Verified | SSH status, three provider scans, Electron GUI target/provider flow, isolated remote file recovery |
| ASUS Ubuntu Native | Deferred | Prior bounded SSH check timed out; no retry and no remote change |

Remote Linux behavior is implemented but was not validated against an online Linux host. Current remote project registration accepts a POSIX path in the advanced project section; remote directory browsing and project discovery are not included. Full remote settings precedence/managed-policy diagnostics are explicitly unsupported. Remote MCP connection state and real AI application behavior remain unverified.

## Portable

- Windows x64 Portable: `manager/release/Harness-Manager-0.4.0-portable.exe`
- Size: 94,356,826 bytes
- SHA-256: `4D101A02B719B30DB6FB9599601A367E1FBE9159F1B45BD959B2D2A74EFF24BB`
- Existing 0.1.0–0.3.0 Portable binaries are preserved.

Unsigned personal-use candidate; SmartScreen may warn. PR #35 is not merged. This report and the WBS distinguish local verification from GitHub review state.
