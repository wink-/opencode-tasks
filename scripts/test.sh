#!/usr/bin/env bash
# The automated tests, with Node: the contract allowlist and its generator, the package and the
# manifest against the release's schema, the model, and the plugin in a strict mock host.
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1

command -v node >/dev/null 2>&1 || { echo "FAIL: node is not on PATH (Node 24 or later)" >&2; exit 1; }

node tests/test-contract.mjs
node tests/test-package.mjs
node tests/test-model.mjs
node tests/test-gui.mjs

# The full check against the release's real declarations, when they are at hand:
#   curl -fsSL -o /tmp/opencode/opencode.d.ts \
#     https://raw.githubusercontent.com/anomalyco/opencode/v2.6.7/packages/desktop/plugins/opencode.d.ts
if [[ -n "${OPENCODE_DTS:-}" ]]; then
  if [[ -f "$OPENCODE_DTS" ]]; then
    node tests/typecheck-gui.mjs --dts "$OPENCODE_DTS" ${OPENCODE_TSC:+--tsc "$OPENCODE_TSC"}
  else
    echo "FAIL: OPENCODE_DTS is set but $OPENCODE_DTS is not a file" >&2
    exit 1
  fi
fi
