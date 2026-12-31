---
type: System
title: "opencode-todos architecture"
description: "How the Todos panel is put together: one GUI plugin, its per-session store, three MCP tools, and one queued prompt that carries decisions back."
tags: [architecture]
status: draft
---

# Overview

`opencode-todos` is a GUI plugin for native OpenCode Desktop (plugin contract 1.22). It has no
server, TUI or web part. An agent submits a to-do list through a tool; the list appears in a
**Todos** tab of the session's side region; the user accepts or rejects each to-do by click; the
decisions go back to the agent as one queued prompt. (Named "Tasks" before 0.1.8; the id, tool
names, store and tag carried the `tasks` name until 0.2.0; see [decisions](decisions.md).)

```text
agent ──todos_request──▶ rune MCP server ──▶ gui/init.js ──▶ Store.SessionValue("todos")
                                                   │                 (per session)
                                                   ├──▶ Layout.OpenPanel("todos")
                                                   ▼
user ──Accept / Reject──▶ gui/panel.js ──▶ decide() ──▶ Server.RequestAsync POST /api/session/{id}/prompt
                                                   (delivery: queue, stable message id) ──▶ agent
```

# Components

| Component | Responsibility | Location |
| --- | --- | --- |
| Entry | Registers the panel, its picker row, the composer pill, the command and the three tools; sends decisions; raises the notification | `gui/init.js` |
| Model | Pure functions: validation, upsert, decisions, batches, the message and its id | `gui/model.js` |
| Panel | Draws the tab: the items (closed at one line of title and two of detail, or opened wide by a click on their text), their buttons, and the footer while a decision waits | `gui/panel.js` |
| Manifest | id, name, version, the contract, the `server-write` capability, the session store | `gui/plugin.toml` |
| Harness | A strict mock host that admits only what the release's declarations define | `tests/contract.mjs`, `tests/test-gui.mjs` |
| Allowlist | Member names and literal unions of the release's declarations, generated | `tests/contracts/opencode-plugin-contract.v2.6.7.json` |

# Interfaces and data flow

- **Storage.** One value per session, `Store.SessionValue("todos", { items: [], outbox: null })`,
  declared in the manifest. An item is plain JSON:
  `{ id, title, detail?, status, sent, createdAt, updatedAt, decidedAt? }`. The `outbox` is the
  batch of decisions on its way to the server and not yet acknowledged: its message, its id, and
  the decision each of its to-dos had when it was sent. The store is kept by Desktop; nothing is
  written to the server until a decision is sent. A batch outlives the list: cleared or not, the
  panel offers to send it until the server has it. Nor can a list change lose a decision: before
  `todos_clear` or a `replace: true` takes a decided task out, every decision not yet sent is made
  the waiting batch when none waits, and when one waits a to-do decided since it was made stays
  listed (`release` in the model). The store was named `tasks` before 0.2.0; per-session state
  stored under the old name is intentionally not migrated.
- **Tools.** `todos_request`, `todos_status` and `todos_clear` run on the client `rune` MCP
  server. Their session is `context.targetSessionId || context.sessionId`: a subagent's call lands
  in the session it works for. See [tools](tools.md).
- **Decisions.** A click changes the store. When the last pending item is decided, the plugin
  makes a batch of every decision not yet sent, writes it to the store with its message and its
  id, and posts one prompt to the session: `{ id, text, delivery: "queue" }`. The batch stays in
  the store until the server acknowledges it: a retry resends that same message under that same
  id, and the server answers a repeat with a Conflict instead of a second message. Decisions made
  meanwhile wait for the next batch. The acknowledgement marks `sent` only a to-do that still holds
  the decision the batch carried. See [decisions](decisions.md).
- **Refreshing.** Every store change and every send outcome fires the plugin's signal; the tab's
  render is memoized on that signal's version and the store's, as is the tab title.
  Which to-dos are opened wide is kept in the entry, per session and to-do, for the life of the
  window, and fires the same signal; it is not in the store, so nothing of it reaches another
  window or the agent. The text column alone takes the press, as a focusable button with a label
  and a tooltip; Accept and Reject are its siblings. Each to-do shows the time it was added,
  `Added <time>`, through the host's `I18n` service (`I18n.Date(ms, "monthDayTime")`); a to-do
  stored without a time shows none. The picker row's contribution is replaced when the routed
  session's pending count changes, so its title reads `Todos (N)`, or `Todos` at zero.
- **Attention.** A composer pill (`AddComposerPill`) answers `null` unless the session has pending
  to-dos; then it shows `N todos for you`, and a click opens the tab. It reads the store, so it
  changes with every request, decision and clear, in any window. A request that stores a new
  pending to-do raises one notification (`Notifications.Notify`): title, the count of pending to-dos,
  the session and its server so that a click opens the session, and an `id` naming the session and
  the to-dos added, which lets the host drop a repeat. Nothing else notifies. See
  [decisions](decisions.md).

# Boundaries

- Native Desktop only. OpenCode Web ignores external GUI packages, and a window attached to a
  remote server loads GUI plugins from its own machine, never from that server.
- A tool call must answer in 30 seconds, so `todos_request` returns as soon as the list is stored.
  Nothing waits for a click.
- The plugin writes to the server only through the prompt route, under the `server-write`
  capability, and only when the user decides.

# Verification

- 2026-12-23: first live pass on a Windows OpenCode Desktop (plugin host contract 1.23) verified the
  picker row, the submitted list, Accept and Reject clicks, the queued decision messages and
  `todos_clear`. See `README.md` § Verification.
- 2026-12-24: second live pass (v0.1.2) saw the composer pill above the composer and the tab title
  `Tasks (2)`.
- Verified only in the mock host so far: the notification's live display, the `Tasks (N)` picker
  label of 0.1.3 (now `Todos (N)`), the empty state, restart persistence, the early Send decisions
  footer, the send-failure retry, and the footer that offers an unsent decision after a clear or a
  replace (0.1.7). The 0.1.8 rename to Todos — titles, pill, notification, `/todo`, the
  `Todos decisions:` message — is exercised by the mock host and awaits its own live pass.

# Open questions

- Whether a panel's content scrolls by itself when many items are shown: the list is a scrollable
  column, and that is as far as the declarations say.
