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

## Decisions go back as queued prompts, each batch with one id it keeps

**Decision.** When the last pending task is decided, the plugin makes a batch of every decision
not yet sent, with one message and one id, writes the batch to the store, and posts it to
`POST /api/session/{id}/prompt` with `delivery: "queue"`. The batch stays in the store until the
server acknowledges it. A retry resends that message under that id. Decisions made meanwhile go
in the next batch. An acknowledgement marks a task sent only if it still holds exactly the
decision the batch carried.

**Why.** `queue` waits until the agent finishes its current work, where `steer` would cut into
it: a decision on a task list is rarely an emergency. The server admits a prompt by its message id
and answers a reused id with a Conflict, which is what keeps a batch from being delivered twice:
but only if the retry really is the same message under the same id. So the id is made once, when
the batch is, and nothing that happens to the tasks afterwards can change it; and a later
decision is never folded into a batch the server may already hold. The acknowledgement is matched
to the decision (the same task, decided the same way at the same time) because a task can be
cleared and made anew under the same id while its decision is in flight. The id has the server's
own shape (`msg_`, then the time, then random characters), so the message sorts where it belongs.

**What was rejected.**

- Letting the server mint the id: a retry after a lost response would then send twice.
- Deriving the id from the decisions (their ids and their timestamps): a call that updates a
  task, or a decision made before the retry, would give the retry another id, and the server could
  not recognise it.
- Rebuilding the batch from whatever is unsent at each attempt: after a lost answer, a decision
  made since would travel in the same message as the first, under a new id, and the first would
  be delivered twice.
- Marking a batch sent on any answer: a Conflict is the only failure that means "sent".
- Matching the acknowledgement by id alone: it would mark sent a task that was made anew under an
  old id and decided before the answer arrived.

**Where it is written.** `buildBatch`, `messageId`, `decisionsMessage`, `withOutbox` and
`acknowledge` in `gui/model.js`; `send` in `gui/init.js`. The harness proves the same message and
id on retry after a lost answer, with a later decision left for its own; that an identical call
before the retry changes nothing; that a task made anew under the same id is not marked sent by
the old decision's answer; that a new window retries the batch that did not get through; the
Conflict read as sent; and that a click during a send sends nothing.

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
