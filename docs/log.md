# Documentation Update Log

## 2026-12-31
* **The identity follows the name (0.2.0)**: the repository moved to `wink-/opencode-todos`, and
  version 0.2.0 renames the plugin's identity with it — the plugin id (`opencode-tasks` →
  `opencode-todos` in `gui/plugin.toml`, `package.json`, the installers' folder and junction
  names, and the deploy manifest), the tools (`tasks_request`/`tasks_status`/`tasks_clear` →
  `todos_request`/`todos_status`/`todos_clear`, including every error string that names them),
  the store (`tasks` → `todos`), the log tag (`[tasks]` → `[todos]`), the panel's internal id and
  the `todos-*` ui keys, and the notification id prefix (`opencode-tasks:` → `opencode-todos:`).
  The `/todo` slash form and the `toggle` command id are unchanged, as is the user-facing wording
  from the 0.1.8 rename. **Per-session state stored under the old `tasks` store name is
  intentionally not migrated**: a session that held to-dos before 0.2.0 starts with an empty
  list, and an agent's saved profile that pins the old tool names must update them; the new
  decision in [decisions.md](decisions.md) records why. The install snippets now lead with the
  plugin manager (`opencode plugin add github:wink-/opencode-todos#main`, or
  `git+https://github.com/wink-/opencode-todos#main` without GitHub SSH keys), with the installer
  scripts kept as a documented fallback. Exercised by the four suites and the type-check against
  the 2.6.7 declarations; a live Desktop pass on the renamed identity is pending.
* **Renamed to Todos**: version 0.1.8 renames everything the user sees — the panel, its picker row
  and its tab (`Todos`, `Todos (N)`), the composer pill (`1 todo for you`, `N todos for you`), the
  notification (title "Todos", body `N todo(s) for you in the Todos panel`), the palette command
  ("Todos: show or hide the to-do panel", its description naming the to-do list agents submitted
  for you) with the slash form `/todo`, the toast on a failed send, the empty state ("No todos
  need acceptance."), the expand/fold labels and tooltips, and the queued message the agent
  receives (`Todos decisions: ...`). The Desktop showed two panels named Tasks — this plugin and
  a third-party task graph — so this one takes the name that says the list is the user's to-dos.
* **The `tasks_` names are kept on purpose**: the tools stay `tasks_request`, `tasks_status` and
  `tasks_clear`, the store stays `tasks`, the log tag stays `[tasks]`, as do the panel's internal
  id and the `opencode-tasks` notification-id prefix: agents' saved profiles and the docs
  reference them, and stored data names the store. A comment in `gui/init.js` says so. The tool
  descriptions now say "to-do list ... for the user".
* **Tests and docs follow**: the suites assert the new strings, and a new block asserts the slash
  command is `todo` and that the pill and picker row carry the new wording; README, architecture,
  tools and decisions (a new decision records the rename and the kept names) are updated; the
  historical live-pass records keep the 0.1.0–0.1.7 wording they saw. A live Desktop pass on the
  renamed panel is pending.
## 2026-12-30
* **A decision survives a clear**: version 0.1.7 stops `tasks_clear` and `replace: true` from dropping a decision that has not reached the agent. With no batch waiting, every unsent decision becomes the waiting batch and the footer offers it over what is left of the list, the empty state included; with one waiting, a task decided since it was made stays listed until its decision can follow. The documented flow, clearing what `tasks_status` reports as sent, is unchanged. Found in the state audit; covered by `tests/test-model.mjs` and `tests/test-gui.mjs`. [decisions.md](decisions.md), [tools.md](tools.md)
* **A send that could not start is a failure**: when the session is no longer held, the footer now says the last attempt failed and offers **Retry sending N decisions**, as it does for any other failure; before, it offered a plain Send under a toast that went away.
* **Type-check under current TypeScript**: the four `null`-initialised variables of `gui/init.js` carry JSDoc types, so the scripts type-check under TypeScript 7 as well as the 5.7.3 CI pins; nothing changes at runtime.
* **README truthfulness**: the Limitations section no longer says the composer pill has not run on a real Desktop (it passed a live pass on 0.1.2); the Verification section records the live pass on 0.1.4 that found the wrap defect; the footer's button is named as it is labelled, **Send N decisions**.
## 2026-12-28
* **Task times**: version 0.1.6 shows when each task was added, `Added <time>`, from the time the request stored, through the host's `I18n` service, on the same line as the Show more affordance; a task stored without a time shows none.
* **Expanded text wraps**: version 0.1.5 lets the text column shrink to nothing and has an opened task's title and detail wrap, so a long line folds inside the panel instead of running past its edge and pushing Accept and Reject out of view. Found in the first live Desktop pass on 0.1.4; closed rows are unchanged.
* **Click to expand**: version 0.1.4 opens a task wide on a click of its text, the whole title and detail with a Show more / Show less affordance, and folds it on a second click; Accept and Reject sit outside the press, and which tasks are open lives in the window, not the store. [architecture.md](architecture.md)
## 2026-12-24
* **Picker count in the label**: version 0.1.3 changes the `session.panel` menu item's title to `Tasks (N)` when the routed session has pending tasks, withdrawing and re-adding the one row on store or routed-session changes; the composer pill and tab count passed a live pass on 0.1.2.
* **Windows installer fix**: version 0.1.2 changes `scripts/install-windows.ps1` to download the four `gui/` files from the requested tag directly instead of extracting the repository archive (whose `eval/results/` names contain `:` and fail to extract on Windows), keeping the staging, swap and junction flow.
* **Windows install**: a `scripts/install-windows.ps1` script downloads a release tag and points a directory junction at its `gui/` folder; the README documents the script, package route, and manual folder fallback.
* **A pill and a notification**: version 0.1.1 adds a composer pill that shows the count of pending tasks above the composer and opens the tab on a click, and is nothing when no task is pending; and a system notification, raised only by a request that stores a new pending task, whose key names the session and the tasks added. Both are mock-tested only; see [decisions.md](decisions.md) and the README's Verification section.
## 2026-12-23
* **Desktop verification**: first live pass on a Windows OpenCode Desktop (plugin host contract 1.23) confirmed the Tasks picker row, the submitted list, Accept and Reject clicks, the queued decision messages and `tasks_clear`; see README.md § Verification. The pending count, empty state, restart persistence, early Send decisions footer and send-failure retry remain mock-host coverage so far.
* **The Tasks panel**: the plugin gained its shape. [architecture.md](architecture.md) describes the entry, the model, the panel, the per-session store and the prompt that carries decisions back; [tools.md](tools.md) gives the exact semantics of `tasks_request`, `tasks_status` and `tasks_clear`; [decisions.md](decisions.md) records why the panel has one picker row through a menu item, why nothing is accepted without a click, and why decisions go back as one queued prompt with a stable message id.
* **Decisions in batches**: after the first review, a batch of decisions is written to the store, with its message and its id, before it leaves, and kept until the server acknowledges it; a retry resends that message, later decisions go in the next batch, and an acknowledgement is matched to the decision it carried. See the second section of [decisions.md](decisions.md).
* **A batch outlives the list**: after the second review, the footer stays over the empty state while a batch is unacknowledged, so decisions that did not get through can still be sent after the agent clears the list.
* **Tests**: the contract allowlist is generated from the OpenCode 2.6.7 declarations, the manifest is checked against that release's own `plugin.schema.json`, and a strict mock host drives the whole flow.
* **Creation**: Initialized the documentation bundle for opencode-tasks.
