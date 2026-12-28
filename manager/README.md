# Harness Manager

Local desktop app for inspecting and managing personal AI harness setup (instructions, skills, rules, tool connections).

- Korean/English UI: [README.ko.md](README.ko.md)

## Features
- Agent/environment discovery (Windows first)
- Harness status (instructions/skills/rules/tool connections)
- Korean/English UI toggle
- Update check/download via GitHub Releases (SHA256 verification)

## Run
```powershell
npm install --no-audit --no-fund
npm run build
npm start
```

## Build Windows portable
```powershell
npm run dist:win:portable
```

## Privacy
- Reads local config files to display status.
- Attempts to mask sensitive values.
- Stores user settings locally.

## Limitations
- macOS/Linux compatibility preserved but may not be runtime-verified in this release.
- No orchestration engine / no automatic model delivery.
