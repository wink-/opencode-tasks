---
type: System
title: "opencode-tasks architecture"
description: "How the Tasks panel is put together: one GUI plugin, its per-session store, three MCP tools, and one queued prompt that carries decisions back."
tags: [architecture]
status: draft
---

# Overview

`opencode-tasks` is a GUI plugin for native OpenCode Desktop (plugin contract 1.22). It has no
server, TUI or web part. An agent submits a task list through a tool; the list appears in a
**Tasks** tab of the session's side region; the user accepts or rejects each task by click; the
decisions go back to the agent as one queued prompt.

```text
agent ──tasks_request──▶ rune MCP server ──▶ gui/init.js ──▶ Store.SessionValue("tasks")
                                                   │                 (per session)
                                                   ├──▶ Layout.OpenPanel("tasks")
                                                   ▼
user ──Accept / Reject──▶ gui/panel.js ──▶ decide() ──▶ Server.RequestAsync POST /api/session/{id}/prompt
                                                   (delivery: queue, stable message id) ──▶ agent
```

# Components

| Component | Responsibility | Location |
| --- | --- | --- |
| Entry | Registers the panel, its picker row, the command and the three tools; sends decisions | `gui/init.js` |
| Model | Pure functions: validation, upsert, decisions, batches, the message and its id | `gui/model.js` |
| Panel | Draws the tab: the items, their buttons, and the footer while a decision waits | `gui/panel.js` |
| Manifest | id, name, version, the contract, the `server-write` capability, the session store | `gui/plugin.toml` |
| Harness | A strict mock host that admits only what the release's declarations define | `tests/contract.mjs`, `tests/test-gui.mjs` |
| Allowlist | Member names and literal unions of the release's declarations, generated | `tests/contracts/opencode-plugin-contract.v2.6.7.json` |

# Interfaces and data flow

- **Storage.** One value per session, `Store.SessionValue("tasks", { items: [] })`, declared in
  the manifest. An item is plain JSON: `{ id, title, detail?, status, sent, createdAt, updatedAt }`.
  The store is kept by Desktop; nothing is written to the server until a decision is sent.
- **Tools.** `tasks_request`, `tasks_status` and `tasks_clear` run on the client `rune` MCP
  server. Their session is `context.targetSessionId || context.sessionId`: a subagent's call lands
  in the session it works for. See [tools](tools.md).
- **Decisions.** A click changes the store. When the last pending item is decided, the plugin posts
  one prompt to the session: `{ id, text, delivery: "queue" }`. The id is stable for the batch, so
  a retry is answered with a Conflict instead of a second message. On success the batch's items
  are marked `sent`. See [decisions](decisions.md).
- **Refreshing.** Every store change and every send outcome fires the plugin's signal; the tab's
  render is memoized on that signal's version and the store's, as is the tab title.

# Boundaries

- Native Desktop only. OpenCode Web ignores external GUI packages, and a window attached to a
  remote server loads GUI plugins from its own machine, never from that server.
- A tool call must answer in 30 seconds, so `tasks_request` returns as soon as the list is stored.
  Nothing waits for a click.
- The plugin writes to the server only through the prompt route, under the `server-write`
  capability, and only when the user decides.

# Open questions

- The look of the tab and of the picker row on a real Desktop: not verified on this host, which
  has no Desktop binary. Rob's test is the first render.
- Whether a panel's content scrolls by itself when many items are shown: the list is a scrollable
  column, and that is as far as the declarations say.
