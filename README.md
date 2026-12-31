# opencode-todos

A **Todos** panel for OpenCode Desktop: a to-do list agents submit for explicit click acceptance
in the session side panel. An agent submits the list; it appears in the session's side panel; the
user accepts or rejects each to-do by click; the decisions go back to the agent as one message.

It is a GUI plugin only (plugin contract 1.22, verified against the OpenCode Desktop 2.6.7
declarations). It has no server, TUI or web part.

## How it works

1. The agent calls `todos_request` with up to 20 to-dos. The panel opens for the session and the
   call returns at once: nothing waits for a click.
2. The user clicks **Accept** or **Reject** on each to-do. Nothing is accepted by default and there
   is no "accept all".
3. When the last pending to-do is decided, the plugin sends one message to the session, queued
   behind the work in progress, naming every to-do by id and title:

   ```text
   Todos decisions: Accepted: fix-login Fix the login; add-tests Add tests. Rejected: rewrite Rewrite everything.
   ```

   If the user wants the decided ones to go before the rest, the panel's **Send N decisions** button
   sends them early. A decision that has not reached the agent is never dropped: a `todos_clear` or
   a `replace: true` that would take it out of the list leaves it sendable from that footer instead.

## What you see

- **In the side panel's picker** (the list that offers Review, Browser, Terminal, Open file and
  Media): one row, **Todos** — `Todos (N)` with the pending count in its label once there are
  any — and a tick while the tab is open.
- **As a tab** of the session's side region, titled `Todos`, or `Todos (N)` with N pending.
- **Above the composer** of a session with pending to-dos: a small pill, `1 todo for you` or
  `N todos for you`, that opens the Todos tab when clicked. With no pending to-dos there is no pill.
- With no to-dos: one quiet line, "No todos need acceptance."
- With to-dos: a compact list. A pending to-do shows its title, its detail if it has one, and two
  buttons, **Accept** and **Reject**. A decided to-do shows **Accepted** or **Rejected**, then
  `Sent` once the decision has reached the agent, and stays listed until the agent clears it.
- A to-do's text opens it wide: click it for the whole title and detail, then **Show less ▾**
  folds it back. Closed, a to-do is one line of title and two of detail, with **Show more ▸**.
  **Accept** and **Reject** sit beside the text and never open or fold it.
- Each to-do shows when it was added, as `Added Dec 28, 6:20 PM`, at the right of the line under
  its text; it is the time the agent's request stored, and a to-do stored without one shows none.
- While a decision has not been sent: a footer with a **Send N decisions** button. If a send
  failed, the footer says so and offers **Retry sending N decisions**. The footer stays after the
  agent has cleared the list, over the empty state, until that decision has been sent.
- **A notification** when a request adds a pending to-do: "Todos", with
  "N todos for you in the Todos panel" under it. Desktop shows it when its window is not in front,
  and a click opens the session. A request that only updates stored to-dos never notifies, and
  neither does a decision or a clear; a request that adds the same to-dos again is not shown twice.

These are the user's to-dos, submitted by an agent for the user to decide — not the agent's own
step list, which OpenCode's separate `todo` tool keeps.

## Install (OpenCode Desktop)

Desktop loads GUI plugins from its **own** machine, in two ways: the package is configured in the
config of Desktop's own local server, or a copy of this repository's `gui/` folder sits in
Desktop's plugin folder. A window attached to a remote server never loads GUI plugins from that
server.

### Plugin manager (recommended)

Install it like any OpenCode package, on the Desktop machine:

```bash
opencode plugin add github:wink-/opencode-todos#main
```

On a machine without GitHub SSH keys, use the https form:

```bash
opencode plugin add git+https://github.com/wink-/opencode-todos#main
```

Either adds the package to the global `~/.config/opencode/opencode.jsonc`. Pin a released tag
instead of `#main` (for example `#v0.2.0`) to hold a version. Settings > Extensions > Plugins
lists the plugin when the app's own server is selected. If the Desktop machine cannot use the
manager, install one of the fallback routes below; a window attached to a remote server loads the
plugin from the Desktop machine either way.

### Windows, installer script (fallback)

Requires PowerShell 5.1 or later on Windows; Git is not needed. The script downloads the four
`gui/` files from a tag (default `v0.1.7`) of the public repository, keeps them under
`%LOCALAPPDATA%\opencode-todos\<tag>\gui\`, and makes
`%APPDATA%\rune-opencode\plugins\opencode-todos` a directory junction to that folder.

```powershell
$script = Join-Path $env:TEMP "install-opencode-todos.ps1"
Invoke-WebRequest "https://raw.githubusercontent.com/wink-/opencode-todos/v0.1.7/scripts/install-windows.ps1" -OutFile $script
& $script -Ref v0.1.7
```

The script prints the version and the SHA-256 of the four files, and moves an existing real
plugin folder aside to `opencode-todos.backup-<time>`. To update later, run the newer script with
the new tag, then restart Desktop or click Reload; for example `& $script -Ref v0.2.0`. To
uninstall, remove the junction with
`cmd /c rmdir "$env:APPDATA\rune-opencode\plugins\opencode-todos"` (not `Remove-Item`, which can
follow the link) and delete `%LOCALAPPDATA%\opencode-todos` if wanted. A tag from before 0.2.0
installs the plugin under its old id (`opencode-tasks`); prefer a 0.2.0-or-later tag, or the
manager above.

### Manual folder route (fallback)

`<data>` is `%APPDATA%\rune-opencode` on Windows. The folder is
`%APPDATA%\rune-opencode\plugins\opencode-todos\`, holding exactly the four files of `gui/`:
`plugin.toml`, `init.js`, `model.js`, `panel.js`. Desktop reads only `plugin.toml`, `*.js`,
`locales/*.json` and `icons/*.svg` from it.

```powershell
$dir = "$env:APPDATA\rune-opencode\plugins\opencode-todos"
New-Item -ItemType Directory -Force $dir | Out-Null
# A tag once there is a release, or a commit id. The files come from that revision of this public repository.
$rev = "main"
$files = "plugin.toml", "init.js", "model.js", "panel.js"
foreach ($f in $files) {
  Invoke-WebRequest "https://raw.githubusercontent.com/wink-/opencode-todos/$rev/gui/$f" -OutFile "$dir\$f"
}
Get-ChildItem $dir | Get-FileHash -Algorithm SHA256
```

The last line prints each file's SHA-256; `scripts/lab.sh` in a checkout of the same revision
prints the same four, to compare. Do not add a second copy from another source: a local folder
outranks a package with the same id, and two packages with one id leave one refused.

For one launch without installing: `opencode-desktop --plugin-dir <folder>`.

### Then

1. Restart OpenCode Desktop. On the first run it asks you to enable the plugin; this one requests
   the **server-write** capability, because a decision is sent as a prompt. Choose **Enable**. The
   prompt returns whenever a file in the folder changes.
2. Verify. **Settings › Extensions › Plugins** lists `opencode-todos` as enabled. From a terminal,
   `opencode-desktop --plugin-index` prints every plugin and what it contributed. The plugin
   console shows `[todos] loaded`.
3. Open the side panel's picker: **Todos** is there, beside Review.

## For agents: the three tools

On Desktop's client `rune` MCP server, so they exist only for a session that is open in a Desktop
window (a remote server's session included: the tools run in Desktop, not on the server). The
names followed the plugin's new name in 0.2.0 (`todos_` prefix, like the plugin id
`opencode-todos`); an agent with a saved profile or a script that calls the old `tasks_` names
must update them, and per-session data stored under the old names is not migrated.

| Tool | Does | Returns |
| --- | --- | --- |
| `todos_request` | Stores 1 to 20 to-dos (at most 50 at once) and opens the panel. A stored `id` keeps its decision and takes the new title and detail; a new `id` is a new pending to-do; `replace: true` drops every to-do the call does not name. | `added`, `updated` (ids), `removed` (count), the to-dos, `counts`, and `state: "pending"` while any awaits a decision |
| `todos_status` | Reads. | each to-do's `id`, `title`, `detail`, `status`, `sent`, and `counts` |
| `todos_clear` | Empties the panel; with `resolvedOnly: true` only the decided to-dos go. | `removed`, `counts` |

A call is scoped to the session it works for (`targetSessionId`, else `sessionId`), must answer
within 30 seconds, and never waits for the user. A refused call changes nothing and names the rule
it broke. The full semantics, with limits and examples, are in [docs/tools.md](docs/tools.md).

After `todos_request`, let the turn end: the decisions arrive later as a queued user message.
`todos_status` tells which decisions have been sent, and `todos_clear` with `resolvedOnly: true`
removes the ones dealt with.

## Verification

First live pass: 2026-12-23, Windows OpenCode Desktop (plugin host contract 1.23), installed with
the folder route and enabled with `server-write`.

- **Picker.** One **Tasks** row appeared in the side-panel picker beside Review.
- **Panel and decisions.** `todos_request` stored three test items; the tab opened showing them.
  Clicking **Accept** on each updated the state, and after the last click one queued prompt,
  `Tasks decisions: Accepted: ...`, reached the session. A second single-item pass clicked
  **Reject** and sent `Tasks decisions: Rejected: ...`. `todos_status` reported the matching
  status, `sent: true` and `unsent: 0`.
- **Clear.** `todos_clear({ resolvedOnly: true })` removed the decided items and `todos_status`
  returned an empty list.
- **Second live pass, 2026-12-24 (v0.1.2):** the composer pill appeared above the composer with
  the pending count (`2 tasks pending`), and the Tasks tab title showed `Tasks (2)`.
- **Third live pass, 2026-12-28 (v0.1.4):** a click on a task's text opened it wide. The opened
  task's long text ran past the panel's edge, which 0.1.5 fixes; a live pass on 0.1.5 and 0.1.6 is
  pending.
- **Covered by the mock host, not yet live-clicked.** The empty state, persistence across a
  Desktop restart, the early **Send decisions** footer and the send-failure retry are exercised
  by `tests/test-gui.mjs`; the footer and retry have not been clicked on a live Desktop. So is a
  clear or a replace that finds a decision not yet sent (0.1.7): the footer over the emptied list
  that offers it is drawn by the same code as the retry's.
- **New in 0.1.1 / 0.1.3, mock-tested only.** The notification (its payload, the cases that stay
  quiet, its key) is exercised by `tests/test-gui.mjs` against a mock; its live display awaits a
  live pass. The picker row's `Tasks (N)` label (re-registered when the routed session's count
  changes) is exercised by the mock host; the first live look at it awaits a pass on 0.1.3.
- **Renamed in 0.1.8, mock-tested only.** Everything the user sees now says Todos/to-dos (panel,
  picker row and tab, the `1 todo for you` pill, the "Todos" notification, the `/todo` command and
  the `Todos decisions:` message); the tool names, the `tasks` store and the `[tasks]` log tag were
  left unchanged at the time, so nothing an agent saved stopped working (0.2.0 renames them; see
  below). The renamed wording is exercised by
  `tests/test-gui.mjs` and awaits its own live Desktop pass; the live records above show the
  0.1.0–0.1.7 wording ("Tasks"), which the rename replaced.
- **Renamed in 0.2.0, mock-tested only.** The repository moved to `wink-/opencode-todos`, and the
  plugin's identity follows it: the plugin id is `opencode-todos`, the tools are `todos_request`,
  `todos_status` and `todos_clear`, the store is `todos`, the log tag is `[todos]`, the panel's
  internal id and the `todos-*` ui keys follow, and the notification id prefix is
  `opencode-todos:`. The `/todo` command, its `toggle` id and the user-facing wording are
  unchanged. Per-session state stored under the old `tasks` names is intentionally not migrated: a
  session that held to-dos before 0.2.0 starts with an empty list. All four suites and the
  type-check against the 2.6.7 declarations pass; a live Desktop pass on the renamed identity is
  pending. The live records above predate the renames: they show the 0.1.x wording ("Tasks") and
  were driven through the tools under their 0.1.x names.

## Limitations

- **Experimental API.** The GUI plugin API is experimental (contract 1.22 here). The plugin is
  checked against the OpenCode Desktop 2.6.7 declarations (contract 1.23), in tests and by
  type-checking. It had its first live pass on a Windows OpenCode Desktop (plugin host contract
  1.23) on 2026-12-23; see [Verification](#verification).
- **Native Desktop only.** OpenCode Web ignores external GUI packages. The TUI does not load it.
- **A remote server's sessions.** A Desktop window on a remote server (such as Streetcats) loads
  this plugin from the Desktop machine. Its tools then work for the remote session while that
  session is open in the window; they are Desktop's client `rune` tools, not the server's, and the
  server's own browser, knobs and settings tools are unaffected.
- **The 30-second cap.** A tool call that waited for clicks would fail, so acceptance is
  asynchronous: the call returns, and a click sends a queued prompt.
- **Where to-dos live.** In Desktop's session store (`todos`), in the Desktop profile that received
  them. Nothing is written to the server until a decision is sent. The store was named `tasks`
  before 0.2.0; per-session state stored under that old name is intentionally not migrated, so a
  session that held to-dos before 0.2.0 starts with an empty list under the new name.
- **The notification is new in 0.1.1** and has not been shown on a real Desktop yet; the composer
  pill passed a live pass on 0.1.2. The notification follows Desktop's own rules and the user's
  notification preferences: it shows when the window is not in front, and the host drops a repeat
  of the same notification for the same session and to-dos.
- **A send is a turn.** Each batch of decisions is one user prompt with `delivery: "queue"`, so the
  agent sees it when it finishes its current work. A send that fails leaves the decisions in the
  panel and says so; a retry resends the same message under the same id and cannot send the batch
  twice. A decision made while an earlier batch is unacknowledged goes in the next message, so the
  agent may get two short messages rather than one. A batch that has not got through stays
  sendable from the panel's footer even after the list is cleared.
- **A decision is never dropped by a list change.** `todos_clear` and `replace: true` remove to-dos,
  not the decisions on them. When no batch is waiting, every decision not yet sent becomes the
  waiting batch, and the footer offers it over whatever is left of the list; the agent's call sends
  nothing, the user still clicks **Send**. When a batch is already waiting, a to-do decided since it
  was made stays listed until its decision can go in the next one, so a clear may leave one to-do
  behind: `removed` and `counts` say so. The documented flow, clearing what `todos_status` shows
  as sent, is unchanged.

## Tests

```bash
npm test                                   # the four suites, with Node 24 or later
node tests/test-contract.mjs               # the contract allowlist and the tool that writes it
node tests/test-package.mjs                # package layout, plugin.toml against the release's schema
node tests/test-model.mjs                  # the model: validation, upsert, decisions, the message id
node tests/test-gui.mjs                    # the plugin in a strict mock host, through the whole flow
node tests/typecheck-gui.mjs --dts <opencode.d.ts> --tsc <typescript/bin/tsc>   # against the real declarations
bash eval/evaluate.sh                      # the lab's gate: scripts/test.sh
```

The harness checks every `ui.*` props object, spec object, service member and context member
against `tests/contracts/opencode-plugin-contract.v2.6.7.json`, generated from the release's real
`opencode.d.ts`. It is regenerated, never edited by hand:

```bash
curl -fsSL -o /tmp/opencode/opencode.d.ts \
  https://raw.githubusercontent.com/anomalyco/opencode/v2.6.7/packages/desktop/plugins/opencode.d.ts
node tests/tools/extract-contract.mjs /tmp/opencode/opencode.d.ts \
  --repository https://github.com/anomalyco/opencode --ref v2.6.7 \
  --path packages/desktop/plugins/opencode.d.ts \
  --out tests/contracts/opencode-plugin-contract.v2.6.7.json
```

`plugin.toml` is validated against that release's own `plugin.schema.json`, kept beside the
allowlist with its digest.

## CI

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on pull requests and pushes to `main`:
`npm test`, then a type-check of `gui/*.js` against the real 2.6.7 declarations with TypeScript,
then `eval/evaluate.sh`.

## Files

- `gui/plugin.toml`, `gui/init.js`, `gui/model.js`, `gui/panel.js`: the plugin, everything Desktop loads.
- `tests/`: the suites, the contract guard, the allowlist and its generator.
- `docs/`: [architecture](docs/architecture.md), [the tools](docs/tools.md),
  [the decisions](docs/decisions.md).
- `PROJECT.md`: the charter. `eval/`: the evaluation gate and its rubric.
