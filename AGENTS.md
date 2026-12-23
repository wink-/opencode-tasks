# Project Agent Instructions — opencode-tasks

Lab-wide rules live in `~/AGENTS.md`; read them first. This file covers only
project-specific instructions for **opencode-tasks**.

- Owner: Oracle
- Target: opencode-plugin
- Lifecycle stage lives in `PROJECT.md` (`x-lab-stage`) and the lab registry.

## Work rules

- Keep `PROJECT.md`, `docs/index.md`, and `docs/log.md` current.
- `eval/evaluate.sh` is the proof gate. Do not claim readiness without running
  it and recording the result under `eval/results/`.
- Never store secrets in this repository or `deploy/`.
- Promote only with `~/lab/bin/lab promote opencode-tasks <version>`; do not deploy
  from Oracle.

## The plugin

- Plugin package lives at this repository root; everything Desktop loads is in `gui/`
  (`plugin.toml`, `init.js`, `model.js`, `panel.js`). It is a GUI plugin only: no server, TUI
  or web part, so `package.json` exports only `./gui-experimental`.
- GUI plugin code is Psychoscript/CommonJS that runs only in native OpenCode Desktop, and only
  from Desktop's own local server or a local plugin folder (`<data>/plugins/<id>/`,
  `opencode-desktop --plugin-dir`). A window attached to a remote server never loads it from that
  server, and OpenCode Web ignores it. Do not claim otherwise in the docs.
- The GUI half cannot be run on this host (no Desktop binary), so its tests are strict.
  `tests/contract.mjs` rejects any `ui.*` prop, spec key, service member or context member that
  the targeted OpenCode release does not declare, using
  `tests/contracts/opencode-plugin-contract.v2.6.7.json`. Never loosen the guard or edit that
  file by hand to make a test pass; regenerate it with `tests/tools/extract-contract.mjs`.
- `tests/contracts/plugin.schema.v2.6.7.json` is the release's own manifest schema, unchanged;
  its digest is recorded beside it. Take it again from the release when the release changes, and
  never edit it.
- The manifest declares contract 1.22. The host it was verified against, Desktop 2.6.7, declares
  1.23. Do not raise `contract` in `gui/plugin.toml` without regenerating the allowlist and
  re-verifying.
- Keep the scripts to syntax the built-in plugins use: the Psychoscript VM may lack `BigInt`,
  `Math.imul` and the like. Use `Server.EncodeUri`, not `encodeURIComponent`.
- A decision is sent with `delivery: "queue"`. Keep that: it stops the send from cutting into the
  agent's work.
- A batch of decisions is made once (`model.buildBatch`), written to the store before it leaves
  (the `outbox`), and kept until the server acknowledges it (`model.acknowledge`). A retry resends
  that message under that id; a decision made since is the next batch, never folded in. Do not
  derive the id from the tasks' timestamps, and do not match an acknowledgement by id alone: the
  first lets a retry get a second id, the second marks sent a task that was made anew under an old
  id. A Conflict (409) means the message is already on record.
- The panel is offered once in the side-panel picker, through its `session.panel` menu item, and
  registers with `launcher: false`. The host lists launcher panels and menu items side by side
  without merging them; `launcher: true` would list Tasks twice.
- Do not modify, delete, archive, or rename user sessions while testing.
- The Windows install route copies the four `gui/` files into
  `%APPDATA%\rune-opencode\plugins\opencode-tasks\`; `scripts/lab.sh` prints their SHA-256.

## Verification

```bash
npm test                                                            # the four suites, Node 24 or later
node tests/typecheck-gui.mjs --dts <opencode.d.ts> --tsc <tsc>      # against the release's real declarations
bash eval/evaluate.sh                                               # scripts/test.sh, and the type-check when OPENCODE_DTS is set
~/lab/bin/lab eval opencode-tasks
~/lab/bin/lab validate docs
```
