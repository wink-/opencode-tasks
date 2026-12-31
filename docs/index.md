---
okf_version: "0.3"
title: "opencode-todos documentation"
description: "Knowledge bundle for opencode-todos: the Todos panel, its tools, and the decisions behind them."
---

# opencode-todos Documentation

* [Architecture](architecture.md) - The plugin, its per-session store, its three tools, and the one prompt that carries decisions back.
* [The to-do tools](tools.md) - Exact semantics of `todos_request`, `todos_status` and `todos_clear` for the agent that calls them.
* [Decisions behind the Todos panel](decisions.md) - One picker row, click acceptance, queued decisions with a stable id, and the renames (0.1.8 wording, 0.2.0 identity): what each rests on and what was rejected.

Change history is in [log.md](log.md).
