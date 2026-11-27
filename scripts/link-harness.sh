#!/usr/bin/env bash
set -euo pipefail
root="$(cd "${1:?Provide the owned Linux Harness checkout}" && pwd -P)"
base="$HOME/.local/share/uah"
grep -qx UAH-CLI-ENV-20261127 "$base/.uah-environment-owner"
test -f "$root/dist/runtime/cli.js"
target="$base/bin/harness"
if test -e "$target"; then grep -q '^# UAH-CLI-ENV-20261127$' "$target"; fi
test ! -L "$target"
printf '#!/usr/bin/env bash\n# UAH-CLI-ENV-20261127\nset -euo pipefail\n. %q\nexec node %q "$@"\n' "$base/env.sh" "$root/dist/runtime/cli.js" > "$target"
chmod 700 "$target"
printf 'Harness ready: source %q; harness help\n' "$base/env.sh"
