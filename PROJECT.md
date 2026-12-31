---
type: Project
title: "opencode-todos"
description: "Todos panel for OpenCode Desktop: an agent-submitted to-do list that requires explicit click acceptance in the session side panel"
tags: [project]
x-lab-owner: "Oracle"
x-lab-stage: lab
x-lab-target: "opencode-plugin"
x-lab-victory: "A Todos tab appears once in Desktop's side-panel picker with its pending count; an agent submits, reads and clears to-dos through three MCP tools; every to-do is decided by a click; each batch of decisions reaches the agent exactly once as a queued message; npm test, the type-check against the real declarations and lab eval pass, and Rob sees the panel work on his Desktop"
x-lab-created: "2026-12-23T20:19:31Z"
x-lab-updated: "2026-12-31T20:02:02Z"
---

# opencode-todos

Todos panel for OpenCode Desktop: an agent-submitted to-do list that requires explicit click acceptance in the session side panel (named "Tasks" before 0.1.8; the id, tool names, store and log tag followed the repository's new name `opencode-todos` in 0.2.0).

## Purpose

An agent that proposes work should not be able to mark it accepted. This plugin gives the agent a
way to hand a to-do list to the person (three MCP tools), gives the person a place to accept or
reject each to-do by click (a tab of the session's side panel), and carries the decisions back to
the agent as one message. It serves Rob, who runs OpenCode Desktop against local and remote
servers and wants a to-do list in the panel picker beside Review, Browser and Terminal — named
Todos since 0.1.8, because another panel on his Desktop was already called Tasks.

## Scope

- A GUI plugin for native OpenCode Desktop (plugin contract 1.22), loaded from the Desktop
  machine: `gui/plugin.toml`, `gui/init.js`, `gui/model.js`, `gui/panel.js`.
- The panel, its single row in the side-panel picker, a palette command with a `/todo` slash form
  (the command id, like the tool names below, is unchanged by the 0.1.8 rename).
- The tools `todos_request`, `todos_status` and `todos_clear` on the client `rune` MCP server.
- Sending decisions as a queued prompt with a message id that is stable for the batch.
- Tests that hold the plugin to the release's declarations without a Desktop: a generated contract
  allowlist, the release's manifest schema, a strict mock host, a type-check against the real
  declarations.

## Victory criteria

- In Desktop's side-panel picker, **Todos** appears once, beside Review, labeled `Todos (N)` with
  the pending count once there are to-dos; it opens as a tab of the session's side region. Evidence:
  the row was verified live on 2026-12-23 (as Tasks; renamed in 0.1.8, live pass pending); the
  count-in-the-label behaviour is verified by the mock host, under both names; see README.md §
  Verification.
- `todos_request` stores 1 to 20 to-dos, returns at once and opens the panel; a refused call changes
  nothing. Evidence: `tests/test-gui.mjs`, `tests/test-model.mjs`.
- Every pending to-do shows **Accept** and **Reject**; nothing is accepted without a click.
  Evidence: `tests/test-gui.mjs` counts the buttons and checks that a request sends nothing; both
  buttons and the queued decisions message were exercised live on 2026-12-23 (README.md § Verification).
- When the last pending to-do is decided, exactly one message reaches the session; a send cannot be
  doubled by a second click or by a click during a send; a failed send keeps the decisions and
  retries with the same message and id; a decision made while a batch is unacknowledged goes in
  the next message, never under a second id; an acknowledgement never marks sent a decision that
  was not the one sent; a clear or a replace never drops a decision that has not reached the
  agent. Evidence: `tests/test-gui.mjs`, `tests/test-model.mjs`, and the mutation check
  recorded in the pull request that adds it, where each of these guarantees is broken on purpose
  and the harness fails.
- A session with pending to-dos shows a composer pill with the count, and nothing otherwise; a click
  opens the tab. A request that adds a pending to-do raises one notification, and nothing else does.
  Evidence: `tests/test-gui.mjs`; the pill passed a live Desktop pass on 0.1.2, the notification's
  live display is still to come.
- `npm test`, the type-check against the real 2.6.7 declarations and `eval/evaluate.sh` pass.
  Evidence: `eval/results/`, CI, and the live Desktop pass recorded in README.md § Verification.

## Non-goals

- No server, TUI or web part; nothing for OpenCode Web, which ignores external GUI packages.
- No automatic acceptance, no "accept all", no timeout that decides for the user.
- No changes to the servers' configuration, to the streetcats server, or to Rob's other plugins.
- No to-do editing in the panel: the agent owns the list; the person only decides.
- No synchronization of to-dos between Desktop profiles: they live in the store of the Desktop that
  received them.

## Evaluation plan

- Objective checks: `eval/evaluate.sh` runs `scripts/test.sh`, which runs the four suites with
  Node: the contract allowlist and its generator, the package and the manifest against the
  release's schema, the model, and the GUI harness. With `OPENCODE_DTS` set to the release's
  `opencode.d.ts`, it also type-checks the scripts against them.
- Judgment rubric: what `eval/criteria.md` scores. The look of the tab and of the picker row was
  judged in the first live Desktop pass on 2026-12-23 (README.md § Verification).
- Promotion target and deploy owner: `opencode-plugin`. Rob installs the four `gui/` files in his
  Desktop's plugin folder (see `README.md` and `deploy/manifest.yaml`) and verifies there.

## Stage history

- 2026-12-23: `idea` to `lab`. The scaffold was created; the plugin, its tests and its docs were
  built on branch `feat/tasks-panel`, reviewed, and merged as PR #1.
- 2026-12-23: First live Desktop verification passed (Windows OpenCode Desktop, plugin host
  contract 1.23): the picker row, the submitted task list, Accept and Reject clicks, the queued
  decision messages and `todos_clear`. See README.md § Verification.
- 2026-12-24: The pending indicator (a composer pill and a notification), version 0.1.1, built on
  branch `feat/tasks-indicator` and mock-tested; a live Desktop pass is pending.
- 2026-12-24: Version 0.1.2 fixes the Windows installer script to download the four `gui/` files
  directly instead of extracting the repository archive (Windows cannot extract `eval/results/`
  names containing `:`). Plugin behaviour is unchanged from 0.1.1.
- 2026-12-24: Version 0.1.3 puts the pending count in the picker row's label (`Tasks (N)`),
  replacing the single menu item when the routed session's count changes. The composer pill and
  tab count passed a live Desktop pass on 0.1.2; the notification and the 0.1.3 label await a
  live pass.
- 2026-12-28: Version 0.1.4 opens a task wide on a click of its text (the whole title and
  detail, folded again by a second click; Accept and Reject stay outside the press), built on
  branch `feat/task-details-expand`, mock-tested and type-checked against the 2.6.7 declarations.
  A live Desktop pass on the open and folded states is pending.
- 2026-12-28: Version 0.1.5 fixes the layout of an opened task, seen in the live Desktop pass on
  0.1.4: the text column may now shrink to nothing and the opened title and detail wrap, so a long
  line folds inside the panel instead of running past its edge and pushing the buttons out. A live
  Desktop pass on 0.1.5 is pending.
- 2026-12-28: Version 0.1.6 shows when each task was added, `Added <time>`, from the time the request
  stored, through the host's I18n service; a task stored without a time shows none. A live Desktop
  pass on 0.1.6 is pending.
- 2026-12-30: Version 0.1.7 closes a gap found in the state audit: a `todos_clear` or a
  `replace: true` that found a decided task whose decision had not reached the agent dropped the
  decision. Now every unsent decision becomes the waiting batch when none waits, so the footer
  offers it over what is left of the list, and when a batch already waits the task stays listed
  until its decision can follow. The footer also reports a send that could not start (the session
  no longer held) as a failure with a retry, and the scripts type-check under current TypeScript.
  Built on branch `feat/tasks-audit`, mock-tested, type-checked against the 2.6.7 declarations; a
  live Desktop pass on 0.1.7 is pending.
- 2026-12-31: Version 0.1.8 renames the user-facing wording to Todos — the panel, picker row and
  tab titles, the composer pill (`N todo(s) for you`), the notification, the palette command and
  its new `/todo` slash form, and the queued `Todos decisions:` message — because the Desktop
  showed two panels named Tasks (this plugin and a third-party task graph). The tool names, the `tasks`
  store, the `[tasks]` log tag and the internal ids are kept on purpose: agents' saved profiles and
  the docs reference them, and stored data names the store. Built on branch `feat/rename-todos`,
  mock-tested and type-checked against the 2.6.7 declarations; a live Desktop pass on the renamed
  panel is pending.
- 2026-12-31: Version 0.2.0 renames the plugin's identity to follow the repository's new name
  `wink-/opencode-todos`: the plugin id (`opencode-tasks` → `opencode-todos`), the tool names
  (`todos_request`, `todos_status`, `todos_clear`), the store (`todos`), the log tag (`[todos]`),
  the internal panel id and the `todos-*` ui keys, and the `opencode-todos:` notification-id
  prefix. Per-session state stored under the old `tasks` names is intentionally not migrated: a
  session that held to-dos before 0.2.0 starts empty. The `/todo` command, its `toggle` id and
  the user-facing wording are unchanged. Built on branch `feat/plugin-id-opencode-todos`,
  mock-tested and type-checked against the 2.6.7 declarations; a live Desktop pass on the renamed
  identity is pending.
