// Tasks: a task list an agent submits for explicit acceptance in the session's side panel.
//
// One tab per session in the side region (`AddPanel`), offered once in the panel picker through
// its `session.panel` menu item, with the count of pending items; a pill above the composer of a
// session with pending tasks; a command for the palette and `/tasks`; and three tools on the client `rune` MCP server: `tasks_request`, `tasks_status`
// and `tasks_clear`. Decisions go back to the agent as one queued prompt per batch, with a
// message id that is stable for the batch, so a retry never sends a second message.
//
// CommonJS, because OpenCode's Rune GUI plugin host loads gui/*.js as Psychoscript/CommonJS.

const plugin = require("@opencode/plugin")
const model = require("./model")
const panel = require("./panel")

const PANEL = "tasks"
const TOOL = {
  request: "tasks_request",
  status: "tasks_status",
  clear: "tasks_clear",
}

const REQUEST_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      minItems: 1,
      maxItems: 20,
      description: "The tasks to show, in order. A stored id keeps its decision and takes the new title and detail; a new id is a new pending task. At most 50 tasks are stored at once.",
      items: {
        type: "object",
        required: ["title"],
        properties: {
          id: {
            type: "string",
            maxLength: 64,
            description: "A slug that names the task across calls: a letter or digit, then lowercase letters, digits, \"_\" or \"-\". Omit it to get one from the title.",
          },
          title: { type: "string", minLength: 1, maxLength: 200, description: "The task in one line." },
          detail: { type: "string", maxLength: 1000, description: "Optional detail shown under the title. Leave it out to keep what a stored task already has." },
        },
        additionalProperties: false,
      },
    },
    replace: {
      type: "boolean",
      description: "true removes every stored task this call does not name. A decision on one of them that has not reached the agent yet waits in the panel's footer to be sent. Default false.",
    },
  },
  required: ["items"],
  additionalProperties: false,
}

module.exports = plugin.defineWindow((ctx) => {
  const Sessions = ctx.GetService("Sessions")
  const Store = ctx.GetService("Store")
  const Layout = ctx.GetService("Layout")
  const Toast = ctx.GetService("Toast")
  const Server = ctx.GetService("Server")
  const System = ctx.GetService("System")
  const Notifications = ctx.GetService("Notifications")
  const I18n = ctx.GetService("I18n")

  const tasks = Store.SessionValue("tasks", model.defaultState())
  const refresh = ctx.CreateSignal()
  // The panel picker's Tasks row is one menu item; its title is fixed at registration in the
  // host, so it is withdrawn and added again when the routed session's pending count changes.
  /** @type {string | null} */
  let menuTitle = null
  /** @type {Contribution | null} */
  let menuHandle = null
  // Per session, while its decisions are on their way: the guard against a second send.
  const inFlight = new Map()
  // Per session, when its last attempt failed: the footer then offers a retry.
  const failed = new Map()
  // Per session and task, for as long as this window holds the plugin: the tasks the user opened
  // wide by a click on their text. A view of the moment, kept out of the store: nothing to carry
  // to another window, and nothing for the agent to read.
  const expanded = new Set()
  function isExpanded(sid, id) {
    return expanded.has(`${sid}::${id}`)
  }
  function toggleExpanded(sid, id) {
    const key = `${sid}::${id}`
    if (expanded.has(key)) expanded.delete(key)
    else expanded.add(key)
    refresh.Fire()
  }

  // A task's time as the host writes dates, for a stored time that is one; a task stored without a
  // time (an older one, at 0) shows none, never 1970.
  function formatTime(ms) {
    return typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? I18n.Date(ms, "monthDayTime") : ""
  }

  tasks.Changed.Connect(() => refresh.Fire())

  function state(sid) {
    return model.normalizeState(tasks.Get(sid))
  }

  function save(sid, next) {
    tasks.Set(sid, next)
    refresh.Fire()
  }

  function pending(sid) {
    return model.counts(state(sid)).pending
  }

  function open(sid) {
    Layout.OpenPanel(PANEL, { sessionId: sid })
  }

  function routedId() {
    const routed = Sessions.Routed()
    return routed ? routed.id : null
  }

  // The session a send needs, for the server it belongs to. An id the app does not hold may
  // still be listed under another server.
  function sessionById(sid) {
    const direct = Sessions.Get(sid)
    if (direct) return direct
    try {
      return Sessions.List({ server: "*" }).find((session) => session.id === sid) || null
    } catch (error) {
      return null
    }
  }

  function sending(sid) {
    return inFlight.has(sid)
  }

  function failedSend(sid) {
    return failed.get(sid) === true
  }

  // Sends what the server has not acknowledged: the batch already made, again under its own id,
  // or a new one made from the decisions that have not gone. It does nothing while a send for
  // the session is on its way, so two clicks, or a click beside the automatic send, never send
  // twice. A batch is kept, with its message and its id, until the server acknowledges it, and
  // the decisions made since wait for the next one: a retry can then never carry a decision the
  // server already has under a second id.
  function send(sid) {
    if (inFlight.has(sid)) return false
    const current = state(sid)
    const batch = current.outbox || model.buildBatch(sid, current, System.Now())
    if (!batch) return false
    const session = sessionById(sid)
    if (!session) {
      // Nothing left the window, and nothing will until the session is back: that is a failed
      // attempt, and the footer says so, with the retry.
      failed.set(sid, true)
      Toast.Error("Tasks: could not send decisions", "The session is no longer open.")
      refresh.Fire()
      return false
    }
    // Written down before anything leaves: a lost answer, or a restart, retries the same message.
    if (!current.outbox) save(sid, model.withOutbox(current, batch))
    const body = { id: batch.id, text: batch.text, delivery: "queue" }
    inFlight.set(sid, true)
    failed.set(sid, false)
    task.spawn(async () => {
      /** @type {ServerResponse<any> | null} */
      let response = null
      /** @type {string | null} */
      let problem = null
      try {
        response = await Server.RequestAsync("POST", `/api/session/${Server.EncodeUri(sid)}/prompt`, body, { server: session.serverId })
      } catch (error) {
        problem = error instanceof Error ? error.message : String(error)
      }
      try {
        // A Conflict means the message id is already on record: an earlier attempt of this batch
        // landed, so this batch is sent.
        const ok = !!response && (response.ok || response.status === 409)
        if (ok) {
          failed.set(sid, false)
          // Only a task that still holds the decision the batch carried is marked sent.
          save(sid, model.acknowledge(state(sid), batch, System.Now()).state)
          return
        }
        if (!problem && response) problem = response.error ? `${response.error} (HTTP ${response.status})` : `the server answered ${response.status}`
        failed.set(sid, true)
        Toast.Error("Tasks: could not send decisions", problem || "The decisions stay here; try again.")
        refresh.Fire()
      } finally {
        inFlight.delete(sid)
        // A decision made while this send was on its way is the next batch. When nothing else is
        // pending, it goes out by itself, as the automatic send would have it.
        const now = state(sid)
        if (!inFlight.has(sid) && now.outbox === null && model.counts(now).pending === 0 && model.unsentDecisions(now).length > 0 && !failed.get(sid)) {
          send(sid)
        } else {
          refresh.Fire()
        }
      }
    })
    return true
  }

  // One click on Accept or Reject. When that was the last pending item, the decisions go out
  // by themselves; until then the footer's button sends them early.
  function decide(sid, id, status) {
    save(sid, model.decide(state(sid), id, status, System.Now()))
    if (pending(sid) === 0) send(sid)
  }

  const env = {
    refresh,
    tasks,
    state,
    decide,
    send,
    sending,
    failed: failedSend,
    isExpanded,
    toggleExpanded,
    formatTime,
  }

  // Above the composer of a session with pending tasks: a pill that says how many, and opens the
  // panel when clicked. With none it is nothing: `show` answers null, and the composer keeps its
  // own height. It reads the store, so it changes with every request, decision and clear, in
  // every window; the plugin's signal is read too, so a send's outcome redraws it as well.
  ctx.AddComposerPill({
    id: PANEL,
    order: 12,
    show(props) {
      const sid = props ? props.sessionId : ""
      if (!sid) return null
      refresh.Version()
      const count = pending(sid)
      if (count === 0) return null
      const label = model.pillLabel(count)
      return { label, icon: "circle-check", tone: "warning", title: `Open the Tasks panel: ${label}` }
    },
    run(props) {
      const sid = props ? props.sessionId : ""
      if (sid) open(sid)
    },
  })

  ctx.AddPanel({
    id: PANEL,
    title: "Tasks",
    description: "Items waiting for your acceptance",
    icon: "circle-check",
    order: 12,
    // Offered through the menu item below, once, with its count; a launcher panel would be
    // listed beside that item.
    launcher: false,
    tabTitle(sid) {
      const n = pending(sid)
      return n > 0 ? `Tasks (${n})` : "Tasks"
    },
    render(view, props) {
      return panel.render(view, props, env)
    },
  })

  // The panel picker's Tasks row, beside Review, Browser, Terminal, Open file and Media: `Tasks`
  // with the pending count in its label, `Tasks (N)`, once there are any; a tick while the tab
  // is open. The host takes the title as a fixed string, so the one row is replaced when the
  // routed session's count changes (a store change or a switch of routed session).
  function syncMenu() {
    const sid = routedId()
    const n = sid ? pending(sid) : 0
    const title = n > 0 ? `Tasks (${n})` : "Tasks"
    if (title === menuTitle) return
    if (menuHandle) menuHandle.Withdraw()
    menuTitle = title
    menuHandle = ctx.AddMenuItem({
      menu: "session.panel",
      id: PANEL,
      title,
      icon: "circle-check",
      order: 12,
      opened(sid) {
        return Layout.PanelState(PANEL, sid) !== "closed"
      },
      run(sid) {
        const target = typeof sid === "string" && sid !== "" ? sid : routedId()
        if (target) open(target)
      },
    })
  }
  syncMenu()
  tasks.Changed.Connect(syncMenu)
  Sessions.RoutedChanged.Connect(syncMenu)

  ctx.AddCommand({
    id: "toggle",
    title: "Tasks: show or hide the tasks panel",
    description: "Open the tasks of this session in the side panel, or close the tab when it shows",
    keywords: "tasks todo accept reject decisions panel",
    group: "View",
    section: "session",
    requiresSession: true,
    slash: { name: "tasks" },
    run() {
      const sid = routedId()
      if (sid) Layout.TogglePanel(PANEL, { sessionId: sid })
    },
  })

  ctx.AddMcpTool({
    name: TOOL.request,
    description:
      "Show a task list in the session's Tasks panel for the user to accept or reject by click, and return at once: up to 20 tasks per call, at most 50 stored. A stored id keeps its decision and takes the new title and detail; a new id is a new pending task; replace: true drops every task the call does not name. The panel opens for the session. Decisions come back later as one queued user message; nothing waits here.",
    inputSchema: REQUEST_SCHEMA,
    call(args, context) {
      // A subagent's call belongs to the session it is working for, the one open in the window.
      const sid = context.targetSessionId || context.sessionId
      const result = model.applyRequest(state(sid), args, System.Now(), sid)
      save(sid, result.state)
      open(sid)
      const tally = model.counts(result.state)
      // Only what is new asks for attention: a request that only updates stored tasks, or adds
      // nothing pending, is quiet. A notification that fails is no reason to fail the request.
      if (result.added.length > 0 && tally.pending > 0) {
        const session = sessionById(sid)
        try {
          Notifications.Notify(model.notification(sid, tally.pending, result.added, session ? session.serverId : undefined))
        } catch (error) {
          console.warn("[tasks] could not notify", error instanceof Error ? error.message : String(error))
        }
      }
      return {
        sessionId: sid,
        state: tally.pending > 0 ? "pending" : "decided",
        added: result.added,
        updated: result.updated,
        removed: result.removed,
        items: model.summary(result.state),
        counts: tally,
      }
    },
  })

  ctx.AddMcpTool({
    name: TOOL.status,
    description: "Read the session's tasks: each with its id, title, detail, decision and whether that decision has reached the agent, and the counts. Changes nothing.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    call(args, context) {
      const sid = context.targetSessionId || context.sessionId
      const current = state(sid)
      return { sessionId: sid, items: model.summary(current), counts: model.counts(current) }
    },
  })

  ctx.AddMcpTool({
    name: TOOL.clear,
    description:
      "Empty the session's Tasks panel. With resolvedOnly: true, only the tasks already accepted or rejected go and the pending ones stay. Returns how many were removed. A decision that has not reached the agent yet is never dropped: it waits in the panel's footer to be sent, and a task decided while an earlier batch is still waiting stays listed until its turn.",
    inputSchema: {
      type: "object",
      properties: { resolvedOnly: { type: "boolean", description: "Remove only the tasks already decided. Default false: remove all." } },
      additionalProperties: false,
    },
    call(args, context) {
      const sid = context.targetSessionId || context.sessionId
      const result = model.clear(state(sid), args, System.Now(), sid)
      save(sid, result.state)
      return { sessionId: sid, removed: result.removed, counts: model.counts(result.state) }
    },
  })

  console.log("[tasks] loaded", ctx.id, ctx.contract)
})
