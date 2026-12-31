// The Todos tab of a session's side region: its items in the order the agent gave them, and a
// footer only while decisions wait to be sent. With no items, one quiet line. CommonJS, because
// OpenCode's Rune GUI plugin host loads gui/*.js as Psychoscript/CommonJS modules.
"use strict"

const ui = require("@opencode/ui")
const model = require("./model")

const EMPTY = "No todos need acceptance."
const MORE = "Show more ▸"
const LESS = "Show less ▾"
// A detail is at most 1000 characters by the tool's schema; an older stored one is cut to that, with a mark.
const DETAIL_LIMIT = 1000
const wholeDetail = (detail) => (detail.length > DETAIL_LIMIT ? `${detail.slice(0, DETAIL_LIMIT)}…` : detail)
const plural = model.plural

function itemView(view, env, sid, item) {
  const decided = item.status !== "pending"
  const key = `todos-${item.id}`
  // Closed, the to-do is one line of title and two of detail. A click on its text opens it wide, for
  // the whole title and detail, and a second click folds it; one to-do opened leaves the others closed.
  const open = env.isExpanded(sid, item.id)
  // Open, the title and the detail ask to wrap, and the text column may shrink to nothing: without
  // that a long line ran past the panel's edge and pushed the buttons out of view.
  const title = /** @type {UiTextProps} */ ({
    key: `${key}-title`,
    size: 13,
    weight: decided ? "regular" : "medium",
    color: decided ? "text-weak" : "text-base",
    truncate: !open,
    grow: 1,
  })
  if (open) title.wrap = true
  const lines = [ui.text(item.title, title)]
  if (item.detail !== undefined) {
    const detail = /** @type {UiTextProps} */ ({ key: `${key}-detail`, size: 12, color: "text-weak" })
    if (open) detail.wrap = true
    else detail.maxLines = 2
    lines.push(ui.text(open ? wholeDetail(item.detail) : item.detail, detail))
  }
  // One line under the text: the affordance at the left, and the time the to-do was added at the right,
  // when the to-do stores one. It takes no press of its own: the click stays on the text column.
  const meta = [ui.text(open ? LESS : MORE, { key: `${key}-toggle`, size: 11, color: "text-faint" })]
  const when = env.formatTime(item.createdAt)
  if (when !== "") meta.push(ui.text(`Added ${when}`, { key: `${key}-time`, size: 11, color: "text-faint" }))
  lines.push(ui.row({ key: `${key}-meta`, w: "full", gap: 8, justify: "between" }, meta))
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
    // The text alone takes the click. The buttons are its siblings, not its children, so Accept and
    // Reject decide without opening or folding the to-do.
    ui.col(
      {
        key: `${key}-text`,
        grow: 1,
        shrink: true,
        minW: 0,
        gap: 2,
        onPress: view.Handler(() => env.toggleExpanded(sid, item.id)),
        focusable: true,
        role: "button",
        cursor: "pointer",
        label: open ? "Fold this to-do back" : "Show the whole of this to-do",
        help: open ? "Fold the to-do back to one line of title and two of detail" : "Show the whole title and detail of this to-do",
      },
      lines,
    ),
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
  return ui.col({ key: "todos-footer", w: "full", gap: 0 }, [
    ui.divider(),
    ui.row({ key: "todos-footer-row", w: "full", gap: 8, px: 12, py: 8, align: "center" }, [
      ui.text(busy ? "Sending to the agent…" : failed ? "The last attempt failed. Nothing was sent." : "Not sent yet.", {
        key: "todos-footer-note",
        size: 12,
        color: failed ? "text-weak" : "text-faint",
        truncate: true,
        grow: 1,
      }),
      ui.button({
        key: "todos-send",
        text: action,
        variant: "primary",
        size: "small",
        disabled: busy,
        help: "Sends the accepted and rejected to-dos to the agent as one queued message",
        onPress: view.Handler(() => env.send(sid)),
      }),
    ]),
  ])
}

function emptyState() {
  return ui.col({ key: "todos-empty", w: "full", h: "full", justify: "center", align: "center", pad: 16 }, [
    ui.text(EMPTY, { key: "todos-empty-text", size: 12, color: "text-weak", textAlign: "center" }),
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
    if (index > 0) rows.push(ui.divider({ key: `todos-divider-${index}` }))
    rows.push(itemView(view, env, sid, item))
  })
  return ui.col({ key: "todos-root", w: "full", h: "full", gap: 0 }, [
    ui.col({ key: "todos-list", w: "full", grow: 1, gap: 0, scrollY: true }, rows),
    footer(view, env, sid, state),
  ])
}

/** Draws the tab. Memoized on the plugin's signal and the store's version, so it redraws as either moves. */
function render(view, props, env) {
  const sid = props.sessionId
  return view.Memo(`todos-${sid}`, `${env.refresh.Version()}:${env.todos.Version()}`, () => body(view, env, sid))
}

module.exports = { render, EMPTY }
