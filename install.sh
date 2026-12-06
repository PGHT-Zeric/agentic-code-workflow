#!/bin/sh
# Installs aca from this folder (macOS, Linux, WSL, Git Bash).
# It only checks that Node.js exists, then runs `aca install`, which shows a plan and asks first.
# Pass options through: sh install.sh --hooks --agents cursor,codex   (see `aca install --help`)
set -eu

here=$(cd "$(dirname "$0")" && pwd)

if ! command -v node >/dev/null 2>&1; then
  echo "aca needs Node.js 20.19 or newer, and it was not found." >&2
  echo "Install it from https://nodejs.org or with your package manager (brew install node, nvm install --lts)," >&2
  echo "then run this again." >&2
  exit 1
fi

exec node "$here/bin/aca.mjs" install "$@"
