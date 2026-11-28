#!/bin/sh
set -eu
TARGET_HOME="${HOME:-$1}"
HARNESS_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
LINE="@$HARNESS_DIR/bootstrap.md"
remove_line() {
  file="$1"
  if [ ! -f "$file" ]; then echo "missing $file"; return; fi
  if ! grep -Fxq "$LINE" "$file"; then echo "not-present $file"; return; fi
  # Strip only the import line; user additions are preserved.
  # Backups remain as safety copies and are never auto-restored over user edits.
  grep -Fxv "$LINE" "$file" > "$file.tmp" && mv "$file.tmp" "$file"
  echo "removed-line-kept-rest $file"
}
remove_line "$TARGET_HOME/.claude/CLAUDE.md"
remove_line "$TARGET_HOME/.codex/AGENTS.md"
remove_line "$TARGET_HOME/.config/opencode/AGENTS.md"
