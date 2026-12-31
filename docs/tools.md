---
type: Reference
title: "The to-do tools"
description: "Exact semantics of todos_request, todos_status and todos_clear for the agent that calls them."
tags: [tools, mcp]
status: draft
---

# The to-do tools

Three tools on Desktop's client `rune` MCP server. The names follow the plugin's new name since
0.2.0 (the `todos_` prefix, like the plugin id `opencode-todos`), while the panel they fill and
the list they manage are the session's Todos: the user's to-dos, submitted by an agent for explicit
click acceptance. A profile or script that still calls the pre-0.2.0 `tasks_` names must update
them; per-session data stored under the old names is not migrated. Each call is scoped to the session it works
for: the open or routed session of the window handling the call (`targetSessionId`), and failing
that the calling session (`sessionId`). A subagent's call therefore lands in the session it is
working for.

A call must answer within 30 seconds. None of these waits for the user.

## `todos_request`

Shows a to-do list in the session's Todos panel and returns at once.

| Argument | Meaning |
| --- | --- |
| `items` | 1 to 20 to-dos, in order. Each is `{ id?, title, detail? }`. |
| `items[].id` | A slug of at most 64 characters: a letter or digit, then lowercase letters, digits, `_` or `-`. Omit it to get one from the title. |
| `items[].title` | Required, 1 to 200 characters, one line: whitespace is collapsed. |
| `items[].detail` | Optional, at most 1000 characters. Leave it out to keep what a stored to-do has; a blank one removes it. |
| `replace` | `true` removes every stored to-do this call does not name. Default `false`. A decision on one of them that has not reached the agent waits in the panel's footer to be sent; see [How decisions come back](#how-decisions-come-back). |

What happens to each item:

- A **new id** becomes a new pending to-do, appended after the stored ones.
- A **stored id** keeps its decision, its `sent` flag and its creation time, and takes the call's
  title, and its detail when the call gives one.
- An item **without an id** gets one from its title. A generated id is never the id of a stored
  to-do, or of another item of the call: it is suffixed `-2`, `-3`, and so on.

At most 50 to-dos are stored at once; a call that would exceed that is refused with the count and
the two ways out (`replace: true`, or `todos_clear`).

A refused call changes nothing and opens nothing. It throws, naming the item and the rule:
an empty list, a blank or over-long title, an id that is not a slug, an id named twice, an
unknown field.

Returns `{ sessionId, state, added, updated, removed, items, counts }`: the ids added and the
ids updated, a count removed, the to-dos as [`todos_status`](#todos_status) lists them, and
`state: "pending"` while any to-do awaits a decision.

The panel opens for the session.

## `todos_status`

Reads, and changes nothing. Returns `{ sessionId, items, counts }`, each item
`{ id, title, detail?, status, sent }` with `status` one of `pending`, `accepted`, `rejected`, and
`counts` as `{ total, pending, accepted, rejected, unsent }`. `unsent` counts decided to-dos whose
decision has not reached the agent yet. The counts describe the listed to-dos: a decision waiting
in the panel's footer for a to-do that has left the list is not among them.

## `todos_clear`

Empties the panel. With `resolvedOnly: true`, only the to-dos already accepted or rejected go and
the pending ones stay; by default all go. Returns `{ sessionId, removed, counts }`.

Use it once the agent has read the decisions: decided to-dos stay listed, marked sent, until then.

A clear removes to-dos, never a decision the agent has not received. When no batch is waiting, every
decision not yet sent becomes the waiting batch, and the panel's footer offers it over whatever is
left of the list, the empty state included; the call itself sends nothing. When a batch is already
waiting, a to-do decided since it was made stays listed, for its decision goes in the batch after
that one; such a to-do is not counted in `removed`. The documented flow, clearing what
`todos_status` reports as sent, is unchanged by this.

## How decisions come back

The user clicks **Accept** or **Reject** on each to-do; nothing is accepted by default and there is
no "accept all". When the last pending to-do is decided, the plugin sends one message to the
session, queued behind the work in progress:

```text
Todos decisions: Accepted: fix-login Fix the login; add-tests Add tests. Rejected: rewrite Rewrite everything.
```

Every to-do appears by id and title, accepted first, with no other content. While some to-dos are
still pending, the panel's **Send N decisions** button sends the decided ones early. The message is
an ordinary user prompt with `delivery: "queue"`, so the agent sees it when it finishes its
current turn.

Decisions go in batches, in order. A batch is one message, and if the server has not acknowledged
it the panel offers to send it again as the same message, even after `todos_clear` has emptied
the list; a decision made after it goes in the next one. So the agent may receive two short messages rather than one, and never the same
decision twice. `todos_status` shows which decisions have been sent. No list change loses a
decision either: `todos_clear` and `replace: true` leave one that has not reached the agent
sendable from the footer, as [above](#todos_clear).
