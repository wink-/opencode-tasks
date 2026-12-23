#!/usr/bin/env bash
# Prepares the plugin for a Desktop machine: a folder holding exactly what Desktop reads, and
# the SHA-256 of each file to compare with the copy there. The GUI half cannot run on this host
# (no Desktop binary), so this is the disposable environment it can offer.
#
#   scripts/lab.sh [destination]      default: $TMPDIR/opencode/plugins/opencode-tasks
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1

dest="${1:-${TMPDIR:-/tmp}/opencode/plugins/opencode-tasks}"
mkdir -p "$dest"
# Only the four files of the plugin are written; nothing else in the folder is touched.
cp gui/plugin.toml gui/init.js gui/model.js gui/panel.js "$dest"/

echo "staged in $dest:"
(cd "$dest" && sha256sum plugin.toml init.js model.js panel.js)
cat <<EOF

On the Desktop machine, the folder is <data>/plugins/opencode-tasks:
  Windows   %APPDATA%\\rune-opencode\\plugins\\opencode-tasks\\
  macOS     ~/Library/Application Support/rune-opencode/plugins/opencode-tasks/
Then restart Desktop and choose Enable when it asks (the plugin requests server-write).
For one launch without installing: opencode-desktop --plugin-dir $dest
EOF
