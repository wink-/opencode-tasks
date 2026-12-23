# Documentation Update Log

## 2026-12-23
* **The Tasks panel**: the plugin gained its shape. [architecture.md](architecture.md) describes the entry, the model, the panel, the per-session store and the prompt that carries decisions back; [tools.md](tools.md) gives the exact semantics of `tasks_request`, `tasks_status` and `tasks_clear`; [decisions.md](decisions.md) records why the panel has one picker row through a menu item, why nothing is accepted without a click, and why decisions go back as one queued prompt with a stable message id.
* **Tests**: the contract allowlist is generated from the OpenCode 2.6.7 declarations, the manifest is checked against that release's own `plugin.schema.json`, and a strict mock host drives the whole flow.
* **Creation**: Initialized the documentation bundle for opencode-tasks.
