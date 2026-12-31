#!/usr/bin/env bash
# Functional evaluation entry point for opencode-todos.
# Exit 0 only when every objective check passes.
#
# With OPENCODE_DTS set to an OpenCode Desktop release's packages/desktop/plugins/opencode.d.ts
# (and OPENCODE_TSC to a typescript/bin/tsc when TypeScript is not resolvable here), the GUI
# scripts are also type-checked against those declarations.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

# Windows cannot check out a path that contains ':'; OpenCode's plugin manager then retries the clone
# over SSH and fails with a misleading publickey error. Refuse to pass while such a path is tracked.
if git ls-files 2>/dev/null | grep -q ':'; then
  echo "FAIL: a tracked path contains ':' and cannot be checked out on Windows:" >&2
  git ls-files | grep ':' | sed 's/^/  /' >&2
  exit 1
fi
cd "$(dirname "$0")/.." || exit 1

fail=0
run() {
  local name="$1"
  shift
  echo "== $name"
  if "$@"; then
    echo "PASS: $name"
  else
    echo "FAIL: $name" >&2
    fail=1
  fi
}

# The suites: contract, package and manifest, model, and the plugin in a strict mock host.
label="scripts/test.sh (the four suites)"
if [[ -n "${OPENCODE_DTS:-}" ]]; then label="scripts/test.sh (the four suites, and the type-check)"; fi
run "$label" bash scripts/test.sh

# The scripts are executable and pass shellcheck where it is installed.
run "scripts are executable" bash -c '[[ -x scripts/test.sh && -x scripts/lab.sh && -x eval/evaluate.sh ]]'
if command -v shellcheck >/dev/null 2>&1; then
  run "shellcheck scripts/test.sh scripts/lab.sh" shellcheck scripts/test.sh scripts/lab.sh
fi

if [[ "$fail" -eq 0 ]]; then
  echo "PASS: objective evaluation"
else
  echo "FAIL: objective evaluation" >&2
fi
exit "$fail"
