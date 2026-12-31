# Evaluation Criteria — opencode-todos

## Objective gate

Passing `eval/evaluate.sh` (exit 0) is required for promotion. It runs `scripts/test.sh`: the
contract allowlist and its generator, the package layout with `plugin.toml` against the release's
own schema, the model, and the plugin in a strict mock host (registration, empty state, a request,
accept and reject, the automatic send, the early send, the double-send guard, failure and retry
with the same message id, a Conflict, a missing session, a remote server, a subagent's call, the
other two tools, refusals, the command and the menu item, a second window, the composer pill, the
notification and its quiet cases, click-to-expand and fold, to-do times, a lost answer with a later
decision, a restart with a batch outstanding, a batch that outlives its list, and a clear or a
replace that leaves an unsent decision sendable). With `OPENCODE_DTS`
set, it also type-checks the scripts against the release's declarations. Record the result under
`eval/results/` and in the registry via `lab eval`.

## Judgment rubric

Score each applicable criterion from 0 (poor) to 2 (strong). Record the verdict
and rationale on the promotion PR or in `docs/`.

| Criterion | Weight | Score (0-2) | Notes |
| --- | --- | --- | --- |
| Clarity of purpose and scope | 1 | | The README says in its first lines what the panel is for and that every to-do needs a click. |
| Correctness and reliability | 2 | | A decision reaches the agent exactly once; a refused or failed call changes nothing; the strict harness and the mutation check are the evidence. |
| Usability / design quality | 1 | | Judged on a real Desktop only: the tab's list, the picker row with its count, the empty state, the footer. |
| Maintainability and docs | 1 | | The model is pure and tested apart from the view; `docs/` explains the tools and the decisions. |
| Deployment and rollback readiness | 2 | | Four files to copy, hashes to compare, and removing the folder is the rollback. |

## Verdict

- [ ] Pass — ready to promote
- [ ] Needs work — return to `lab`

Reviewer:
Date:
Evidence links:
