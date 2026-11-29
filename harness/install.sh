#!/bin/sh
set -eu
HARNESS_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
BOOTSTRAP="$HARNESS_DIR/bootstrap.md"
MODE=""; TARGET_HOME=""; PROJECT_DIR=""
while [ $# -gt 0 ]; do case "$1" in
  --target-home) TARGET_HOME="$2"; MODE="home"; shift 2;;
  --project-dir) PROJECT_DIR="$2"; MODE="project"; shift 2;;
  *) echo "usage: install.sh (--project-dir DIR | --target-home DIR)" >&2; exit 1;;
esac; done
if [ ! -f "$BOOTSTRAP" ]; then echo "bootstrap not found: $BOOTSTRAP" >&2; exit 1; fi
VERSION="$(grep -m1 '^UAH-BOOTSTRAP-VERSION:' "$BOOTSTRAP" | sed 's/^UAH-BOOTSTRAP-VERSION:[[:space:]]*//')"
if [ -z "$VERSION" ]; then echo "bootstrap version marker missing" >&2; exit 1; fi
add_line() {
  file="$1"; line="$2"
  if [ ! -f "$file" ]; then mkdir -p "$(dirname "$file")"; printf '%s\n' "$line" > "$file"; echo "created $file"; return; fi
  if grep -Fq "$line" "$file"; then echo "already-present $file"; return; fi
  cp "$file" "$file.uah-backup-$(date +%Y%m%d%H%M%S)"
  printf '\n%s\n' "$line" >> "$file"
  echo "appended $file"
}
if [ "$MODE" = "project" ]; then
  PROJ="$(cd -- "$PROJECT_DIR" && pwd)"
  UAH="$PROJ/.uah"
  mkdir -p "$UAH/tools" "$UAH/memory/records"
  cp "$BOOTSTRAP" "$UAH/bootstrap.md"
  cp "$HARNESS_DIR/tools/search-memory.mjs" "$UAH/tools/search-memory.mjs"
  cp "$HARNESS_DIR/memory/_index.json" "$UAH/memory/_index.json"
  cp "$HARNESS_DIR/memory/README.md" "$UAH/memory/README.md"
  cp "$HARNESS_DIR/memory/records/"* "$UAH/memory/records/" 2>/dev/null || true
  printf '{"version":"%s","source":"%s","at":"%s"}\n' "$VERSION" "$HARNESS_DIR" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$UAH/version.json"
  LINE="@.uah/bootstrap.md"
  TRIGGER="작업 시작 시 .uah/bootstrap.md의 기억 활용 규약을 먼저 따른다."
  add_line "$PROJ/AGENTS.md" "$LINE"
  add_line "$PROJ/AGENTS.md" "$TRIGGER"
  add_line "$PROJ/CLAUDE.md" "$LINE"
  add_line "$PROJ/CLAUDE.md" "$TRIGGER"
  printf '{"mode":"project","project":"%s","version":"%s"}\n' "$PROJ" "$VERSION" > "$UAH/install.json"
  echo "bundle: $UAH (version $VERSION)"
elif [ "$MODE" = "home" ]; then
  add_line "$TARGET_HOME/.claude/CLAUDE.md" "@$BOOTSTRAP"
  add_line "$TARGET_HOME/.codex/AGENTS.md" "@$BOOTSTRAP"
  add_line "$TARGET_HOME/.config/opencode/AGENTS.md" "@$BOOTSTRAP"
else
  echo "specify --project-dir (recommended, isolated) or --target-home" >&2; exit 1
fi
