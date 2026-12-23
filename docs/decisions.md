---
type: Decision
title: "Decisions behind the Tasks panel"
description: "The choices the design rests on, with what they follow from and what was rejected."
tags: [decisions]
status: draft
---

# Decisions behind the Tasks panel

## One picker row, through a menu item

**Decision.** The panel registers with `launcher: false` and one `session.panel` menu item carries
its picker row, its opened state and its count.

**Why.** The host builds the side panel's picker from two lists: every panel whose `launcher` is
not `false`, and the plugin's `session.panel` menu items, with nothing that merges them. A
`launcher: true` panel beside a menu item would be listed twice. The built-in Review panel does it
this way, and it is the row the picker shows beside Browser, Terminal, Open file and Media.

**Cost.** The New tab view, which lists launcher panels only, does not offer Tasks.

**Where it is written.** `ctx.AddPanel` and `ctx.AddMenuItem` in `gui/init.js`; the harness asserts
`launcher === false`.

## Nothing is accepted without a click

**Decision.** Every task needs **Accept** or **Reject**. There is no "accept all" and no timeout.

**Why.** The list exists so that a person decides. An automatic acceptance would make the panel a
formality.

**Where it is written.** `gui/panel.js` renders two buttons per pending task; the harness counts
them.

## Decisions go back as one queued prompt with a stable id

**Decision.** When the last pending task is decided, the plugin posts one message to
`POST /api/session/{id}/prompt` with `delivery: "queue"` and an `id` that is fixed for the batch.

**Why.** `queue` waits until the agent finishes its current work, where `steer` would cut into
it: a decision on a task list is rarely an emergency. The server admits a prompt by its message id
and answers a reused id with a Conflict, so a retry of the same batch can never produce a second
message. The id has the server's own shape (`msg_`, then the time, then random characters), with
the time taken from the batch's newest decision, so the message sorts where it belongs.

**What was rejected.** Letting the server mint the id: a retry after a lost response would then
send twice. Marking a batch sent on any answer: a Conflict is the only failure that means "sent".

**Where it is written.** `messageId`, `decisionsMessage` and `unsentDecisions` in `gui/model.js`;
`send` in `gui/init.js`; the harness proves the same id on retry, the Conflict read as sent, and
that a click during a send sends nothing.

## A per-session store, in Desktop

**Decision.** Tasks live in `Store.SessionValue("tasks")`, kept by Desktop for each session.

**Why.** The list belongs to one session's work, and the GUI plugin has no server-side storage.
The agent reads it back through `tasks_status`, which is what makes the store useful to it too.

**Cost.** The tasks of a session exist only in the Desktop profile that received them.

## A tool returns at once

**Decision.** `tasks_request` stores the list, opens the panel and returns. It never waits for a
decision.

**Why.** A tool call fails after 30 seconds, and a person may take longer than that. Waiting
would fail the call and lose the answer.

**Where it is written.** The `call` of `tasks_request` in `gui/init.js`; the harness asserts that
a request sends nothing and that the decisions arrive later, by click.
