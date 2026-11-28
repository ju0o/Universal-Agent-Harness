#!/bin/sh
set -eu
TARGET_HOME="${HOME:-$1}"
HARNESS_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
LINE="@$HARNESS_DIR/bootstrap.md"
remove_line() {
  file="$1"
  if [ ! -f "$file" ]; then echo "missing $file"; return; fi
  if ! grep -Fq "$LINE" "$file"; then echo "not-present $file"; return; fi
  backup="$(ls -1 "$file.uah-backup-"* 2>/dev/null | sort -r | head -n 1 || true)"
  if [ -n "$backup" ]; then cp "$backup" "$file"; echo "restored-from-backup $file"; return; fi
  grep -Fv "$LINE" "$file" > "$file.tmp" && mv "$file.tmp" "$file"
  echo "removed $file"
}
remove_line "$TARGET_HOME/.claude/CLAUDE.md"
remove_line "$TARGET_HOME/.codex/AGENTS.md"
remove_line "$TARGET_HOME/.config/opencode/AGENTS.md"
