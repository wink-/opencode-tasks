// The Tasks tab of a session's side region: its items in the order the agent gave them, and a
// footer only while decisions wait to be sent. With no items, one quiet line. CommonJS, because
// OpenCode's Rune GUI plugin host loads gui/*.js as Psychoscript/CommonJS modules.
"use strict"

const ui = require("@opencode/ui")
const model = require("./model")

const EMPTY = "No tasks need acceptance."

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

function itemView(view, env, sid, item) {
  const decided = item.status !== "pending"
  const key = `tasks-${item.id}`
  const lines = [
    ui.text(item.title, {
      key: `${key}-title`,
      size: 13,
      weight: decided ? "regular" : "medium",
      color: decided ? "text-weak" : "text-base",
      truncate: true,
      grow: 1,
    }),
  ]
  if (item.detail !== undefined) {
    lines.push(ui.text(item.detail, { key: `${key}-detail`, size: 12, color: "text-weak", maxLines: 2 }))
  }
  // A pending item asks for a click on one of two buttons; a decided one shows what was decided
  // and whether that has reached the agent.
  const side = decided
    ? [
        ui.badge({
          key: `${key}-status`,
          text: item.status === "accepted" ? "Accepted" : "Rejected",
          variant: item.status === "accepted" ? "success" : "danger",
        }),
        ui.text(item.sent ? "Sent" : "Not sent yet", {
          key: `${key}-sent`,
          size: 11,
          color: item.sent ? "text-faint" : "text-weak",
        }),
      ]
    : [
        ui.button({
          key: `${key}-accept`,
          text: "Accept",
          variant: "primary",
          size: "small",
          onPress: view.Handler(() => env.decide(sid, item.id, "accepted")),
        }),
        ui.button({
          key: `${key}-reject`,
          text: "Reject",
          variant: "outline",
          size: "small",
          onPress: view.Handler(() => env.decide(sid, item.id, "rejected")),
        }),
      ]
  return ui.row({ key, w: "full", gap: 10, px: 12, py: 8, align: "start" }, [
    ui.col({ key: `${key}-text`, grow: 1, gap: 2 }, lines),
    ui.row({ key: `${key}-side`, gap: 8, align: "center", shrink: false }, side),
  ])
}

// Shown only while a decision has not reached the agent: a count, and the way to send it now.
// The count is what the next send carries: the batch already made, or all that is unsent.
function footer(view, env, sid, state) {
  const count = state.outbox ? state.outbox.items.length : model.counts(state).unsent
  if (count === 0) return null
  const unsent = count
  const busy = env.sending(sid)
  const failed = env.failed(sid)
  const action = busy ? "Sending…" : failed ? `Retry sending ${plural(unsent, "decision")}` : `Send ${plural(unsent, "decision")}`
  return ui.col({ key: "tasks-footer", w: "full", gap: 0 }, [
    ui.divider(),
    ui.row({ key: "tasks-footer-row", w: "full", gap: 8, px: 12, py: 8, align: "center" }, [
      ui.text(busy ? "Sending to the agent…" : failed ? "The last attempt failed. Nothing was sent." : "Not sent yet.", {
        key: "tasks-footer-note",
        size: 12,
        color: failed ? "text-weak" : "text-faint",
        truncate: true,
        grow: 1,
      }),
      ui.button({
        key: "tasks-send",
        text: action,
        variant: "primary",
        size: "small",
        disabled: busy,
        help: "Sends the accepted and rejected tasks to the agent as one queued message",
        onPress: view.Handler(() => env.send(sid)),
      }),
    ]),
  ])
}

function emptyState() {
  return ui.col({ key: "tasks-empty", w: "full", h: "full", justify: "center", align: "center", pad: 16 }, [
    ui.text(EMPTY, { key: "tasks-empty-text", size: 12, color: "text-weak", textAlign: "center" }),
  ])
}

// The list, and under it the footer while a decision waits for the server. A batch that was not
// acknowledged keeps its footer even when the list has been cleared since: the decisions were
// made, and this is the only place they can be sent from.
function body(view, env, sid) {
  const state = env.state(sid)
  const rows = []
  if (state.items.length === 0) rows.push(emptyState())
  state.items.forEach((item, index) => {
    if (index > 0) rows.push(ui.divider({ key: `tasks-divider-${index}` }))
    rows.push(itemView(view, env, sid, item))
  })
  return ui.col({ key: "tasks-root", w: "full", h: "full", gap: 0 }, [
    ui.col({ key: "tasks-list", w: "full", grow: 1, gap: 0, scrollY: true }, rows),
    footer(view, env, sid, state),
  ])
}

/** Draws the tab. Memoized on the plugin's signal and the store's version, so it redraws as either moves. */
function render(view, props, env) {
  const sid = props.sessionId
  return view.Memo(`tasks-${sid}`, `${env.refresh.Version()}:${env.tasks.Version()}`, () => body(view, env, sid))
}

module.exports = { render, EMPTY }
