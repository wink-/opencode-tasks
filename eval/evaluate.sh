#!/usr/bin/env bash
# Functional evaluation entry point for opencode-tasks.
# Exit 0 only when every objective check passes.
set -uo pipefail
cd "$(dirname "$0")/.."

fail=0

if [[ -f scripts/test.sh ]]; then
  if ! bash scripts/test.sh; then
    echo "FAIL: scripts/test.sh" >&2
    fail=1
  fi
else
  echo "FAIL: scripts/test.sh is missing" >&2
  fail=1
fi

# Add any additional objective checks here (lint, build, smoke tests, limits).

if [[ "$fail" -eq 0 ]]; then
  echo "PASS: objective evaluation"
else
  echo "FAIL: objective evaluation" >&2
fi
exit "$fail"
