#!/bin/sh
set -eu
HARNESS_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
HOME_LINE="@$HARNESS_DIR/bootstrap.md"
PROJ_LINE="@.uah/bootstrap.md"
MODE=""; TARGET_HOME=""; PROJECT_DIR=""
while [ $# -gt 0 ]; do case "$1" in
  --target-home) TARGET_HOME="$2"; MODE="home"; shift 2;;
  --project-dir) PROJECT_DIR="$2"; MODE="project"; shift 2;;
  *) echo "usage: uninstall.sh (--project-dir DIR | --target-home DIR)" >&2; exit 1;;
esac; done
remove_line() {
  file="$1"; line="$2"
  if [ ! -f "$file" ]; then echo "missing $file"; return; fi
  if ! grep -Fxq "$line" "$file"; then echo "not-present $file"; return; fi
  grep -Fxv "$line" "$file" > "$file.tmp" && mv "$file.tmp" "$file"
  echo "removed-line-kept-rest $file"
}
if [ "$MODE" = "project" ]; then
  PROJ="$(cd -- "$PROJECT_DIR" && pwd)"
  PROJ_LINE="@.uah/bootstrap.md"
  TRIGGER="작업 시작 시 .uah/bootstrap.md의 기억 활용 규약을 먼저 따른다."
  remove_line "$PROJ/AGENTS.md" "$PROJ_LINE"
  remove_line "$PROJ/AGENTS.md" "$TRIGGER"
  remove_line "$PROJ/CLAUDE.md" "$PROJ_LINE"
  remove_line "$PROJ/CLAUDE.md" "$TRIGGER"
  UAH="$PROJ/.uah"
  if [ -f "$UAH/install.json" ]; then
    changed=""
    for pair in "bootstrap.md:bootstrap.md" "tools/search-memory.mjs:tools/search-memory.mjs" "memory/_index.json:memory/_index.json"; do
      dst_f="${pair%%:*}"; src_f="${pair##*:}"
      if [ -f "$UAH/$dst_f" ] && [ -f "$HARNESS_DIR/$src_f" ] && ! cmp -s "$UAH/$dst_f" "$HARNESS_DIR/$src_f"; then changed="$changed $dst_f"; fi
    done
    if [ -z "$changed" ]; then rm -rf "$UAH"; echo "bundle removed: $UAH";
    else echo "bundle kept (user/agent modified):$changed"; fi
  else
    echo "no receipt; entry lines stripped, bundle left in place: $UAH"
  fi
elif [ "$MODE" = "home" ]; then
  remove_line "$TARGET_HOME/.claude/CLAUDE.md" "$HOME_LINE"
  remove_line "$TARGET_HOME/.codex/AGENTS.md" "$HOME_LINE"
  remove_line "$TARGET_HOME/.config/opencode/AGENTS.md" "$HOME_LINE"
else
  echo "specify --project-dir or --target-home" >&2; exit 1
fi
