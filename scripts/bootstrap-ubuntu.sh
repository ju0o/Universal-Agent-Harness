#!/usr/bin/env bash
set -euo pipefail
test "${WSL_DISTRO_NAME:-}" = UAH-Ubuntu-24.04 || { echo 'Only the dedicated UAH WSL distribution is authorized.' >&2; exit 1; }
test "$(id -u)" = 0 || { echo 'Run only as root in the NEW UAH Ubuntu distribution.' >&2; exit 1; }
. /etc/os-release
test "$ID" = ubuntu && test "$VERSION_ID" = 24.04
if ! id uah >/dev/null 2>&1; then useradd --create-home --shell /bin/bash uah; fi
# No passwordless sudo and no agent-root execution. WSL -u root is the explicit administration channel.
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends bash bash-completion ca-certificates build-essential git curl jq ripgrep python3 python3-venv python3-pip openssh-client tmux sqlite3 libsqlite3-dev unzip xz-utils file procps psmisc gh bubblewrap libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libatspi2.0-0 libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxrandr2 libgbm1 libdrm2 libpango-1.0-0 libcairo2 libasound2t64 fonts-liberation
install -d -m 0755 /opt/uah
if test -f /opt/uah/bootstrap-owner; then grep -qx 'UAH-CLI-ENV-20261127' /opt/uah/bootstrap-owner; else printf '%s\n' 'UAH-CLI-ENV-20261127' > /opt/uah/bootstrap-owner; fi
printf '%s\n' 'Ubuntu base tools installed. Run user toolchain setup next.'
