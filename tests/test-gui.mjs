import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import vm from "node:vm"
import { loadContract } from "./contract.mjs"

function loadCommonJS(rel, resolveImport) {
  const file = fileURLToPath(new URL(rel, import.meta.url))
  const code = readFileSync(file, "utf8")
  const module = { exports: {} }
  const fn = new vm.Script(`(function (module, exports, require, task, console) {\n${code}\n})`, { filename: file }).runInThisContext()
  fn(module, module.exports, resolveImport, globalThis.__todosHarnessTask, { log() {}, warn: (...parts) => warns.push(parts.join(" ")), error: console.error })
  return module.exports
}

// GUI plugin harness test
//
// The mock host is strict. Every `ui.*` props object, spec object, service member and context
// member goes through tests/contract.mjs, which accepts only what the targeted OpenCode release
// declares. A permissive mock is how a plugin passes here and does nothing in the app.
const contract = loadContract()
const plain = (value) => JSON.parse(JSON.stringify(value))
// What the plugin warns about. A notification that fails is warned of and swallowed, so that a
// request never fails for it; in the harness that must never have happened.
const warns = []

const sessions = [
  { id: "ses_1", serverId: "local", directory: "/a", title: "First session" },
  { id: "ses_2", serverId: "streetcats", directory: "/b", title: "Remote session" },
  { id: "ses_3", serverId: "local", directory: "/c", title: "Third session" },
]
let routed = sessions[0]
const routedChanged = signal()
function routeTo(session) {
  routed = session
  routedChanged.Fire(session)
}
let clock = 1000
const toasts = []
const opened = [] // every Layout call: [method, panelId, options]
const requests = [] // every Server.RequestAsync call: [method, path, body, options]
const notifications = [] // every Notifications.Notify call: the spec
// Every todos_request call so far that stored a new pending task: the calls that should notify.
let addedRequests = 0
const panelState = new Map() // `${panelId}|${sessionId}` -> "open" | "closed"
let respond = () => ({ ok: true, status: 200, json: {} })
const spawned = []
// The store outlives a context, as the persisted one outlives a window: a second context loads it.
const store = new Map() // sessionId -> value
let version = 0
const storeChanged = signal()
globalThis.__todosHarnessTask = { spawn(fn) { const running = fn(); spawned.push(running); return running } }

function signal() {
  const listeners = new Set()
  return {
    Connect(cb) { listeners.add(cb); return { Disconnect() { listeners.delete(cb) } } },
    Fire(...args) { for (const cb of [...listeners]) cb(...args) },
  }
}

// Names the plugin's call site in a contract violation, such as `gui/init.js:251`.
function site() {
  const frame = new Error().stack.split("\n").find((line) => /\/gui\/[a-z]+\.js:/.test(line))
  const at = frame && /gui\/[a-z]+\.js:(\d+:\d+)/.exec(frame)
  return at ? `gui/x.js:${at[1]}` : "gui"
}
function fileOf() {
  const frame = new Error().stack.split("\n").find((line) => /\/gui\/[a-z]+\.js:/.test(line))
  const at = frame && /\/(gui\/[a-z]+\.js):/.exec(frame)
  return at ? at[1] : "gui/init.js"
}

function createContext() {
  const panels = []
  const commands = []
  const menuItems = []
  const tools = []
  const pills = []
  const services = (name) => {
    if (name === "Sessions") {
      return {
        Get(id) { return sessions.find((session) => session.id === id) || null },
        List(options) { return options && options.server === "*" ? sessions.slice() : sessions.filter((session) => session.serverId === "local") },
        Routed: () => routed,
        RoutedChanged: routedChanged,
      }
    }
    if (name === "Store") {
      return {
        SessionValue(storeName, initial) {
          assert.equal(storeName, "todos")
          return {
            Get(sid) { return store.has(sid) ? plain(store.get(sid)) : plain(initial) },
            Set(sid, value) {
              const next = plain(value)
              if (store.has(sid) && JSON.stringify(store.get(sid)) === JSON.stringify(next)) return
              store.set(sid, next); version++; storeChanged.Fire(sid, plain(next))
            },
            Version: () => version,
            Changed: storeChanged,
          }
        },
      }
    }
    if (name === "Layout") {
      const stateOf = (panelId, sid) => panelState.get(`${panelId}|${sid}`) || "closed"
      return {
        OpenPanel(panelId, options) { contract.spec("openPanel", options, site()); opened.push(["OpenPanel", panelId, options]); panelState.set(`${panelId}|${options && options.sessionId}`, "open") },
        TogglePanel(panelId, options) { contract.spec("openPanel", options, site()); opened.push(["TogglePanel", panelId, options]); panelState.set(`${panelId}|${options && options.sessionId}`, stateOf(panelId, options && options.sessionId) === "open" ? "closed" : "open") },
        ClosePanel(panelId, options) { contract.spec("openPanel", options, site()); opened.push(["ClosePanel", panelId, options]); panelState.set(`${panelId}|${options && options.sessionId}`, "closed") },
        PanelState: stateOf,
      }
    }
    if (name === "Toast") {
      return {
        Info: (title, description) => toasts.push(["info", title, description]),
        Success: (title, description) => toasts.push(["success", title, description]),
        Error: (title, description) => toasts.push(["error", title, description]),
      }
    }
    if (name === "Server") {
      return {
        async RequestAsync(method, path, body, options) {
          contract.spec("serverRequest", options || {}, site())
          requests.push([method, path, plain(body), plain(options)])
          return respond()
        },
        EncodeUri: (text) => encodeURIComponent(text),
      }
    }
    if (name === "Notifications") {
      return {
        Notify(spec) { contract.spec("notification", spec, site()); notifications.push(plain(spec)) },
      }
    }
    // The host's date formatting, as a fixed string: the time shown is the one stored, in the style asked for.
    if (name === "I18n") return { Date: (ms, style) => `mock-date(${ms},${style})` }
    if (name === "System") return { Now: () => clock, RandomId: () => `id-${Math.random()}` }
    throw new Error(`missing service ${name}`)
  }
  const base = {
    id: "opencode-todos",
    contract: "1.22",
    CreateSignal() {
      let v = 0
      const s = signal()
      return { ...s, Version: () => v, Fire(...args) { v++; s.Fire(...args) } }
    },
    GetService(name) { return contract.service(name, services(name), site()) },
    AddPanel(spec) { contract.spec("panel", spec, site()); panels.push(spec); return { Withdraw() {} } },
    AddCommand(spec) { contract.spec("command", spec, site()); if (spec.slash) contract.spec("slash", spec.slash, site()); commands.push(spec); return { Withdraw() {} } },
    AddMenuItem(spec) {
      contract.spec("menuItemSessionPanel", spec, site())
      menuItems.push(spec)
      return {
        Withdraw() {
          const index = menuItems.indexOf(spec)
          if (index >= 0) menuItems.splice(index, 1)
        },
      }
    },
    AddMcpTool(spec) {
      contract.spec("mcpTool", spec, site())
      if (spec.name === "todos_request") {
        const call = spec.call
        spec.call = (args, context) => {
          const out = call(args, context)
          if (out && out.added.length > 0 && out.counts.pending > 0) addedRequests++
          return out
        }
      }
      tools.push(spec)
      return { Withdraw() {} }
    },
    AddComposerPill(spec) { contract.spec("composerPill", spec, site()); pills.push(spec); return { Withdraw() {} } },
  }
  return { ctx: contract.context(base, "gui/init.js"), panels, commands, menuItems, tools, pills, store }
}

const ui = new Proxy({}, {
  get(_target, name) {
    if (typeof name !== "string") return undefined
    return (first, ...args) => {
      const where = `${fileOf()}:1`
      // `ui.text(content, props, ...args)` takes its props second; every other node first.
      if (name === "text") {
        const props = args.length ? args[0] : {}
        contract.ui("text", props, where)
        return { type: "text", content: first, props: props || {} }
      }
      const props = first && typeof first === "object" && !Array.isArray(first) ? first : {}
      contract.ui(name, props, where)
      const children = Array.isArray(args[args.length - 1]) ? args[args.length - 1] : Array.isArray(first) ? first : []
      return { type: name, props, children }
    }
  },
})

const model = loadCommonJS("../gui/model.js", () => { throw new Error("the model requires nothing") })
const resolvePlugin = (id) => {
  if (id === "@opencode/plugin") return { defineWindow: (setup) => ({ __setup: setup }) }
  if (id === "@opencode/ui") return ui
  if (id === "./model") return model
  if (id === "./panel") return loadCommonJS("../gui/panel.js", resolvePlugin)
  throw new Error(`unexpected require ${id}`)
}
const entry = loadCommonJS("../gui/init.js", resolvePlugin)

// --- registration --------------------------------------------------------------------------------------
const first = createContext()
entry.__setup(first.ctx)
assert.equal(first.panels.length, 1)
const panel = first.panels[0]
assert.equal(panel.id, "todos")
assert.equal(panel.title, "Todos")
assert.equal(panel.icon, "circle-check")
assert.equal(panel.order, 12)
assert.equal(panel.launcher, false, "the picker row comes from the menu item; a launcher panel would be listed twice")
assert.equal(typeof panel.tabTitle, "function")
assert.equal(typeof panel.render, "function")
assert.equal(first.menuItems.length, 1)
const menu = () => {
  assert.equal(first.menuItems.length, 1, "one picker row: a replaced item withdraws the last")
  return first.menuItems[0]
}
assert.deepEqual([menu().menu, menu().id, menu().title, menu().icon, menu().order], ["session.panel", "todos", "Todos", "circle-check", 12])
for (const member of ["opened", "run"]) assert.equal(typeof menu()[member], "function", `the menu item ${member}()`)
assert.equal(menu().detail, undefined, "the count is in the title, not a description")
assert.equal(first.commands.length, 1)
const command = first.commands[0]
assert.equal(command.requiresSession, true)
assert.equal(command.bind, undefined, "no default keybind: it would take a shortcut from the user")
assert.deepEqual(command.slash, { name: "todo" })
assert.equal(command.slash.name, "todo", "the slash command is /todo (the command id stays toggle)")
assert.deepEqual(first.tools.map((tool) => tool.name), ["todos_request", "todos_status", "todos_clear"])
// The composer pill: one, registered once. What it hands back is checked against the view's contract.
assert.equal(first.pills.length, 1)
assert.equal(first.pills[0].id, "todos")
assert.equal(typeof first.pills[0].show, "function")
assert.equal(typeof first.pills[0].run, "function")
assert.equal(first.pills[0].renderMenu, undefined, "no menu: a click runs `run`")
function pillView(context, props) {
  const view = context.pills[0].show(props)
  return view ? contract.spec("composerPillView", view, "tests/test-gui.mjs") : view
}
const tool = (name) => first.tools.find((entry_) => entry_.name === name)
for (const spec of first.tools) {
  assert.equal(spec.inputSchema.type, "object", `${spec.name}: its arguments are an object`)
  assert.equal(spec.inputSchema.additionalProperties, false, `${spec.name}: an unknown argument is refused by the schema`)
}
const as = (sessionId, targetSessionId = sessionId) => ({ sessionId, directory: "/a", targetSessionId })
const state = (context, sid) => context.store.get(sid) || { items: [] }

const view = { Memo(_key, _version, build) { return build() }, Handler: (cb) => cb }
const render = (context, sid) => context.panels[0].render(view, { sessionId: sid, directory: "/a", active: true, placement: "side", width: 320, height: 600 })
function find(node, type) {
  if (!node || typeof node !== "object") return []
  const out = node.type === type ? [node] : []
  for (const child of node.children || []) out.push(...find(child, type))
  return out
}
// What a reader sees: the text nodes, then the badges' texts.
const texts = (tree) => [...find(tree, "text").map((node) => node.content), ...find(tree, "badge").map((node) => node.props.text)]
const buttons = (tree) => find(tree, "button").map((node) => node.props.text)
const button = (tree, key) => find(tree, "button").find((node) => node.props.key === key)
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)) }
const settled = async () => { await flush(); await Promise.all(spawned.splice(0).map((p) => p.catch(() => {}))); await flush() }
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r }); return { promise, resolve } }

// --- the 0.1.8 rename: the command is /todo, and the wording the user sees says Todos ---------------------
{
  assert.equal(command.slash.name, "todo", "the slash command is /todo")
  assert.equal(command.title, "Todos: show or hide the to-do panel")
  assert.equal(command.description, "Open this session's todos — the to-do list agents submitted for you — in the side panel, or close the tab when it shows")
  assert.equal(panel.title, "Todos", "the side panel is named Todos")
  // The pill and the picker row carry the new wording, with the count when one waits.
  const props = { sessionId: "ses_3", directory: "/c" }
  assert.equal(pillView(first, props), null, "no to-dos yet: no pill")
  tool("todos_request").call({ items: [{ id: "renamed", title: "Rename me" }] }, as("ses_3"))
  assert.deepEqual(pillView(first, props), {
    label: "1 todo for you",
    icon: "circle-check",
    tone: "warning",
    title: "Open the Todos panel: 1 todo for you",
  }, "the pill's wording is the new one")
  routeTo(sessions[2])
  assert.equal(menu().title, "Todos (1)", "the picker row says Todos with the count")
  routeTo(sessions[0])
  assert.equal(menu().title, "Todos", "and plain Todos with none pending here")
  assert.equal(panel.tabTitle("ses_3"), "Todos (1)", "the tab title says Todos with the count")
  tool("todos_clear").call({}, as("ses_3"))
  assert.equal(pillView(first, props), null, "cleared: no pill again")
}

// --- the empty state ------------------------------------------------------------------------------------
{
  let tree = render(first, "ses_1")
  assert.deepEqual(texts(tree), ["No todos need acceptance."], "nothing but one quiet line")
  assert.deepEqual(buttons(tree), [], "no button, no footer, no helper text")
  assert.equal(tree.children.filter(Boolean).length, 1, "the empty state alone")
  assert.equal(panel.tabTitle("ses_1"), "Todos")
  assert.equal(menu().title, "Todos", "no pending tasks: the picker row carries no count")
  assert.equal(menu().opened("ses_1"), false)
  assert.equal(menu().when, undefined, "offered in every session")
}

// --- a request adds items and opens the panel -----------------------------------------------------------
{
  const out = tool("todos_request").call({ items: [{ id: "fix-login", title: "Fix the login", detail: "The button does nothing" }, { title: "Write tests" }] }, as("ses_1"))
  assert.equal(out.state, "pending")
  assert.deepEqual(out.added, ["fix-login", "write-tests"])
  assert.deepEqual([out.updated, out.removed], [[], 0])
  assert.deepEqual(out.counts, { total: 2, pending: 2, accepted: 0, rejected: 0, unsent: 0 })
  assert.equal(out.sessionId, "ses_1")
  assert.deepEqual(opened.at(-1), ["OpenPanel", "todos", { sessionId: "ses_1" }])
  assert.equal(requests.length, 0, "a request sends nothing")
  assert.deepEqual(state(first, "ses_1").items.map((i) => [i.id, i.status, i.sent]), [["fix-login", "pending", false], ["write-tests", "pending", false]])
  assert.equal(panel.tabTitle("ses_1"), "Todos (2)")
  assert.equal(menu().title, "Todos (2)", "the picker row carries the count in parentheses")
  assert.equal(menu().opened("ses_1"), true)
  routeTo(sessions[1])
  assert.equal(menu().title, "Todos", "another routed session with nothing pending drops the count")
  routeTo(sessions[0])
  assert.equal(menu().title, "Todos (2)", "and switching back restores it")

  let tree = render(first, "ses_1")
  const added = (id) => `Added mock-date(${state(first, "ses_1").items.find((i) => i.id === id).createdAt},monthDayTime)`
  assert.deepEqual(texts(tree).slice(0, 5), ["Fix the login", "The button does nothing", "Show more ▸", added("fix-login"), "Write tests"])
  assert.deepEqual(buttons(tree), ["Accept", "Reject", "Accept", "Reject"], "each pending item asks for one of two clicks; there is no Accept all")
  assert.equal(button(tree, "todos-send"), undefined, "nothing to send yet: no footer")
  assert.equal(texts(tree).some((text) => /accept all|helper|click to/i.test(text)), false)
}

// --- a decision on one of two items waits for the footer's button ----------------------------------------
{
  clock = 2000
  button(render(first, "ses_1"), "todos-fix-login-accept").props.onPress()
  assert.deepEqual(state(first, "ses_1").items.map((i) => [i.id, i.status, i.sent]), [["fix-login", "accepted", false], ["write-tests", "pending", false]])
  assert.equal(requests.length, 0, "one item is still pending: nothing is sent by itself")
  let tree = render(first, "ses_1")
  assert.deepEqual(buttons(tree), ["Accept", "Reject", "Send 1 decision"], "the other item still asks; the footer offers to send the one decision now")
  assert.ok(texts(tree).includes("Accepted") && texts(tree).includes("Not sent yet"), "a decided item shows its decision and that it has not gone")
  assert.ok(texts(tree).includes("Not sent yet."), "the footer says plainly that the decision has not gone")
  assert.equal(button(tree, "todos-fix-login-accept"), undefined, "a decided item asks no more")
  assert.equal(panel.tabTitle("ses_1"), "Todos (1)", "the count is of pending items")
  assert.equal(menu().title, "Todos (1)")

  // The button sends the one decision, queued, to the session's server.
  button(tree, "todos-send").props.onPress()
  await settled()
  assert.equal(requests.length, 1)
  const [method, path, body, options] = requests[0]
  assert.equal(method, "POST")
  assert.equal(path, "/api/session/ses_1/prompt")
  // The body is exactly what the prompt route takes: a message id, the text, and the delivery.
  assert.deepEqual(body, { id: body.id, text: "Todos decisions: Accepted: fix-login Fix the login.", delivery: "queue" })
  assert.deepEqual(Object.keys(body).sort(), ["delivery", "id", "text"])
  assert.match(body.id, /^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/, "the server's own message id shape")
  assert.deepEqual(options, { server: "local" })
  assert.deepEqual(state(first, "ses_1").items.map((i) => [i.id, i.status, i.sent]), [["fix-login", "accepted", true], ["write-tests", "pending", false]])
  tree = render(first, "ses_1")
  assert.ok(texts(tree).includes("Sent"), "the item shows that its decision has gone")
  assert.equal(button(tree, "todos-send"), undefined, "nothing unsent: no footer")
}

// --- the last pending item's decision goes out by itself --------------------------------------------------
{
  clock = 3000
  button(render(first, "ses_1"), "todos-write-tests-reject").props.onPress()
  await settled()
  assert.equal(requests.length, 2)
  const body = requests[1][2]
  assert.equal(body.text, "Todos decisions: Rejected: write-tests Write tests.")
  assert.notEqual(body.id, requests[0][2].id, "another batch, another message")
  assert.equal(panel.tabTitle("ses_1"), "Todos")
  assert.equal(menu().title, "Todos", "no pending items left: the count leaves the title")
  assert.deepEqual(state(first, "ses_1").items.map((i) => i.sent), [true, true], "decided items stay listed, marked sent, until the agent clears them")
}

// --- a failed send keeps the decisions and retries with the same message id --------------------------------
{
  tool("todos_request").call({ items: [{ id: "deploy", title: "Deploy" }] }, as("ses_1"))
  respond = () => ({ ok: false, status: 503, text: "busy", error: "Service Unavailable" })
  button(render(first, "ses_1"), "todos-deploy-accept").props.onPress()
  await settled()
  assert.equal(requests.length, 3)
  assert.deepEqual(toasts.at(-1).slice(0, 2), ["error", "Todos: could not send decisions"])
  assert.match(toasts.at(-1)[2], /503/)
  assert.deepEqual(state(first, "ses_1").items.map((i) => [i.id, i.sent]), [["fix-login", true], ["write-tests", true], ["deploy", false]])
  let tree = render(first, "ses_1")
  assert.deepEqual(buttons(tree), ["Retry sending 1 decision"], "the footer offers the retry")
  assert.ok(texts(tree).includes("The last attempt failed. Nothing was sent."))
  const failedId = requests[2][2].id
  // A thrown error is the same: nothing sent, a toast, the retry offered.
  respond = () => { throw new Error("socket closed") }
  button(tree, "todos-send").props.onPress()
  await settled()
  assert.equal(requests.length, 4)
  assert.match(toasts.at(-1)[2], /socket closed/)
  assert.equal(requests[3][2].id, failedId, "the retry of a batch reuses its message id")
  // The retry that gets through marks it sent.
  respond = () => ({ ok: true, status: 200, json: {} })
  button(render(first, "ses_1"), "todos-send").props.onPress()
  await settled()
  assert.equal(requests.length, 5)
  assert.equal(requests[4][2].id, failedId)
  assert.deepEqual(state(first, "ses_1").items.map((i) => [i.id, i.sent]).at(-1), ["deploy", true])
  assert.equal(button(render(first, "ses_1"), "todos-send"), undefined)
}

// --- a Conflict is a send that already landed -------------------------------------------------------------
{
  tool("todos_request").call({ items: [{ id: "audit", title: "Audit" }] }, as("ses_1"))
  respond = () => ({ ok: false, status: 409, text: "Prompt message ID conflicts with an existing durable record" })
  button(render(first, "ses_1"), "todos-audit-reject").props.onPress()
  await settled()
  assert.deepEqual(state(first, "ses_1").items.map((i) => [i.id, i.sent]).at(-1), ["audit", true])
  assert.equal(toasts.length, 2, "no error toast for a Conflict")
}

// --- two sends never go at once, and a decision made in flight starts the next batch ----------------------
{
  const before = requests.length
  tool("todos_request").call({ items: [{ id: "one", title: "One" }, { id: "two", title: "Two" }, { id: "three", title: "Three" }] }, as("ses_1"))
  button(render(first, "ses_1"), "todos-one-accept").props.onPress()
  button(render(first, "ses_1"), "todos-two-accept").props.onPress()
  const gate = deferred()
  respond = () => gate.promise
  let tree = render(first, "ses_1")
  button(tree, "todos-send").props.onPress()
  await flush()
  assert.equal(requests.length, before + 1, "the footer's button sends the two decisions")
  tree = render(first, "ses_1")
  assert.deepEqual(buttons(tree), ["Accept", "Reject", "Sending…"], "while it is on its way the footer says so and does nothing")
  assert.ok(texts(tree).includes("Sending to the agent…"))
  assert.equal(button(tree, "todos-send").props.disabled, true)
  button(tree, "todos-send").props.onPress()
  button(tree, "todos-send").props.onPress()
  await flush()
  assert.equal(requests.length, before + 1, "a second and a third click send nothing")
  // The last pending item is decided while the first batch is in flight.
  button(tree, "todos-three-reject").props.onPress()
  await flush()
  assert.equal(requests.length, before + 1, "nor does the automatic send, while the first is in flight")
  gate.resolve({ ok: true, status: 200, json: {} })
  await settled()
  assert.equal(requests.length, before + 2, "then the next batch goes out by itself: nothing is pending")
  assert.match(requests[before][2].text, /^Todos decisions: Accepted: one One; two Two\.$/)
  assert.match(requests[before + 1][2].text, /^Todos decisions: Rejected: three Three\.$/)
  assert.deepEqual(state(first, "ses_1").items.filter((i) => ["one", "two", "three"].includes(i.id)).map((i) => i.sent), [true, true, true])
  assert.equal(button(render(first, "ses_1"), "todos-send"), undefined)
}

// --- a session the app no longer holds, a remote server, a subagent's call ----------------------------------
{
  const before = requests.length
  let tree
  tool("todos_request").call({ items: [{ id: "x", title: "X" }] }, as("ses_1"))
  const held = sessions.splice(0, sessions.length) // every session gone
  button(render(first, "ses_1"), "todos-x-accept").props.onPress()
  await settled()
  assert.equal(requests.length, before, "nothing is sent for a session that is not open")
  assert.deepEqual(toasts.at(-1).slice(0, 3), ["error", "Todos: could not send decisions", "The session is no longer open."])
  tree = render(first, "ses_1")
  assert.deepEqual(buttons(tree), ["Retry sending 1 decision"], "a send that could not even start is a failed one: the footer offers the retry")
  assert.ok(texts(tree).includes("The last attempt failed. Nothing was sent."), "and says so, as for any failure")
  sessions.push(...held)
  respond = () => ({ ok: true, status: 200, json: {} })
  button(render(first, "ses_1"), "todos-send").props.onPress()
  await settled()
  assert.equal(requests.length, before + 1, "the retry finds the session again")

  // A subagent's call is stored for, and opens the panel of, the session it works for.
  const out = tool("todos_request").call({ items: [{ id: "remote-task", title: "On the remote server" }] }, as("ses_sub", "ses_2"))
  assert.equal(out.sessionId, "ses_2")
  assert.deepEqual(opened.at(-1), ["OpenPanel", "todos", { sessionId: "ses_2" }])
  assert.equal(panel.tabTitle("ses_2"), "Todos (1)")
  button(render(first, "ses_2"), "todos-remote-task-accept").props.onPress()
  await settled()
  assert.deepEqual(requests.at(-1).slice(0, 2), ["POST", "/api/session/ses_2/prompt"])
  assert.deepEqual(requests.at(-1)[3], { server: "streetcats" }, "the prompt goes to the session's own server")
  // The first session's list is untouched by the second's.
  assert.equal(state(first, "ses_1").items.some((i) => i.id === "remote-task"), false)
}

// --- a lost answer: the batch is kept, and what was decided since waits for the next one ----------------------
{
  const before = requests.length
  tool("todos_request").call({ items: [{ id: "la", title: "Lost A" }, { id: "lb", title: "Later B" }] }, as("ses_1"))
  respond = () => { throw new Error("socket closed") }
  button(render(first, "ses_1"), "todos-la-accept").props.onPress()
  assert.equal(requests.length, before, "one task is still pending: nothing goes by itself")
  button(render(first, "ses_1"), "todos-send").props.onPress()
  await settled()
  assert.equal(requests.length, before + 1)
  const sent = requests.at(-1)[2]
  assert.equal(sent.text, "Todos decisions: Accepted: la Lost A.")
  // The batch is written down before anything leaves, with its id and its message.
  assert.deepEqual([state(first, "ses_1").outbox.id, state(first, "ses_1").outbox.text], [sent.id, sent.text])
  // An identical request before the retry, a moment later, touches the tasks, not the batch, and
  // not the time of the decision the batch carries.
  clock = clock + 1000
  const decidedAt = state(first, "ses_1").items.find((i) => i.id === "la").decidedAt
  tool("todos_request").call({ items: [{ id: "la", title: "Lost A" }] }, as("ses_1"))
  assert.deepEqual([state(first, "ses_1").outbox.id, state(first, "ses_1").outbox.text], [sent.id, sent.text])
  assert.equal(state(first, "ses_1").items.find((i) => i.id === "la").decidedAt, decidedAt)
  assert.equal(state(first, "ses_1").items.find((i) => i.id === "la").updatedAt, clock, "the call updated the task all the same")
  let tree = render(first, "ses_1")
  assert.deepEqual(buttons(tree), ["Accept", "Reject", "Retry sending 1 decision"], "the footer counts the batch that will be sent")
  // The last pending task is decided while that batch is outstanding: the retry carries the same
  // message under the same id, without the new decision, and the new decision follows in its own.
  button(tree, "todos-lb-reject").props.onPress()
  await settled()
  respond = () => ({ ok: true, status: 200, json: {} })
  button(render(first, "ses_1"), "todos-send").props.onPress()
  await settled()
  assert.deepEqual([requests.at(-2)[2].id, requests.at(-2)[2].text], [sent.id, sent.text], "the retry is the same message, so the server can answer it with a Conflict")
  assert.match(requests.at(-1)[2].text, /^Todos decisions: Rejected: lb Later B\.$/)
  assert.notEqual(requests.at(-1)[2].id, sent.id, "the later decision is its own message")
  assert.deepEqual(state(first, "ses_1").items.filter((i) => ["la", "lb"].includes(i.id)).map((i) => [i.id, i.sent]), [["la", true], ["lb", true]])
  assert.equal(state(first, "ses_1").outbox, null)
  assert.equal(button(render(first, "ses_1"), "todos-send"), undefined)
  // Four messages in all: the one that was lost, its failed automatic retry, the retry that got
  // through, and the later decision. The first decision was never sent under a second id.
  assert.deepEqual(
    requests.slice(before).map((r) => [r[2].id === sent.id ? "first id" : "another id", r[2].text]),
    [
      ["first id", "Todos decisions: Accepted: la Lost A."],
      ["first id", "Todos decisions: Accepted: la Lost A."],
      ["first id", "Todos decisions: Accepted: la Lost A."],
      ["another id", "Todos decisions: Rejected: lb Later B."],
    ],
  )
}

// --- a task cleared and made anew under the same id while its decision is in flight ----------------------------
{
  const before = requests.length
  tool("todos_request").call({ items: [{ id: "same", title: "Old same" }] }, as("ses_1"))
  const gate = deferred()
  respond = () => gate.promise
  button(render(first, "ses_1"), "todos-same-accept").props.onPress()
  await flush()
  assert.equal(requests.length, before + 1)
  const oldId = requests.at(-1)[2].id
  assert.match(requests.at(-1)[2].text, /^Todos decisions: Accepted: same Old same\.$/)
  tool("todos_clear").call({}, as("ses_1"))
  tool("todos_request").call({ items: [{ id: "same", title: "New same" }] }, as("ses_1"))
  button(render(first, "ses_1"), "todos-same-reject").props.onPress()
  await flush()
  assert.equal(requests.length, before + 1, "nothing new while the first is in flight")
  gate.resolve({ ok: true, status: 200, json: {} })
  await settled()
  respond = () => ({ ok: true, status: 200, json: {} })
  // The answer to the old acceptance does not mark the new task's rejection sent: that goes out next.
  assert.equal(requests.length, before + 2)
  assert.match(requests.at(-1)[2].text, /^Todos decisions: Rejected: same New same\.$/)
  assert.notEqual(requests.at(-1)[2].id, oldId)
  assert.deepEqual(state(first, "ses_1").items.map((i) => [i.id, i.status, i.sent]), [["same", "rejected", true]])
}

// --- a restart with a batch outstanding: the same message, under the same id --------------------------------
{
  const before = requests.length
  tool("todos_request").call({ items: [{ id: "rb", title: "Restart B" }] }, as("ses_1"))
  respond = () => { throw new Error("socket closed") }
  button(render(first, "ses_1"), "todos-rb-accept").props.onPress()
  await settled()
  assert.equal(requests.length, before + 1)
  const outstanding = state(first, "ses_1").outbox
  assert.ok(outstanding, "the batch is in the store, not only in the window")
  const second = createContext()
  entry.__setup(second.ctx)
  respond = () => ({ ok: true, status: 200, json: {} })
  let tree = render(second, "ses_1")
  assert.deepEqual(buttons(tree), ["Send 1 decision"], "the new window offers the batch that did not get through, under a plain Send: it did not see the failure")
  button(tree, "todos-send").props.onPress()
  await settled()
  assert.deepEqual([requests.at(-1)[2].id, requests.at(-1)[2].text], [outstanding.id, outstanding.text])
  assert.equal(state(second, "ses_1").items.find((i) => i.id === "rb").sent, true)
  assert.equal(state(second, "ses_1").outbox, null)
}

// --- a batch that outlives its tasks: the footer stays until the server has it ------------------------------
{
  const before = requests.length
  tool("todos_request").call({ items: [{ id: "gone", title: "Cleared soon" }] }, as("ses_1"))
  respond = () => { throw new Error("socket closed") }
  button(render(first, "ses_1"), "todos-gone-accept").props.onPress()
  await settled()
  assert.equal(requests.length, before + 1)
  const lost = requests.at(-1)[2]
  // The agent clears the list while the answer is missing. The decisions were made: they are still owed.
  tool("todos_clear").call({ resolvedOnly: true }, as("ses_1"))
  assert.deepEqual(state(first, "ses_1").items, [], "every task of the session was decided, so every one is cleared")
  let tree = render(first, "ses_1")
  assert.deepEqual(texts(tree).slice(0, 1), ["No todos need acceptance."], "the list is empty and says so")
  assert.deepEqual(buttons(tree), ["Retry sending 1 decision"], "and the batch that did not get through can still be sent from here")
  assert.ok(texts(tree).includes("The last attempt failed. Nothing was sent."), "with its footer, over the empty state")
  respond = () => ({ ok: true, status: 200, json: {} })
  button(tree, "todos-send").props.onPress()
  await settled()
  assert.deepEqual([requests.at(-1)[2].id, requests.at(-1)[2].text], [lost.id, lost.text], "the same message, under the same id")
  assert.equal(state(first, "ses_1").outbox, null)
  tree = render(first, "ses_1")
  assert.deepEqual(texts(tree), ["No todos need acceptance."])
  assert.deepEqual(buttons(tree), [], "nothing left to send: no footer over the empty state")
  assert.equal(tree.children.filter(Boolean).length, 1)
}

// --- the other two tools ----------------------------------------------------------------------------------
{
  const status = tool("todos_status").call({}, as("ses_2"))
  assert.deepEqual(status.items, [{ id: "remote-task", title: "On the remote server", status: "accepted", sent: true }])
  assert.deepEqual(status.counts, { total: 1, pending: 0, accepted: 1, rejected: 0, unsent: 0 })
  tool("todos_request").call({ items: [{ id: "later", title: "Later" }] }, as("ses_2"))
  const cleared = tool("todos_clear").call({ resolvedOnly: true }, as("ses_2"))
  assert.deepEqual([cleared.removed, cleared.counts.total], [1, 1])
  assert.deepEqual(state(first, "ses_2").items.map((i) => i.id), ["later"], "resolvedOnly keeps the pending one")
  assert.equal(panel.tabTitle("ses_2"), "Todos (1)")
  const all = tool("todos_clear").call({}, as("ses_2"))
  assert.deepEqual([all.removed, all.counts], [1, { total: 0, pending: 0, accepted: 0, rejected: 0, unsent: 0 }])
  assert.equal(render(first, "ses_2").children.filter(Boolean).length, 1, "the empty state alone")
  assert.deepEqual(texts(render(first, "ses_2")), ["No todos need acceptance."])
}

// --- what the tools refuse, with nothing stored and no panel opened ---------------------------------------
{
  const openedBefore = opened.length
  const stored = JSON.stringify(state(first, "ses_1"))
  const refuse = (name, args, message) => {
    assert.throws(() => tool(name).call(args, as("ses_1")), (error) => {
      assert.match(error.message, message)
      return true
    })
    assert.equal(JSON.stringify(state(first, "ses_1")), stored, "a refused call stores nothing")
  }
  refuse("todos_request", { items: [] }, /at least one item/)
  refuse("todos_request", { items: [{ title: "" }] }, /items\[0\]\.title must be a non-empty string/)
  refuse("todos_request", { items: [{ id: "Not A Slug", title: "x" }] }, /items\[0\]\.id must be a slug/)
  refuse("todos_request", { items: [{ id: "dup", title: "x" }, { id: "dup", title: "y" }] }, /names the id "dup" twice/)
  refuse("todos_request", { items: [{ title: "x", status: "accepted" }] }, /has no field "status"/)
  refuse("todos_request", { items: "x" }, /items must be an array/)
  refuse("todos_clear", { resolvedOnly: "yes" }, /resolvedOnly must be true or false/)
  assert.equal(opened.length, openedBefore, "a refused call opens nothing")
}

// --- the command and the menu item ------------------------------------------------------------------------
{
  routeTo(sessions[1])
  assert.equal(menu().opened("ses_2"), true, "opened by the request above")
  command.run()
  assert.deepEqual(opened.at(-1), ["TogglePanel", "todos", { sessionId: "ses_2" }])
  assert.equal(menu().opened("ses_2"), false, "toggled closed")
  command.run()
  assert.equal(menu().opened("ses_2"), true, "and open again")
  menu().run("ses_1")
  assert.deepEqual(opened.at(-1), ["OpenPanel", "todos", { sessionId: "ses_1" }])
  assert.equal(menu().opened("ses_1"), true)
  menu().run()
  assert.deepEqual(opened.at(-1), ["OpenPanel", "todos", { sessionId: "ses_2" }], "without an id, the routed session")
}

// --- the composer pill: nothing unless tasks are pending, the count when they are, and a way in ----------------
{
  const props = { sessionId: "ses_3", directory: "/c" }
  assert.equal(pillView(first, props), null, "no pending tasks: no pill")
  tool("todos_request").call({ items: [{ id: "p1", title: "One" }] }, as("ses_3"))
  assert.deepEqual(pillView(first, props), {
    label: "1 todo for you",
    icon: "circle-check",
    tone: "warning",
    title: "Open the Todos panel: 1 todo for you",
  })
  tool("todos_request").call({ items: [{ id: "p2", title: "Two" }, { id: "p3", title: "Three" }] }, as("ses_3"))
  assert.equal(pillView(first, props).label, "3 todos for you")
  button(render(first, "ses_3"), "todos-p1-accept").props.onPress()
  assert.equal(pillView(first, props).label, "2 todos for you", "a decision lowers the count at once")
  button(render(first, "ses_3"), "todos-p2-reject").props.onPress()
  button(render(first, "ses_3"), "todos-p3-accept").props.onPress()
  await settled()
  assert.equal(pillView(first, props), null, "every task decided: no pill, though the tasks are still listed")
  // A request that only updates the stored tasks, all decided, adds nothing pending.
  tool("todos_request").call({ items: [{ id: "p1", title: "One again" }] }, as("ses_3"))
  assert.equal(pillView(first, props), null)
  tool("todos_request").call({ items: [{ id: "p4", title: "Four" }, { id: "p5", title: "Five" }] }, as("ses_3"))
  tool("todos_request").call({ items: [{ id: "p1", title: "One once more" }] }, as("ses_3"))
  assert.equal(pillView(first, props).label, "2 todos for you", "an update changes nothing")
  tool("todos_clear").call({ resolvedOnly: true }, as("ses_3"))
  assert.equal(pillView(first, props).label, "2 todos for you", "clearing the decided tasks leaves the pending ones")
  tool("todos_clear").call({}, as("ses_3"))
  assert.equal(pillView(first, props), null, "cleared: no pill")
  // Another session's tasks are not this session's pill.
  assert.equal(pillView(first, props), null, "nothing pending here")
  tool("todos_request").call({ items: [{ id: "other", title: "Elsewhere" }] }, as("ses_2"))
  assert.equal(pillView(first, props), null, "a pill is per session")
  assert.equal(pillView(first, { sessionId: "ses_2", directory: "/b" }).label, "1 todo for you")
  assert.equal(pillView(first, { sessionId: "", directory: "/c" }), null, "no session: no pill")
  assert.equal(pillView(first, { sessionId: "ses_unknown", directory: "/c" }), null)
  assert.equal(pillView(first, undefined), null)
  // A click opens the panel of that session, and nothing else.
  const openedBefore = opened.length
  first.pills[0].run(props)
  assert.deepEqual(opened.slice(openedBefore), [["OpenPanel", "todos", { sessionId: "ses_3" }]])
}

// --- the notification: only for what is new and pending, once for a session and a batch ------------------------
{
  // Over the whole run so far: one notification for each request that stored a new pending task,
  // and not one for a decision, a send, a clear, a refusal or a request that only updated tasks.
  assert.equal(notifications.length, addedRequests, "one notification per request that added a pending task, so far")
  assert.ok(addedRequests > 5)
  const before = notifications.length
  const expectNote = model.notification("ses_3", 2, ["n1", "n2"], "local")
  tool("todos_request").call({ items: [{ id: "n1", title: "One" }, { id: "n2", title: "Two" }] }, as("ses_3"))
  assert.equal(notifications.length, before + 1)
  assert.deepEqual(notifications.at(-1), expectNote, "the spec is the model's, with the pending count of the whole list")
  const firstNote = notifications.at(-1)
  assert.match(firstNote.id, /^opencode-todos:ses_3:[0-9a-f]{16}$/)
  assert.deepEqual(firstNote, {
    id: firstNote.id,
    title: "Todos",
    body: "2 todos for you in the Todos panel",
    sessionId: "ses_3",
    server: "local",
  })
  // The same request again updates the stored tasks and adds nothing: quiet.
  tool("todos_request").call({ items: [{ id: "n1", title: "One again" }, { id: "n2", title: "Two" }] }, as("ses_3"))
  assert.equal(notifications.length, before + 1, "a request that adds nothing does not notify")
  // A request that adds a task notifies once more, under another key.
  tool("todos_request").call({ items: [{ id: "n3", title: "Three" }] }, as("ses_3"))
  assert.equal(notifications.length, before + 2)
  assert.equal(notifications.at(-1).body, "3 todos for you in the Todos panel")
  assert.notEqual(notifications.at(-1).id, firstNote.id)
  // Asking for the first two again, replacing the third: nothing new, so quiet.
  tool("todos_request").call({ items: [{ id: "n1", title: "One" }, { id: "n2", title: "Two" }], replace: true }, as("ses_3"))
  assert.equal(notifications.length, before + 2)
  // Decisions, their send and a clear are quiet. (The replace above left these two.)
  assert.deepEqual(state(first, "ses_3").items.map((i) => i.id), ["n1", "n2"])
  button(render(first, "ses_3"), "todos-n1-accept").props.onPress()
  button(render(first, "ses_3"), "todos-n2-reject").props.onPress()
  await settled()
  assert.equal(requests.at(-1)[2].text, "Todos decisions: Accepted: n1 One. Rejected: n2 Two.", "the decisions were sent")
  tool("todos_clear").call({}, as("ses_3"))
  assert.equal(notifications.length, before + 2, "decisions, their send and clears are quiet")
  // A subagent's request notifies for the session it works for, on that session's server.
  const remote = tool("todos_request").call({ items: [{ id: "remote-note", title: "Remote" }] }, as("ses_sub", "ses_2"))
  assert.equal(remote.added.length, 1)
  assert.equal(notifications.length, before + 3)
  assert.deepEqual(notifications.at(-1), {
    id: notifications.at(-1).id,
    title: "Todos",
    body: "2 todos for you in the Todos panel",
    sessionId: "ses_2",
    server: "streetcats",
  })
  // A session the app does not hold is still notified, without a server to open.
  tool("todos_request").call({ items: [{ id: "ghost", title: "Ghost" }] }, as("ses_ghost"))
  assert.equal(notifications.length, before + 4)
  assert.equal(notifications.at(-1).sessionId, "ses_ghost")
  assert.equal(Object.hasOwn(notifications.at(-1), "server"), false)
  // A refused request notifies nothing.
  const held = notifications.length
  assert.throws(() => tool("todos_request").call({ items: [] }, as("ses_3")), /at least one item/)
  assert.equal(notifications.length, held)
}

// --- a new window loads the same state and sends with the same ids -------------------------------------------
{
  const second = createContext()
  entry.__setup(second.ctx)
  assert.equal(second.panels[0].tabTitle("ses_1"), "Todos", "nothing pending in that session by now")
  assert.deepEqual(texts(render(second, "ses_1")), texts(render(first, "ses_1")), "the new window draws what the first one does")
  const request = second.tools.find((t) => t.name === "todos_request").call({ items: [{ id: "again", title: "Again" }] }, as("ses_1"))
  assert.equal(request.added.length, 1)
  // Its pill reads the same store: what was asked in the first window shows in the second.
  assert.equal(pillView(second, { sessionId: "ses_1", directory: "/a" }).label, "1 todo for you")
}

// --- a click on a task's text opens it wide, and only that task ------------------------------------------
{
  const third = createContext()
  entry.__setup(third.ctx)
  const longTitle = "Fix the login flow when the session was opened from a deep link with an expired token and a stale draft"
  const longDetail = "The button does nothing. ".repeat(20).trim()
  const list = [{ id: "wide", title: longTitle, detail: longDetail }, { id: "narrow", title: "Write tests" }, { id: "brief", title: "Ship it", detail: "One line" }]
  const requestedAt = clock
  tool("todos_request").call({ items: list }, as("ses_9"))
  const draw = () => render(third, "ses_9")
  const node = (tree, type, key) => find(tree, type).find((n) => n.props.key === key)
  const text = (tree, key) => node(tree, "text", key)
  const pressText = (tree, id) => node(tree, "col", `todos-${id}-text`).props.onPress()

  // Closed by default: one line of title, two of detail, an affordance, and a pressable text column.
  let tree = draw()
  assert.equal(text(tree, "todos-wide-title").props.truncate, true, "closed: the title is one line")
  assert.equal(text(tree, "todos-wide-detail").props.maxLines, 2, "closed: the detail is two lines")
  assert.equal(text(tree, "todos-wide-toggle").content, "Show more ▸", "closed: the affordance says more")
  const pressable = node(tree, "col", "todos-wide-text").props
  assert.deepEqual([pressable.role, pressable.focusable, pressable.cursor, typeof pressable.onPress], ["button", true, "pointer", "function"], "the text column is a focusable button")
  assert.deepEqual([typeof pressable.label, typeof pressable.help], ["string", "string"], "with a label and a tooltip")
  assert.deepEqual([pressable.grow, pressable.shrink, pressable.minW], [1, true, 0], "the text column may shrink to nothing, so long text wraps instead of pushing the buttons out")
  assert.equal(Object.hasOwn(text(tree, "todos-wide-title").props, "wrap"), false, "closed: the title is left to truncate")
  assert.equal(Object.hasOwn(text(tree, "todos-wide-detail").props, "wrap"), false, "closed: the detail is left to its two lines")
  const addedTime = (tree, id) => text(tree, `todos-${id}-time`)
  const addedText = (id) => `Added mock-date(${state(first, "ses_9").items.find((i) => i.id === id).createdAt},monthDayTime)`
  const firstTime = addedText("wide")
  assert.equal(firstTime, `Added mock-date(${requestedAt},monthDayTime)`, "the tasks were stored at the clock they were requested at")
  for (const id of ["wide", "narrow", "brief"]) assert.equal(addedTime(tree, id).content, firstTime, `${id}: its time as the host formats it, in the monthDayTime style`)
  assert.deepEqual([node(tree, "row", "todos-wide-meta").props.justify, node(tree, "row", "todos-wide-meta").props.w], ["between", "full"], "the affordance and the time sit at the two ends of one line")
  assert.equal(node(tree, "row", "todos-wide-meta").props.onPress, undefined, "that line takes no press of its own")
  assert.deepEqual(node(tree, "row", "todos-wide-meta").children.map((child) => child.props.key), ["todos-wide-toggle", "todos-wide-time"], "the affordance and the time are that row's two children")
  assert.deepEqual(texts(tree).slice(0, 6), [longTitle, longDetail, "Show more ▸", addedText("wide"), "Write tests", "Show more ▸"], "the list stays compact: each task, its affordance and its time")
  assert.equal(node(tree, "row", "todos-wide").props.onPress, undefined, "the row takes no press")
  assert.equal(node(tree, "row", "todos-wide-side").props.onPress, undefined, "the buttons' column takes no press")

  // One click opens that task: the whole title, the whole detail, the affordance says less.
  pressText(tree, "wide")
  tree = draw()
  assert.equal(text(tree, "todos-wide-title").props.truncate, false, "open: the whole title")
  assert.equal(addedTime(tree, "wide").content, addedText("wide"), "the time stays while open")
  assert.equal(Object.hasOwn(text(tree, "todos-wide-detail").props, "maxLines"), false, "open: no line limit on the detail")
  assert.equal(text(tree, "todos-wide-detail").content, longDetail, "open: the whole detail")
  assert.equal(text(tree, "todos-wide-title").props.wrap, true, "open: the title wraps")
  assert.equal(text(tree, "todos-wide-detail").props.wrap, true, "open: the detail wraps")
  assert.equal(text(tree, "todos-wide-toggle").content, "Show less ▾", "open: the affordance says less")
  assert.equal(node(tree, "col", "todos-wide-text").props.label, "Fold this to-do back", "open: the label follows")
  assert.equal(text(tree, "todos-narrow-title").props.truncate, true, "one task opened leaves the others closed")
  assert.equal(text(tree, "todos-brief-detail").props.maxLines, 2)
  assert.equal(text(tree, "todos-narrow-toggle").content, "Show more ▸")

  // A store update redraws the list and keeps what was opened.
  clock += 1000
  tool("todos_request").call({ items: [...list, { id: "late", title: "Added later" }] }, as("ses_9"))
  tree = draw()
  assert.equal(text(tree, "todos-wide-title").props.truncate, false, "an opened task stays open across a store update")
  assert.equal(text(tree, "todos-late-title").props.truncate, true, "and a task added since is closed")
  assert.equal(addedTime(tree, "wide").content, firstTime, "an update does not rewrite the time a task was added")
  assert.equal(addedTime(tree, "late").content, `Added mock-date(${clock},monthDayTime)`, "and a task added since shows the new time")

  // A second click folds it.
  pressText(tree, "wide")
  tree = draw()
  assert.equal(text(tree, "todos-wide-title").props.truncate, true, "a second click folds the task")
  assert.equal(text(tree, "todos-wide-detail").props.maxLines, 2)
  assert.equal(text(tree, "todos-wide-toggle").content, "Show more ▸")
  assert.equal(addedTime(tree, "wide").content, firstTime, "and stays when it is folded")

  // Accept and Reject decide without opening or folding.
  const sentBefore = requests.length
  button(tree, "todos-brief-accept").props.onPress()
  tree = draw()
  assert.ok(texts(tree).includes("Accepted"), "Accept decided the task")
  assert.equal(text(tree, "todos-brief-title").props.truncate, true, "and did not open it")
  assert.equal(text(tree, "todos-brief-toggle").content, "Show more ▸")
  button(tree, "todos-narrow-reject").props.onPress()
  tree = draw()
  assert.ok(texts(tree).includes("Rejected"), "Reject decided the task")
  assert.equal(text(tree, "todos-narrow-title").props.truncate, true, "and did not open it")
  assert.equal(requests.length, sentBefore, "with a task still pending, nothing was sent")

  // A decided task opens too, and folds again.
  pressText(tree, "brief")
  tree = draw()
  assert.equal(text(tree, "todos-brief-title").props.truncate, false, "a decided task opens")
  assert.equal(Object.hasOwn(text(tree, "todos-brief-detail").props, "maxLines"), false)
  assert.equal(text(tree, "todos-brief-toggle").content, "Show less ▾")
  pressText(tree, "brief")
  tree = draw()
  assert.equal(text(tree, "todos-brief-title").props.truncate, true, "and folds again")
  assert.ok(texts(tree).includes("Accepted"), "still showing its decision")

  // A task stored without a time shows none: nothing of 1970.
  const heldZero = store.get("ses_9")
  store.set("ses_9", { ...heldZero, items: heldZero.items.map((item) => (item.id === "late" ? { ...item, createdAt: 0 } : item)) })
  tree = draw()
  assert.equal(node(tree, "text", "todos-late-time"), undefined, "a task stored with createdAt 0 shows no time")
  assert.equal(texts(tree).some((line) => line.startsWith("Added mock-date(0")), false)

  // A detail longer than 1000 characters, as an older store may hold, is cut to 1000 and marked.
  const held = store.get("ses_9")
  store.set("ses_9", { ...held, items: held.items.map((item) => (item.id === "late" ? { ...item, detail: "x".repeat(1200) } : item)) })
  pressText(draw(), "late")
  assert.equal(text(draw(), "todos-late-detail").content.length, 1001, "1000 characters and a mark")

  // What is open belongs to one window: a new one draws the same tasks closed.
  const fourth = createContext()
  entry.__setup(fourth.ctx)
  assert.equal(text(render(fourth, "ses_9"), "todos-late-title").props.truncate, true, "a new window starts closed")
}

// --- a clear or a replace never drops a decision the agent has not received --------------------------------
{
  // `ses_3` is empty by now, with nothing waiting.
  assert.deepEqual([state(first, "ses_3").items, state(first, "ses_3").outbox], [[], null])
  const props = { sessionId: "ses_3", directory: "/c" }
  let seen = requests.length
  tool("todos_request").call({ items: [{ id: "da", title: "Dropped A" }, { id: "db", title: "Dropped B" }] }, as("ses_3"))
  button(render(first, "ses_3"), "todos-da-accept").props.onPress()
  assert.equal(requests.length, seen, "one task is still pending: nothing has gone, and no batch waits")

  // The agent clears the decided task before its decision was sent.
  const cleared = tool("todos_clear").call({ resolvedOnly: true }, as("ses_3"))
  assert.deepEqual([cleared.removed, cleared.counts], [1, { total: 1, pending: 1, accepted: 0, rejected: 0, unsent: 0 }], "the counts are of the listed tasks")
  assert.deepEqual(state(first, "ses_3").items.map((i) => i.id), ["db"], "the task is gone from the list")
  assert.match(state(first, "ses_3").outbox.text, /^Todos decisions: Accepted: da Dropped A\.$/, "and its decision is the waiting batch")
  assert.equal(pillView(first, props).label, "1 todo for you", "the pill counts the pending task, as before")
  assert.equal(first.panels[0].tabTitle("ses_3"), "Todos (1)")
  let tree = render(first, "ses_3")
  assert.deepEqual(buttons(tree), ["Accept", "Reject", "Send 1 decision"], "the footer offers the decision that would have been lost")
  assert.ok(texts(tree).includes("Not sent yet."), "under a plain Send: nothing failed")
  assert.equal(requests.length, seen, "the clear itself sends nothing")
  button(tree, "todos-send").props.onPress()
  await settled()
  assert.match(requests.at(-1)[2].text, /^Todos decisions: Accepted: da Dropped A\.$/)
  assert.deepEqual(requests.at(-1).slice(0, 2), ["POST", "/api/session/ses_3/prompt"])
  assert.equal(requests.length, seen + 1, "the decision reaches the agent once")
  assert.equal(state(first, "ses_3").outbox, null)
  assert.equal(button(render(first, "ses_3"), "todos-send"), undefined, "sent: the footer is gone")
  assert.deepEqual(state(first, "ses_3").items.map((i) => [i.id, i.status]), [["db", "pending"]], "and the pending task is still there to decide")

  // A full clear the same way, over the empty list; the pill goes, the footer stays until the send.
  seen = requests.length
  tool("todos_request").call({ items: [{ id: "dc", title: "Dropped C" }] }, as("ses_3"))
  button(render(first, "ses_3"), "todos-dc-reject").props.onPress()
  assert.equal(requests.length, seen)
  const all = tool("todos_clear").call({}, as("ses_3"))
  assert.deepEqual([all.removed, all.counts.total, state(first, "ses_3").items], [2, 0, []])
  assert.equal(pillView(first, props), null, "nothing is pending: no pill")
  assert.equal(first.panels[0].tabTitle("ses_3"), "Todos")
  tree = render(first, "ses_3")
  assert.deepEqual(texts(tree).slice(0, 1), ["No todos need acceptance."], "the list is empty and says so")
  assert.deepEqual(buttons(tree), ["Send 1 decision"], "and the decision that has not gone can still be sent from here")
  button(tree, "todos-send").props.onPress()
  await settled()
  assert.match(requests.at(-1)[2].text, /^Todos decisions: Rejected: dc Dropped C\.$/)
  assert.deepEqual([state(first, "ses_3").items, state(first, "ses_3").outbox], [[], null])
  assert.deepEqual(texts(render(first, "ses_3")), ["No todos need acceptance."], "nothing left to send: no footer over the empty state")

  // A replace that drops a decided task keeps its decision the same way; the named task stays.
  seen = requests.length
  tool("todos_request").call({ items: [{ id: "ra", title: "R A" }, { id: "rb", title: "R B" }] }, as("ses_3"))
  button(render(first, "ses_3"), "todos-ra-accept").props.onPress()
  const replaced = tool("todos_request").call({ items: [{ id: "rb", title: "R B, revised" }], replace: true }, as("ses_3"))
  assert.deepEqual([replaced.removed, replaced.updated, replaced.added], [1, ["rb"], []])
  assert.deepEqual(state(first, "ses_3").items.map((i) => [i.id, i.title]), [["rb", "R B, revised"]])
  assert.match(state(first, "ses_3").outbox.text, /^Todos decisions: Accepted: ra R A\.$/)
  assert.equal(requests.length, seen, "a request sends nothing, a replace included")
  tree = render(first, "ses_3")
  assert.deepEqual(buttons(tree), ["Accept", "Reject", "Send 1 decision"])
  button(tree, "todos-send").props.onPress()
  await settled()
  assert.match(requests.at(-1)[2].text, /^Todos decisions: Accepted: ra R A\.$/)
  assert.equal(state(first, "ses_3").outbox, null)

  // With a batch that did not get through waiting, a task decided since cannot join it: a clear
  // leaves that task listed, and its decision goes out right after the retry.
  seen = requests.length
  respond = () => { throw new Error("socket closed") }
  button(render(first, "ses_3"), "todos-rb-reject").props.onPress()
  await settled()
  const lost = requests.at(-1)[2]
  assert.match(lost.text, /^Todos decisions: Rejected: rb R B, revised\.$/)
  assert.equal(state(first, "ses_3").outbox.id, lost.id)
  tool("todos_request").call({ items: [{ id: "ha", title: "Held A" }] }, as("ses_3"))
  button(render(first, "ses_3"), "todos-ha-accept").props.onPress()
  await settled()
  assert.equal(requests.length, seen + 2, "the last decision retries the waiting batch, once")
  assert.equal(requests.at(-1)[2].id, lost.id, "under its own id")
  assert.deepEqual([state(first, "ses_3").outbox.id, state(first, "ses_3").items.map((i) => [i.id, i.status, i.sent])], [lost.id, [["rb", "rejected", false], ["ha", "accepted", false]]])
  const held = tool("todos_clear").call({}, as("ses_3"))
  assert.deepEqual([held.removed, held.counts], [1, { total: 1, pending: 0, accepted: 1, rejected: 0, unsent: 1 }], "the task decided since stays: its decision is in no batch yet")
  assert.deepEqual(state(first, "ses_3").items.map((i) => [i.id, i.status, i.sent]), [["ha", "accepted", false]])
  assert.equal(state(first, "ses_3").outbox.id, lost.id, "and the waiting batch is not touched")
  tree = render(first, "ses_3")
  assert.deepEqual(buttons(tree), ["Retry sending 1 decision"], "the footer counts the batch that the retry carries")
  assert.equal(pillView(first, props), null, "nothing is pending: no pill for a decision that waits")
  respond = () => ({ ok: true, status: 200, json: {} })
  button(tree, "todos-send").props.onPress()
  await settled()
  assert.deepEqual(requests.slice(seen + 2).map((r) => r[2].text), [lost.text, "Todos decisions: Accepted: ha Held A."], "the retry, then the held decision in its own message")
  assert.notEqual(requests.at(-1)[2].id, lost.id)
  assert.deepEqual([state(first, "ses_3").items.map((i) => [i.id, i.sent]), state(first, "ses_3").outbox], [[["ha", true]], null])
  assert.equal(button(render(first, "ses_3"), "todos-send"), undefined, "both batches through: no footer")
  // Everything has reached the agent: a clear now empties the list, and nothing waits.
  seen = requests.length
  const done = tool("todos_clear").call({}, as("ses_3"))
  assert.deepEqual([done.removed, done.counts.total, state(first, "ses_3").outbox], [1, 0, null])
  assert.deepEqual(texts(render(first, "ses_3")), ["No todos need acceptance."])
  assert.equal(requests.length, seen, "the clear sent nothing")
}

assert.equal(warns.filter((line) => line.includes("could not notify")).length, 0, "no notification failed: a spec the guard refused is swallowed by the entry, and would be seen here only")
console.log(`gui harness tests passed (${contract.label})`)
