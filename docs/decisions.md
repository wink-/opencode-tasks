---
type: Decision
title: "Decisions behind the Todos panel"
description: "The choices the design rests on, with what they follow from and what was rejected."
tags: [decisions]
status: draft
---

# Decisions behind the Todos panel

## One picker row, through a menu item

**Decision.** The panel registers with `launcher: false` and one `session.panel` menu item carries
its picker row and its opened state. The row's title is `Todos`, or `Todos (N)` when the routed
session has N pending: the host takes a menu item's title as a fixed string, and its `+` menu
shows only the title, so the plugin withdraws and adds the item again when the count changes.

**Why.** The host builds the side panel's picker from two lists: every panel whose `launcher` is
not `false`, and the plugin's `session.panel` menu items, with nothing that merges them. A
`launcher: true` panel beside a menu item would be listed twice. The built-in Review panel does it
this way, and it is the row the picker shows beside Browser, Terminal, Open file and Media. The
`+` menu draws a menu item's title and shortcut but not its description, so the count has to live
in the title; the item is re-registered on every store change and every routed-session change.

**Cost.** The New tab view, which lists launcher panels only, does not offer Todos. Replacing one
contribution on a count change is a small workaround for a fixed-string title.

**Where it is written.** `ctx.AddPanel` and `ctx.AddMenuItem` in `gui/init.js`, with `syncMenu`;
the harness asserts `launcher === false`, one active menu item, and the title on request, decision
and routed-session changes.

## Nothing is accepted without a click

**Decision.** Every to-do needs **Accept** or **Reject**. There is no "accept all" and no timeout.

**Why.** The list exists so that a person decides. An automatic acceptance would make the panel a
formality.

**Where it is written.** `gui/panel.js` renders two buttons per pending to-do; the harness counts
them.

## Decisions go back as queued prompts, each batch with one id it keeps

**Decision.** When the last pending to-do is decided, the plugin makes a batch of every decision
not yet sent, with one message and one id, writes the batch to the store, and posts it to
`POST /api/session/{id}/prompt` with `delivery: "queue"`. The batch stays in the store until the
server acknowledges it. A retry resends that message under that id. Decisions made meanwhile go
in the next batch. An acknowledgement marks a to-do sent only if it still holds exactly the
decision the batch carried.

**Why.** `queue` waits until the agent finishes its current work, where `steer` would cut into
it: a decision on a to-do list is rarely an emergency. The server admits a prompt by its message id
and answers a reused id with a Conflict, which is what keeps a batch from being delivered twice:
but only if the retry really is the same message under the same id. So the id is made once, when
the batch is, and nothing that happens to the to-dos afterwards can change it; and a later
decision is never folded into a batch the server may already hold. The acknowledgement is matched
to the decision (the same to-do, decided the same way at the same time) because a to-do can be
cleared and made anew under the same id while its decision is in flight. The id has the server's
own shape (`msg_`, then the time, then random characters), so the message sorts where it belongs.

**What was rejected.**

- Letting the server mint the id: a retry after a lost response would then send twice.
- Deriving the id from the decisions (their ids and their timestamps): a call that updates a
  to-do, or a decision made before the retry, would give the retry another id, and the server could
  not recognise it.
- Rebuilding the batch from whatever is unsent at each attempt: after a lost answer, a decision
  made since would travel in the same message as the first, under a new id, and the first would
  be delivered twice.
- Marking a batch sent on any answer: a Conflict is the only failure that means "sent".
- Matching the acknowledgement by id alone: it would mark sent a to-do that was made anew under an
  old id and decided before the answer arrived.

**Where it is written.** `buildBatch`, `messageId`, `decisionsMessage`, `withOutbox` and
`acknowledge` in `gui/model.js`; `send` in `gui/init.js`. The harness proves the same message and
id on retry after a lost answer, with a later decision left for its own; that an identical call
before the retry changes nothing; that a to-do made anew under the same id is not marked sent by
the old decision's answer; that a new window retries the batch that did not get through; the
Conflict read as sent; and that a click during a send sends nothing.

## A list change never drops a decision

**Decision.** `todos_clear` and a `todos_request` with `replace: true` remove tasks, not the
decisions on them. Before either takes a decided to-do whose decision has not reached the agent out
of the list, every decision not yet sent is made the waiting batch, when none waits; the footer
then offers it over whatever is left, the empty state included, and nothing is sent until the user
clicks. When a batch already waits, a to-do decided since it was made stays listed, and its decision
goes in the batch after that one; `removed` does not count it.

**Why.** The panel exists so that each click reaches the agent. Before 0.1.7 a clear or a replace
that found a decided to-do whose decision had not gone, with no batch waiting, took the decision
with it: the user's click was lost and nothing said so. The rule the plugin already kept for a
batch that did not get through, "the decisions were made, and the agent is owed them", holds as
much for a decision that had not yet been sent. The second branch keeps the batch's id stable: a
later decision is never folded into a batch the server may already hold, and the store has room
for one waiting batch, so the to-do stays until the next one.

**What was rejected.** Refusing the clear while an unsent decision exists: the agent could not
tell why, and the user would have to find the footer first. Sending the batch from the agent's
call: a send follows a click, and the click was the user's. Keeping every unsent decided to-do
listed in all cases: with no batch waiting there is no need, and the list would not clear.

**Where it is written.** `release`, `carried` and `owed` in `gui/model.js`, called from `clear`
and `applyRequest`; `acknowledge` matches a to-do to its batch through the same `carried`. The
harness proves the footer over an emptied list and the single send that follows, the same after a
full clear and after a replace, that the documented flow of clearing sent to-dos makes no batch,
and that with a batch waiting the later decision keeps its to-do and goes out right after the
retry.

## A pill that is nothing when nothing is pending

**Decision.** The composer pill's `show` returns `null` unless the session has pending to-dos, and
then the count, with a click that opens the tab.

**Why.** The picker row and the tab title carry the count, but neither is in sight while the user
writes: the pill sits above the composer, where the next message is typed. A pill that stayed for
an empty or fully decided list would be chrome for nothing, and would take the composer's height;
`null` leaves the composer as it was. The count is the pending one, the number the picker and the
title show, so the three never disagree. The click opens the tab rather than a menu: the panel is
the only thing to do with a pending to-do.

**What was rejected.** A pill with a menu of the to-dos (`renderMenu`): the panel already lists
them, with the buttons. A pill for decided-but-unsent to-dos: the panel's footer is for that.

**Where it is written.** `ctx.AddComposerPill` in `gui/init.js`, `pillLabel` in `gui/model.js`.
The harness checks `null`, the label for one to-do and for many, the count after a decision and
after a clear, the session the pill belongs to, and that a click opens the tab.

## Only a request asks for attention

**Decision.** `todos_request` raises a system notification when it stores at least one new pending
to-do. A decision, a send, a clear, a refused call and a request that only updates stored to-dos
never do. The notification's `id` names the session and the to-dos added.

**Why.** A notification is for the user being away from the window ("when the window is not in
front", as the declarations say), and the moment that matters is work arriving. A click on Accept
or Reject is the user's own action: notifying of it would be noise. The id lets the host drop a
repeat, so an agent that sends the same list twice, or two windows that both learn of it, give
one alert, while a request that adds other to-dos is new and alerts again. The body counts every
pending to-do, not only the new ones, because that is what waits for the user. It names the session
and its server, so a click opens the session. A notification that fails is logged and dropped: the
request has succeeded, and must say so.

**What was rejected.** Notifying on every request: an agent updating titles between decisions
would ping each time. Notifying on a decision: the user has just made it. A key without the added
to-dos: a second batch would be silenced by the first.

**Where it is written.** `notification` and `notificationId` in `gui/model.js`, and the end of the
`todos_request` call in `gui/init.js`. The harness checks the payload, the quiet cases, a repeat, a
later batch, a subagent's call, a session the app does not hold, and that over the whole run there
is one notification for each request that added a pending to-do.

## A per-session store, in Desktop

**Decision.** To-dos live in `Store.SessionValue("todos")`, kept by Desktop for each session. The
store was named `tasks` before 0.2.0; per-session state stored under the old name is intentionally
not migrated, so a session that held to-dos then starts empty under the new name.

**Why.** The list belongs to one session's work, and the GUI plugin has no server-side storage.
The agent reads it back through `todos_status`, which is what makes the store useful to it too.

**Cost.** The to-dos of a session exist only in the Desktop profile that received them.

## A tool returns at once

**Decision.** `todos_request` stores the list, opens the panel and returns. It never waits for a
decision.

**Why.** A tool call fails after 30 seconds, and a person may take longer than that. Waiting
would fail the call and lose the answer.

**Where it is written.** The `call` of `todos_request` in `gui/init.js`; the harness asserts that
a request sends nothing and that the decisions arrive later, by click.

## Named Todos, with the `tasks_` names kept

**Decision.** Version 0.1.8 renames what the user sees: the panel, its picker row and its tab are
**Todos** (`Todos (N)` with a count), the composer pill says `N todo(s) for you`, the notification
is titled "Todos" with `N todo(s) for you in the Todos panel` under it, the palette command is
"Todos: show or hide the to-do panel" with the slash form `/todo`, the empty state reads
"No todos need acceptance.", and the queued message begins `Todos decisions:`. Unchanged are the
tool names (`tasks_request`, `tasks_status`, `tasks_clear`), the store name `tasks`, the log tag
`[tasks]`, the panel's internal id `tasks` and the `opencode-tasks` prefix of the notification id.
The tool descriptions now say "to-do list ... for the user", so an agent reading them knows whose
list it is.

**Why.** The Desktop this plugin runs on showed two panels named Tasks: this plugin's
click-to-accept list, and a
third-party task-graph plugin's subagent view. Two panels under one name made the picker
ambiguous, so this plugin takes the name that says what its list is: to-dos for the user,
submitted by an agent and decided by a click. The kept names are load-bearing: agents' saved
profiles and the public docs call the tools by name, a stored session keys its data under the
store name, and a log tag is an identifier, not wording — renaming any of them would strand those
for a cosmetic gain. The pill's "for you" says whose list it is, to keep the panel distinct from
OpenCode's own `todo` tool, which is the agent's step list, not this one.

**What was rejected.** Renaming the tool names along with the panel: profiles and docs would break,
and stored data would keep the old store name anyway. A slash form of `/todos`: the singular is
what was chosen, typed and short; keeping `/tasks` would have kept the collision with the other
panel's vocabulary. Renaming the store or the log tag: nothing the user reads either of them.

**Where it is written.** `gui/plugin.toml` (`name`), the labels of `gui/init.js` and
`gui/panel.js`, and `pillLabel`, `notificationBody`, `notification` and `decisionsMessage` in
`gui/model.js`; the kept names are `PANEL` and `TOOL` in `gui/init.js`, the store's declaration in
`gui/plugin.toml`, and the `console.log("[tasks] ...")` tag. The harness asserts the new titles,
the pill label, the `/todo` slash name and the `Todos decisions:` message, and that the tool
names, the store and the log tag are unchanged.

**Superseded in 0.2.0.** The "kept names" part of this decision no longer holds: the repository
moved to `wink-/opencode-todos`, and 0.2.0 renames the id, the tool names, the store, the log tag
and the internal ids to follow it — see [the identity follows the name](#the-identity-follows-the-name).
The wording rename above stands; 0.2.0 changes no user-facing wording.

## The identity follows the name

**Decision.** Version 0.2.0 makes the plugin's whole identity follow its new name. The repository
is `wink-/opencode-todos` (renamed from `wink-/opencode-tasks` on the host), so: the plugin id is
`opencode-todos` (`gui/plugin.toml`, `package.json` `name`, the installers' folder and junction
names, the deploy manifest); the tools are `todos_request`, `todos_status` and `todos_clear`;
the store is `todos`; the log tag is `[todos]`; the panel's internal id, the composer pill's id
and the `todos-*` ui keys follow; and the notification id prefix is `opencode-todos:`. The
`/todo` slash form and the `toggle` command id stay as they are, and no user-facing wording
changes.

**Why.** A plugin's id is its address: the package manager installs and lists it by the
repository it comes from, Desktop's plugin folder is named for it, and a manifest whose id does
not match its package leaves two ids where there is one. Keeping the 0.1.8 `tasks_` names under a
repository named `opencode-todos` would have split the identity permanently, and the old name
keeps the collision with the other task panel's vocabulary that the 0.1.8 wording rename set out
to end. The rename is mechanical and complete: every occurrence of the old name in code, tests,
installers, manifest and docs follows the new one in the same change.

**What was rejected.** Migrating per-session state stored under the old `tasks` store name: a
GUI plugin cannot run a one-time migration safely across windows and versions, the data is one
session's to-do list the agent can resubmit in one call, and a silent copy would keep the old
name alive in stored data. So a session that held to-dos before 0.2.0 starts with an empty list
under `todos`, and the docs say so. Keeping the old tool names as aliases: two names for one tool
would list twice in the tools and double every profile that pins either.

**Where it is written.** `gui/plugin.toml` (`id`, `version`, `[[stores]]`), `gui/init.js`
(`PANEL`, `TOOL`, `Store.SessionValue`, the log tag), `gui/model.js` (`notificationId`),
`gui/panel.js` (the ui keys), `package.json`, `scripts/install-windows.ps1`,
`scripts/install-unix.sh`, `scripts/lab.sh`, `deploy/manifest.yaml`, the four suites, and the
README's tool table and install snippets. The harness asserts the new tool names, the `todos`
store, the panel and pill ids, the `opencode-todos:` notification id, and the version pair.
