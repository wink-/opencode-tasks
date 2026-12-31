// Pure data model for the Todos panel: the items of one session, what a tool call may add to
// them, and the one message that carries decisions back to the agent. CommonJS, because
// OpenCode's Rune GUI plugin host loads gui/*.js as Psychoscript/CommonJS modules. It uses only
// syntax the built-in plugins use: no BigInt and no Math.imul, for the VM may lack them.
"use strict"

const LIMITS = { perCall: 20, stored: 50, title: 200, detail: 1000, id: 64 }
const STATUSES = ["pending", "accepted", "rejected"]
// A slug: a letter or a digit, then lowercase letters, digits, "_" and "-".
const ID = /^[a-z0-9][a-z0-9_-]*$/
const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

/**
 * A stored item, in its plain shape.
 * @typedef {{ id: string, title: string, detail?: string, status: "pending" | "accepted" | "rejected", sent: boolean, createdAt: number, updatedAt: number, decidedAt?: number }} Item
 */

/**
 * A batch of decisions on their way to the server: the message, and the decision each to-do had
 * when it was sent.
 * @typedef {{ id: string, text: string, createdAt: number, items: { id: string, status: "accepted" | "rejected", decidedAt: number, createdAt: number }[] }} Outbox
 */

/**
 * An item of a call, checked.
 * @typedef {{ id: string, title: string, detail?: string, given: boolean }} RequestItem
 */

function fail(message) {
  throw new Error(message)
}

function defaultState() {
  return { items: [], outbox: null }
}

function oneLine(text) {
  return String(text || "").replace(/\s+/g, " ").trim()
}

/**
 * One stored item in its plain shape, or null when it is not one.
 * @returns {Item | null}
 */
function normalizeItem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  if (typeof raw.id !== "string" || !ID.test(raw.id) || raw.id.length > LIMITS.id) return null
  if (typeof raw.title !== "string" || oneLine(raw.title) === "") return null
  /** @type {Item} */
  const item = {
    id: raw.id,
    title: raw.title,
    status: STATUSES.indexOf(raw.status) > 0 ? raw.status : "pending",
    sent: raw.sent === true,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  }
  // When it was decided. Only a decision sets it, so a call that updates the to-do leaves it.
  if (Number.isFinite(raw.decidedAt) && raw.decidedAt > 0) item.decidedAt = raw.decidedAt
  if (typeof raw.detail === "string" && raw.detail !== "") item.detail = raw.detail
  return item
}

// The batch of decisions that has left for the server and is not yet acknowledged: its message,
// and for each to-do the decision that was sent. Kept until the server answers, so a retry sends
// the same message under the same id, whatever has happened to the to-dos since.
function normalizeOutbox(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !/^msg_/.test(raw.id)) return null
  if (typeof raw.text !== "string" || !Array.isArray(raw.items)) return null
  const items = []
  for (const entry of raw.items) {
    if (!entry || typeof entry.id !== "string" || ID.test(entry.id) === false) continue
    if (entry.status !== "accepted" && entry.status !== "rejected") continue
    items.push({
      id: entry.id,
      status: entry.status,
      decidedAt: Number.isFinite(entry.decidedAt) ? entry.decidedAt : 0,
      createdAt: Number.isFinite(entry.createdAt) ? entry.createdAt : 0,
    })
  }
  if (items.length === 0) return null
  return { id: raw.id, text: raw.text, items, createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0 }
}

/** The stored value, repaired: unknown fields dropped, an item with a repeated id or no title left out. */
function normalizeState(raw) {
  const source = raw && Array.isArray(raw.items) ? raw.items : []
  const seen = new Set()
  const items = []
  for (const entry of source) {
    const item = normalizeItem(entry)
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    items.push(item)
  }
  return { items, outbox: normalizeOutbox(raw && raw.outbox) }
}

/** The same state with other items: the batch waiting for the server is kept, as it must be. */
function withItems(state, items) {
  return { items, outbox: normalizeState(state).outbox }
}

/** A slug from a title: its letters and digits in lowercase, runs of the rest as one hyphen. */
function slug(title) {
  const text = oneLine(title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28)
  return /^[a-z0-9]/.test(text) ? text : "task"
}

/**
 * The items of one tasks_request call, checked. Throws on anything it refuses, naming the item.
 * An item without an id gets one from its title; applyRequest makes it unique.
 * @returns {RequestItem[]}
 */
function readRequest(args) {
  const input = args === undefined || args === null ? {} : args
  if (typeof input !== "object" || Array.isArray(input)) fail("tasks_request takes an object: { items: [...], replace?: boolean }")
  for (const key of Object.keys(input)) if (key !== "items" && key !== "replace") fail(`tasks_request has no argument "${key}"`)
  if (input.replace !== undefined && typeof input.replace !== "boolean") fail("replace must be true or false")
  if (!Array.isArray(input.items)) fail("items must be an array of { id?, title, detail? }")
  if (input.items.length < 1) fail("items must hold at least one item")
  if (input.items.length > LIMITS.perCall) fail(`items holds ${input.items.length}; at most ${LIMITS.perCall} per call`)

  const named = new Set()
  return input.items.map((raw, index) => {
    const where = `items[${index}]`
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(`${where} must be an object`)
    for (const key of Object.keys(raw)) if (key !== "id" && key !== "title" && key !== "detail") fail(`${where} has no field "${key}"`)
    if (typeof raw.title !== "string" || oneLine(raw.title) === "") fail(`${where}.title must be a non-empty string`)
    if (raw.title.length > LIMITS.title) fail(`${where}.title is ${raw.title.length} characters; at most ${LIMITS.title}`)
    if (raw.detail !== undefined && raw.detail !== null && typeof raw.detail !== "string") fail(`${where}.detail must be a string`)
    if (typeof raw.detail === "string" && raw.detail.length > LIMITS.detail) fail(`${where}.detail is ${raw.detail.length} characters; at most ${LIMITS.detail}`)
    let id = null
    if (raw.id !== undefined && raw.id !== null) {
      if (typeof raw.id !== "string" || !ID.test(raw.id)) fail(`${where}.id must be a slug: a letter or digit, then lowercase letters, digits, "_" or "-"`)
      if (raw.id.length > LIMITS.id) fail(`${where}.id is ${raw.id.length} characters; at most ${LIMITS.id}`)
      if (named.has(raw.id)) fail(`items names the id "${raw.id}" twice`)
      named.add(raw.id)
      id = raw.id
    }
    /** @type {RequestItem} */
    const item = { id: "", title: oneLine(raw.title), given: id !== null }
    // A detail is stored as given, trimmed; one that is blank clears what a stored to-do has.
    if (typeof raw.detail === "string") item.detail = oneLine(raw.detail) === "" ? "" : raw.detail.trim()
    if (id !== null) item.id = id
    else item.id = slug(raw.title)
    return item
  })
}

/**
 * Applies one tasks_request call to a stored state and returns
 * { state, added, updated, removed }: the ids added, the ids updated, and a count removed.
 * A new id is a new pending item. An id already stored
 * keeps its status, its sent flag and its creation time, and takes the call's title, and its
 * detail when the call gives one (a blank one removes it). With replace, every stored item the
 * call does not name goes, except one whose decision would be lost with it (see `release`).
 * Nothing is mutated; a call that would break a limit throws before anything changes.
 * `sessionId` names the session a batch made here is for.
 */
function applyRequest(state, args, now, sessionId) {
  const request = readRequest(args)
  const time = Number.isFinite(now) ? now : 0
  const stored = normalizeState(state)
  const current = stored.items
  const existing = new Map()
  for (const item of current) existing.set(item.id, item)
  const named = new Set()
  for (const item of request) if (item.given) named.add(item.id)
  // A generated id never merges a new item into an older one, or into one named in this call.
  for (const item of request) {
    if (item.given) continue
    let candidate = item.id
    for (let n = 2; existing.has(candidate) || named.has(candidate); n++) candidate = `${item.id}-${n}`
    item.id = candidate
    named.add(candidate)
  }

  const called = new Map()
  for (const item of request) called.set(item.id, item)
  const items = []
  const updated = []
  let removed = 0
  // With replace, a stored item the call does not name goes, unless a decision of its own would
  // be lost with it: then that decision joins the batch made here, or the item stays.
  const replace = !!args && args.replace === true
  const leaving = replace ? current.filter((item) => !called.has(item.id)) : []
  const { outbox, held } = release(sessionId, stored, leaving, time)
  const stay = new Set(held)
  for (const item of current) {
    const change = called.get(item.id)
    if (!change) {
      if (stay.has(item.id)) items.push(item)
      else if (replace) removed++
      else items.push(item)
      continue
    }
    const next = { ...item, title: change.title, updatedAt: time }
    // A detail the call does not give stays as it was stored; a blank one removes it.
    if (change.detail !== undefined && change.detail !== "") next.detail = change.detail
    else if (change.detail === "") delete next.detail
    items.push(next)
    updated.push(item.id)
  }
  const added = []
  for (const item of request) {
    if (existing.has(item.id)) continue
    /** @type {Item} */
    const fresh = { id: item.id, title: item.title, status: "pending", sent: false, createdAt: time, updatedAt: time }
    if (item.detail !== undefined && item.detail !== "") fresh.detail = item.detail
    items.push(fresh)
    added.push(item.id)
  }
  if (items.length > LIMITS.stored) {
    fail(`that would hold ${items.length} items; at most ${LIMITS.stored} are stored. Pass replace: true, or clear first.`)
  }
  return { state: { items, outbox }, added, updated, removed }
}

/** A decided item whose decision has not reached the agent. */
function owed(item) {
  return item.status !== "pending" && !item.sent
}

/**
 * Whether a batch carries the item's decision as it stands: the same item, decided the same way
 * at the same time. An item decided again, or cleared and made anew under the same id, is not.
 */
function carried(outbox, item) {
  if (!outbox) return false
  const was = outbox.items.find((entry) => entry.id === item.id)
  return !!was && was.status === item.status && was.decidedAt === (item.decidedAt || 0) && was.createdAt === item.createdAt
}

/**
 * What a change that takes items out of the list must settle first, so that no decision leaves
 * with them. An item whose decision has not reached the agent may go only when the batch waiting
 * for the server carries that decision. Where no batch waits, one is made here of every decision
 * not yet sent: the next send carries it, from the footer, even over an empty list. Where one
 * waits, an item decided since it was made stays in the list, for its decision goes in the batch
 * after that, and nowhere else.
 * Returns the outbox for the state after the change, and the ids of the leaving items that stay.
 */
function release(sessionId, state, leaving, now) {
  const current = normalizeState(state)
  const lost = leaving.filter((item) => owed(item) && !carried(current.outbox, item))
  if (lost.length === 0) return { outbox: current.outbox, held: [] }
  if (!current.outbox) return { outbox: buildBatch(sessionId, current, now), held: [] }
  return { outbox: current.outbox, held: lost.map((item) => item.id) }
}

/** Marks one item accepted or rejected. A decision is never sent until it is: a changed one is unsent again. */
function decide(state, id, status, now) {
  if (status !== "accepted" && status !== "rejected") fail("status must be accepted or rejected")
  const time = Number.isFinite(now) ? now : 0
  let found = false
  const items = normalizeState(state).items.map((item) => {
    if (item.id !== id) return item
    found = true
    return { ...item, status, sent: false, decidedAt: time, updatedAt: time }
  })
  if (!found) fail(`no item "${id}"`)
  return withItems(state, items)
}

/**
 * Empties the list, or with resolvedOnly only the items already decided. An item whose decision
 * has not reached the agent does not take that decision with it (see `release`): with no batch
 * waiting, its decision becomes the waiting batch, and the footer can send it over the empty
 * list; with one waiting, an item decided since it was made stays.
 * Returns { state, removed }, the count of what did go. `sessionId` names the session a batch
 * made here is for.
 */
function clear(state, args, now, sessionId) {
  const input = args === undefined || args === null ? {} : args
  if (typeof input !== "object" || Array.isArray(input)) fail("tasks_clear takes an object: { resolvedOnly?: boolean }")
  for (const key of Object.keys(input)) if (key !== "resolvedOnly") fail(`tasks_clear has no argument "${key}"`)
  if (input.resolvedOnly !== undefined && typeof input.resolvedOnly !== "boolean") fail("resolvedOnly must be true or false")
  const current = normalizeState(state)
  const leaving = current.items.filter((item) => input.resolvedOnly !== true || item.status !== "pending")
  const { outbox, held } = release(sessionId, current, leaving, now)
  const stay = new Set(held)
  const kept = current.items.filter((item) => !leaving.includes(item) || stay.has(item.id))
  return { state: { items: kept, outbox }, removed: leaving.length - held.length }
}

function counts(state) {
  const out = { total: 0, pending: 0, accepted: 0, rejected: 0, unsent: 0 }
  for (const item of normalizeState(state).items) {
    out.total++
    out[item.status]++
    if (item.status !== "pending" && !item.sent) out.unsent++
  }
  return out
}

/** What the agent reads back from tasks_status: the items without their timestamps. */
function summary(state) {
  return normalizeState(state).items.map((item) => {
    const out = { id: item.id, title: item.title, status: item.status, sent: item.sent }
    if (item.detail !== undefined) out.detail = item.detail
    return out
  })
}

/** The decided items whose decision has not reached the agent yet, in the order they are stored. */
function unsentDecisions(state) {
  return normalizeState(state).items.filter((item) => item.status !== "pending" && !item.sent)
}

/**
 * The batch to send: every decision that has not reached the agent, with the message that
 * carries it and the id that message will have. The id is made once, here, and travels with the
 * batch, so nothing that happens to the to-dos afterwards can change it.
 */
function buildBatch(sessionId, state, now) {
  const decided = unsentDecisions(state)
  if (decided.length === 0) return null
  const items = decided.map((item) => ({ id: item.id, status: item.status, decidedAt: item.decidedAt || 0, createdAt: item.createdAt }))
  return { id: messageId(sessionId, items, now), text: decisionsMessage(decided), items, createdAt: Number.isFinite(now) ? now : 0 }
}

/** The state with a batch waiting for the server. */
function withOutbox(state, outbox) {
  return { items: normalizeState(state).items, outbox }
}

/**
 * What the server's acknowledgement changes: a to-do is marked sent only if it still holds exactly
 * the decision the batch carried (the same to-do, decided the same way at the same time). A to-do
 * decided again, or cleared and made anew under the same id, keeps its newer decision unsent.
 * The batch is then gone: what is left goes in the next one.
 * @returns {{ state: any, sent: string[] }}
 */
function acknowledge(state, outbox, now) {
  const current = normalizeState(state)
  const sent = []
  const items = current.items.map((item) => {
    if (item.sent || !carried(outbox, item)) return item
    sent.push(item.id)
    return { ...item, sent: true, updatedAt: Number.isFinite(now) ? now : item.updatedAt }
  })
  return { state: { items, outbox: null }, sent }
}

/**
 * "1 todo" or "3 todos"; "1 decision" or "3 decisions".
 */
function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

/** What the composer pill says for a count of pending to-dos: the user's list, from agents. */
function pillLabel(pending) {
  return `${plural(pending, "todo")} for you`
}

/** What the notification says under its title. */
function notificationBody(pending) {
  return `${plural(pending, "todo")} for you in the Todos panel`
}

function hex8(value) {
  return (`00000000${value.toString(16)}`).slice(-8)
}

/** 16 hex characters of a string: two 32-bit hashes with different seeds. */
function digest(text) {
  return hex8(hash(text, 0x811c9dc5)) + hex8(hash(text, 0x9e3779b9))
}

/**
 * The notification's deduplication key: the session, and the to-dos the request added. The host
 * drops a repeat of an id, so asking for the same to-dos again is quiet, and a request that adds
 * other to-dos is not. The session and the added to-dos are hashed, so the key stays short.
 */
function notificationId(sessionId, added) {
  // The list as JSON: a comma inside an id cannot then read as two to-dos.
  const key = JSON.stringify([sessionId, added.slice().sort()])
  return `opencode-tasks:${sessionId}:${digest(key)}`
}

/**
 * The notification a request raises: it names the session, and its server when that is known,
 * so a click opens the session. Only the request raises one: a decision or a clear is quiet.
 * @param {string[]} added
 */
function notification(sessionId, pending, added, server) {
  /** @type {any} */
  const spec = { id: notificationId(sessionId, added), title: "Todos", body: notificationBody(pending), sessionId }
  if (typeof server === "string" && server !== "") spec.server = server
  return spec
}

/** What names a batch of decisions, so a retry of the same batch is known to be the same. */
function batchKey(items) {
  return items.map((item) => `${item.id}:${item.status}`).join("|")
}

/** One message for a batch: every item's id and title, accepted first, no other content. */
function decisionsMessage(items) {
  const line = (item) => `${item.id} ${oneLine(item.title)}`
  const accepted = items.filter((item) => item.status === "accepted")
  const rejected = items.filter((item) => item.status === "rejected")
  let text = "Todos decisions:"
  if (accepted.length > 0) text += ` Accepted: ${accepted.map(line).join("; ")}.`
  if (rejected.length > 0) text += ` Rejected: ${rejected.map(line).join("; ")}.`
  return text
}

// FNV-1a over a string, in 32 bits, without Math.imul: the multiply by 16777619 as shifts.
function hash(text, seed) {
  let h = seed >>> 0
  for (let i = 0; i < text.length; i++) {
    h = (h ^ text.charCodeAt(i)) >>> 0
    h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0
  }
  return h
}

/**
 * The id of the message that carries a batch. Made once, when the batch is, and kept with it,
 * so a retry reuses it and the server answers a repeat with a Conflict instead of a second
 * message. It has the shape of the server's own message ids: "msg_", then 12 hex characters for
 * (milliseconds * 0x1000 + counter), then 14 characters of the base-62 alphabet. The
 * milliseconds are the moment the batch was made, so the message sorts where it belongs; the
 * rest comes from a hash of the session and the batch.
 */
function messageId(sessionId, items, now) {
  const value = Math.floor(Number.isFinite(now) ? now : 0) * 0x1000 + 0xabc
  let time = ""
  for (let index = 0; index < 6; index++) {
    const byte = Math.floor(value / Math.pow(2, 40 - 8 * index)) % 256
    time += (byte < 16 ? "0" : "") + byte.toString(16)
  }
  const key = `${sessionId}|${batchKey(items)}`
  let random = ""
  for (let block = 0; random.length < 14; block++) {
    let h = hash(key, (0x811c9dc5 + block * 0x9e3779b9) >>> 0)
    for (let i = 0; i < 6 && random.length < 14; i++) {
      random += CHARS[h % CHARS.length]
      h = Math.floor(h / CHARS.length)
    }
  }
  return `msg_${time}${random}`
}

module.exports = {
  LIMITS,
  defaultState,
  normalizeState,
  slug,
  readRequest,
  applyRequest,
  decide,
  clear,
  counts,
  summary,
  unsentDecisions,
  buildBatch,
  withOutbox,
  acknowledge,
  batchKey,
  decisionsMessage,
  messageId,
  plural,
  pillLabel,
  notificationBody,
  notificationId,
  notification,
}
