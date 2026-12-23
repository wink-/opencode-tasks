# Documentation Update Log

## 2026-12-23
* **The Tasks panel**: the plugin gained its shape. [architecture.md](architecture.md) describes the entry, the model, the panel, the per-session store and the prompt that carries decisions back; [tools.md](tools.md) gives the exact semantics of `tasks_request`, `tasks_status` and `tasks_clear`; [decisions.md](decisions.md) records why the panel has one picker row through a menu item, why nothing is accepted without a click, and why decisions go back as one queued prompt with a stable message id.
* **Decisions in batches**: after the first review, a batch of decisions is written to the store, with its message and its id, before it leaves, and kept until the server acknowledges it; a retry resends that message, later decisions go in the next batch, and an acknowledgement is matched to the decision it carried. See the second section of [decisions.md](decisions.md).
* **A batch outlives the list**: after the second review, the footer stays over the empty state while a batch is unacknowledged, so decisions that did not get through can still be sent after the agent clears the list.
* **Tests**: the contract allowlist is generated from the OpenCode 2.6.7 declarations, the manifest is checked against that release's own `plugin.schema.json`, and a strict mock host drives the whole flow.
* **Creation**: Initialized the documentation bundle for opencode-tasks.
