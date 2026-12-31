import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import vm from "node:vm"

function loadCommonJS(rel) {
  const file = fileURLToPath(new URL(rel, import.meta.url))
  const module = { exports: {} }
  const fn = new vm.Script(`(function (module, exports, require) {\n${readFileSync(file, "utf8")}\n})`, { filename: file }).runInThisContext()
  fn(module, module.exports, (id) => {
    throw new Error(`unexpected require(${id}) from ${rel}`)
  })
  return module.exports
}

const model = loadCommonJS("../gui/model.js")
const ids = (state) => model.normalizeState(state).items.map((item) => item.id)
const request = (items, replace) => ({ items, ...(replace === undefined ? {} : { replace }) })

// --- the stored shape -------------------------------------------------------------------------------
assert.deepEqual(model.defaultState(), { items: [], outbox: null })
assert.deepEqual(model.normalizeState(undefined), { items: [], outbox: null })
assert.deepEqual(model.normalizeState({ items: "nope" }), { items: [], outbox: null })
// A stored item keeps its plain fields and loses any other; one without an id or a title, or with
// a repeated id, is left out rather than shown wrong.
assert.deepEqual(
  model.normalizeState({
    items: [
      { id: "a", title: "One", status: "accepted", sent: true, createdAt: 1, updatedAt: 2, extra: "dropped" },
      { id: "a", title: "Repeat" },
      { id: "Bad Id", title: "No slug" },
      { id: "c", title: "   " },
      { id: "d", title: "No detail", detail: "" },
      { id: "e", title: "Detail", detail: "Why" },
      { id: "f", title: "Status", status: "done" },
    ],
  }),
  {
    items: [
      { id: "a", title: "One", status: "accepted", sent: true, createdAt: 1, updatedAt: 2 },
      { id: "d", title: "No detail", status: "pending", sent: false, createdAt: 0, updatedAt: 0 },
      { id: "e", title: "Detail", detail: "Why", status: "pending", sent: false, createdAt: 0, updatedAt: 0 },
      { id: "f", title: "Status", status: "pending", sent: false, createdAt: 0, updatedAt: 0 },
    ],
    outbox: null,
  },
)
// The batch waiting for the server is repaired like the items: what is not a batch is dropped.
const outbox = { id: "msg_000000000000aaaaaaaaaaaaaa", text: "Todos decisions: Accepted: a One.", createdAt: 9, items: [{ id: "a", status: "accepted", decidedAt: 2, createdAt: 1 }] }
assert.deepEqual(model.normalizeState({ items: [], outbox }).outbox, outbox)
assert.equal(model.normalizeState({ items: [], outbox: { ...outbox, id: "not-a-message-id" } }).outbox, null)
assert.equal(model.normalizeState({ items: [], outbox: { ...outbox, items: [{ id: "a", status: "pending" }] } }).outbox, null)
assert.equal(model.normalizeState({ items: [], outbox: { ...outbox, items: [] } }).outbox, null)
assert.equal(model.normalizeState({ items: [], outbox: "nope" }).outbox, null)

// --- a request: new items ---------------------------------------------------------------------------
{
  const out = model.applyRequest(model.defaultState(), request([{ id: "fix-login", title: " Fix the login ", detail: " The button does nothing. " }, { title: "Write tests" }]), 1000)
  assert.deepEqual(out.added, ["fix-login", "write-tests"])
  assert.deepEqual(out.updated, [])
  assert.equal(out.removed, 0)
  assert.deepEqual(out.state, {
    items: [
      { id: "fix-login", title: "Fix the login", status: "pending", sent: false, createdAt: 1000, updatedAt: 1000, detail: "The button does nothing." },
      { id: "write-tests", title: "Write tests", status: "pending", sent: false, createdAt: 1000, updatedAt: 1000 },
    ],
    outbox: null,
  })
  assert.deepEqual(model.counts(out.state), { total: 2, pending: 2, accepted: 0, rejected: 0, unsent: 0 })
}

// --- a request: stored ids keep their decision, generated ids never merge --------------------------------
{
  let state = model.applyRequest(model.defaultState(), request([{ id: "a", title: "Old A", detail: "Keep me" }, { id: "b", title: "Old B" }, { id: "c", title: "Gone later" }]), 1).state
  state = model.decide(state, "a", "accepted", 2)
  const batchA = model.buildBatch("local", state, 3)
  state = model.acknowledge(model.withOutbox(state, batchA), batchA, 3).state
  const out = model.applyRequest(state, request([{ id: "a", title: "New A" }, { title: "Old A" }]), 4)
  // `a` keeps its decision, its sent flag and its creation time, takes the new title and keeps its detail.
  const a = out.state.items[0]
  assert.deepEqual(a, { id: "a", title: "New A", status: "accepted", sent: true, createdAt: 1, updatedAt: 4, decidedAt: 2, detail: "Keep me" })
  // An item with no id takes one from its title.
  assert.equal(out.state.items[3].id, "old-a")
  assert.equal(out.state.items[3].status, "pending")
  assert.deepEqual(out.added, ["old-a"])
  assert.deepEqual(out.updated, ["a"])
  assert.equal(out.removed, 0)
  // The same title again is another item: a generated id never merges into a stored one.
  const again = model.applyRequest(out.state, request([{ title: "Old A" }]), 5)
  assert.deepEqual(again.added, ["old-a-2"])
  assert.equal(again.updated.length, 0)
  assert.equal(again.state.items.filter((item) => item.id === "old-a")[0].status, "pending", "the first one is left as it was")
  // A detail given as an empty line removes the stored one.
  const cleared = model.applyRequest(again.state, request([{ id: "a", title: "New A", detail: "" }]), 6)
  assert.equal(cleared.state.items[0].detail, undefined)
  assert.equal(cleared.updated.length, 1)
  // Two items of one call without ids, from titles that give the same slug, get different ids.
  const twins = model.applyRequest(model.defaultState(), request([{ title: "Check" }, { title: "check!" }]), 6)
  assert.deepEqual(twins.added, ["check", "check-2"])
}

// --- replace --------------------------------------------------------------------------------------------
{
  const base = model.applyRequest(model.defaultState(), request([{ id: "a", title: "A" }, { id: "b", title: "B" }, { id: "c", title: "C" }]), 1).state
  const out = model.applyRequest(base, request([{ id: "b", title: "B2" }, { id: "d", title: "D" }], true), 2)
  assert.deepEqual(ids(out.state), ["b", "d"])
  assert.deepEqual([out.added, out.updated, out.removed], [["d"], ["b"], 2])
  // A decided item is removed by replace like any other.
  const decided = model.decide(base, "c", "rejected", 3)
  assert.deepEqual(ids(model.applyRequest(decided, request([{ id: "a", title: "A" }], true), 4).state), ["a"])
}

// --- what a request refuses, with nothing changed -------------------------------------------------------
{
  const refused = (args, message, state) => {
    const before = JSON.stringify(state || model.defaultState())
    assert.throws(() => model.applyRequest(state || model.defaultState(), args, 1), (error) => {
      assert.match(error.message, message)
      return true
    })
    assert.equal(JSON.stringify(state || model.defaultState()), before, "a refused call changes nothing")
  }
  refused(undefined, /items must be an array/)
  refused([], /takes an object/)
  refused({ items: [] }, /at least one item/)
  refused({ items: [{ title: "x" }], extra: 1 }, /has no argument "extra"/)
  refused({ items: [{ title: "x" }], replace: "yes" }, /replace must be true or false/)
  refused(request(Array.from({ length: 21 }, (_, i) => ({ title: `T${i}` }))), /items holds 21; at most 20 per call/)
  refused(request([{ title: "" }]), /items\[0\]\.title must be a non-empty string/)
  refused(request([{ title: "   " }]), /items\[0\]\.title must be a non-empty string/)
  refused(request([{ title: 42 }]), /items\[0\]\.title must be a non-empty string/)
  refused(request([{ title: "x".repeat(201) }]), /items\[0\]\.title is 201 characters; at most 200/)
  refused(request([{ title: "x", detail: 7 }]), /items\[0\]\.detail must be a string/)
  refused(request([{ title: "x", detail: "d".repeat(1001) }]), /items\[0\]\.detail is 1001 characters; at most 1000/)
  refused(request([{ title: "x", status: "accepted" }]), /items\[0\] has no field "status"/)
  refused({ items: ["x"] }, /items\[0\] must be an object/)
  refused(request([{ id: "Bad", title: "x" }]), /items\[0\]\.id must be a slug/)
  refused(request([{ id: "-lead", title: "x" }]), /items\[0\]\.id must be a slug/)
  refused(request([{ id: "a".repeat(65), title: "x" }]), /items\[0\]\.id is 65 characters; at most 64/)
  refused(request([{ id: "same", title: "x" }, { id: "same", title: "y" }]), /items names the id "same" twice/)
  // The limit of the store.
  let state = model.defaultState()
  for (let call = 0; call < 2; call++) state = model.applyRequest(state, request(Array.from({ length: 20 }, (_, i) => ({ id: `t${call}-${i}`, title: "T" }))), 1).state
  assert.equal(model.counts(state).total, 40)
  refused(request(Array.from({ length: 11 }, (_, i) => ({ id: `n${i}`, title: "T" }))), /that would hold 51 items; at most 50 are stored/, state)
  // Updating stored ones adds none, so it passes.
  assert.equal(model.applyRequest(state, request(Array.from({ length: 20 }, (_, i) => ({ id: `t0-${i}`, title: "T2" }))), 2).state.items.length, 40)
}

// --- decisions, batches and the message ------------------------------------------------------------------
{
  let state = model.applyRequest(model.defaultState(), request([{ id: "a", title: "Fix login" }, { id: "b", title: "Write\ntests" }, { id: "c", title: "C" }]), 1).state
  state = model.decide(state, "a", "accepted", 10)
  state = model.decide(state, "b", "rejected", 20)
  assert.throws(() => model.decide(state, "zzz", "accepted", 1), /no item "zzz"/)
  assert.throws(() => model.decide(state, "a", "pending", 1), /status must be accepted or rejected/)
  const batch = model.unsentDecisions(state)
  assert.deepEqual(batch.map((item) => [item.id, item.status]), [["a", "accepted"], ["b", "rejected"]])
  assert.deepEqual(model.counts(state), { total: 3, pending: 1, accepted: 1, rejected: 1, unsent: 2 })
  assert.equal(model.decisionsMessage(batch), "Todos decisions: Accepted: a Fix login. Rejected: b Write tests.")
  assert.equal(model.batchKey(batch), "a:accepted|b:rejected")
  // Only accepted, only rejected, none.
  assert.equal(model.decisionsMessage(batch.filter((item) => item.status === "accepted")), "Todos decisions: Accepted: a Fix login.")
  assert.equal(model.decisionsMessage(batch.filter((item) => item.status === "rejected")), "Todos decisions: Rejected: b Write tests.")
  assert.equal(model.decisionsMessage([]), "Todos decisions:")
  // A decision has a time of its own, which only a decision sets.
  state = model.decide(state, "a", "rejected", 40)
  assert.equal(state.items[0].decidedAt, 40)
  assert.equal(state.items[2].decidedAt, undefined)
  state = model.applyRequest(state, request([{ id: "a", title: "Fix login again" }]), 50).state
  assert.equal(state.items[0].decidedAt, 40, "a call that updates the task leaves its decision time")
  assert.equal(state.items[0].status, "rejected")
}

// --- a batch: made once, kept until acknowledged, matched to the decision it carried -------------------------
{
  let state = model.applyRequest(model.defaultState(), request([{ id: "a", title: "Fix login" }, { id: "b", title: "Write tests" }, { id: "c", title: "C" }]), 1).state
  assert.equal(model.buildBatch("ses_1", state, 30), null, "nothing decided, no batch")
  state = model.decide(state, "a", "accepted", 10)
  state = model.decide(state, "b", "rejected", 20)
  const batch = model.buildBatch("ses_1", state, 30)
  assert.equal(batch.text, "Todos decisions: Accepted: a Fix login. Rejected: b Write tests.")
  assert.equal(batch.createdAt, 30)
  assert.deepEqual(batch.items, [
    { id: "a", status: "accepted", decidedAt: 10, createdAt: 1 },
    { id: "b", status: "rejected", decidedAt: 20, createdAt: 1 },
  ])
  assert.match(batch.id, /^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/)
  // The batch is made again from the same decisions: another moment, another id. So it is kept.
  assert.notEqual(model.buildBatch("ses_1", state, 31).id, batch.id)
  const waiting = model.withOutbox(state, batch)
  assert.deepEqual(waiting.outbox, batch)
  assert.equal(model.counts(waiting).unsent, 2, "the batch's decisions are still unsent until the server answers")

  // An identical call before the retry touches the tasks, not the batch.
  const touched = model.applyRequest(waiting, request([{ id: "a", title: "Fix login" }]), 50).state
  assert.deepEqual(touched.outbox, batch)
  assert.equal(touched.items[0].updatedAt, 50)
  assert.equal(touched.items[0].decidedAt, 10)
  // The acknowledgement marks sent what still holds the decision that was sent.
  const acked = model.acknowledge(touched, batch, 60)
  assert.deepEqual(acked.sent, ["a", "b"])
  assert.equal(acked.state.outbox, null)
  assert.deepEqual(model.unsentDecisions(acked.state), [])
  assert.equal(acked.state.items[0].sent, true)
  assert.equal(acked.state.items[0].decidedAt, 10)
  // A task decided again since the batch was made keeps its newer decision unsent.
  const redecided = model.decide(waiting, "a", "rejected", 35)
  const ackedAgain = model.acknowledge(redecided, batch, 60)
  assert.deepEqual(ackedAgain.sent, ["b"], "only the decision that was sent is acknowledged")
  assert.deepEqual(model.unsentDecisions(ackedAgain.state).map((item) => [item.id, item.status]), [["a", "rejected"]])
  assert.equal(ackedAgain.state.outbox, null, "the batch is gone either way: what is left goes in the next one")
  // A task cleared and made anew under the same id is not the task that was sent, even decided the same way.
  const cleared = model.clear(waiting, { resolvedOnly: true })
  assert.deepEqual(ids(cleared.state), ["c"])
  const anew = model.applyRequest(model.withOutbox(cleared.state, batch), request([{ id: "a", title: "A new task" }]), 37).state
  const same = model.decide(anew, "a", "accepted", 38)
  const ackedNew = model.acknowledge(same, batch, 60)
  assert.deepEqual(ackedNew.sent, [], "the new task was never sent")
  assert.deepEqual(model.unsentDecisions(ackedNew.state).map((item) => [item.id, item.title]), [["a", "A new task"]])
  assert.equal(ackedNew.state.outbox, null)
  // A batch that no longer matches anything is simply gone.
  const gone = model.acknowledge(model.defaultState(), batch, 60)
  assert.deepEqual([gone.sent, gone.state], [[], { items: [], outbox: null }])
  // Clearing keeps the batch: the decisions were made, and the agent is owed them.
  assert.deepEqual(model.clear(waiting, {}).state.outbox, batch)
  assert.deepEqual(model.applyRequest(waiting, request([{ id: "z", title: "Z" }]), 40).state.outbox, batch)
}

// --- the message id: the server's shape, made once for a batch -------------------------------------------
{
  const items = [
    { id: "a", status: "accepted", decidedAt: 10, createdAt: 1 },
    { id: "b", status: "rejected", decidedAt: 20, createdAt: 1 },
  ]
  const id = model.messageId("ses_1", items, 1700000001234)
  assert.match(id, /^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/, "msg_, 12 hex characters, then 14 of the base-62 alphabet")
  // The time is the batch's moment: 1700000001234 * 0x1000 + 0xabc, of which the server keeps 48 bits.
  const expected = (Math.floor(1700000001234 * 0x1000 + 0xabc) % 2 ** 48).toString(16).padStart(12, "0")
  assert.equal(id.slice(4, 16), expected)
  // The same inputs give the same id; another session, other decisions or another moment give another.
  assert.equal(model.messageId("ses_1", items, 1700000001234), id)
  assert.notEqual(model.messageId("ses_2", items, 1700000001234), id)
  assert.notEqual(model.messageId("ses_1", items.slice(0, 1), 1700000001234), id)
  assert.notEqual(model.messageId("ses_1", items, 1700000001235), id)
  assert.match(model.messageId("ses_1", [{ id: "x", status: "accepted", decidedAt: 0, createdAt: 0 }], 0), /^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/)
  const seen = new Set()
  for (let i = 0; i < 500; i++) seen.add(model.messageId(`ses_${i}`, items, 1700000000000 + i))
  assert.equal(seen.size, 500)
}

// --- status and clear ---------------------------------------------------------------------------------
{
  let state = model.applyRequest(model.defaultState(), request([{ id: "a", title: "A", detail: "d" }, { id: "b", title: "B" }]), 1).state
  state = model.decide(state, "a", "accepted", 2)
  assert.deepEqual(model.summary(state), [
    { id: "a", title: "A", detail: "d", status: "accepted", sent: false },
    { id: "b", title: "B", status: "pending", sent: false },
  ])
  const kept = model.clear(state, { resolvedOnly: true })
  assert.deepEqual([ids(kept.state), kept.removed], [["b"], 1])
  const all = model.clear(state, {})
  assert.deepEqual([ids(all.state), all.removed], [[], 2])
  assert.deepEqual(ids(model.clear(state, undefined).state), [])
  assert.throws(() => model.clear(state, { resolvedOnly: "yes" }), /resolvedOnly must be true or false/)
  assert.throws(() => model.clear(state, { other: true }), /tasks_clear has no argument "other"/)
  assert.throws(() => model.clear(state, []), /takes an object/)
}

// --- a list change never drops a decision the agent has not received ---------------------------------------
{
  // Decided while another task is still pending: nothing has gone, and no batch waits.
  const base = () => model.decide(model.applyRequest(model.defaultState(), request([{ id: "a", title: "A" }, { id: "b", title: "B" }]), 1).state, "a", "accepted", 2)
  // A clear that would drop that decision makes it the waiting batch first: it is still owed, and
  // the footer can send it once the task has left the list.
  const kept = model.clear(base(), { resolvedOnly: true }, 3, "ses_1")
  assert.deepEqual([ids(kept.state), kept.removed], [["b"], 1])
  assert.match(kept.state.outbox.text, /^Todos decisions: Accepted: a A\.$/)
  assert.deepEqual(kept.state.outbox.items, [{ id: "a", status: "accepted", decidedAt: 2, createdAt: 1 }])
  assert.equal(kept.state.outbox.createdAt, 3)
  assert.match(kept.state.outbox.id, /^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/)
  const all = model.clear(base(), {}, 3, "ses_1")
  assert.deepEqual([ids(all.state), all.removed], [[], 2], "a full clear takes the pending task too, and keeps the decision owed")
  assert.deepEqual(all.state.outbox, kept.state.outbox, "the same decisions, the same batch")
  // That batch is acknowledged like any other: nothing is left to mark, and it is gone.
  assert.deepEqual(model.acknowledge(all.state, all.state.outbox, 4), { state: { items: [], outbox: null }, sent: [] })
  // The counts are of the listed tasks; a batch that waits for tasks that left is the footer's to show.
  assert.deepEqual(model.counts(kept.state), { total: 1, pending: 1, accepted: 0, rejected: 0, unsent: 0 })
  // The documented flow clears only what has reached the agent: no batch is made, and nothing waits.
  const waiting = model.withOutbox(base(), model.buildBatch("ses_1", base(), 3))
  const sent = model.acknowledge(waiting, waiting.outbox, 4).state
  assert.deepEqual(model.clear(sent, { resolvedOnly: true }, 5, "ses_1"), { state: { items: [sent.items[1]], outbox: null }, removed: 1 })
  assert.deepEqual(model.clear(sent, {}, 5, "ses_1"), { state: { items: [], outbox: null }, removed: 2 })
  assert.equal(model.clear(model.defaultState(), {}, 5, "ses_1").state.outbox, null)

  // A replace that would drop the decision does the same; the tasks the call names stay.
  const fresh = model.applyRequest(model.defaultState(), request([{ id: "a", title: "A" }, { id: "b", title: "B" }]), 1).state
  assert.deepEqual(model.applyRequest(fresh, request([{ id: "a", title: "A2" }], true), 2, "ses_1"), {
    state: { items: [{ id: "a", title: "A2", status: "pending", sent: false, createdAt: 1, updatedAt: 2 }], outbox: null },
    added: [],
    updated: ["a"],
    removed: 1,
  }, "nothing decided: a replace makes no batch")
  const replaced = model.applyRequest(base(), request([{ id: "b", title: "B2" }], true), 3, "ses_1")
  assert.deepEqual([ids(replaced.state), replaced.removed, replaced.updated], [["b"], 1, ["b"]])
  assert.deepEqual(replaced.state.outbox, kept.state.outbox)
  // A named task whose decision has not gone stays listed and joins that batch: one message carries both.
  const named = model.applyRequest(model.decide(base(), "b", "rejected", 4), request([{ id: "b", title: "B2" }], true), 5, "ses_1")
  assert.deepEqual([ids(named.state), named.removed], [["b"], 1])
  assert.equal(named.state.outbox.text, "Todos decisions: Accepted: a A. Rejected: b B.")
  assert.equal(model.counts(named.state).unsent, 1, "the named task's decision has not gone either")
  const ackedNamed = model.acknowledge(named.state, named.state.outbox, 6)
  assert.deepEqual([ackedNamed.sent, ackedNamed.state.items[0].sent, ackedNamed.state.outbox], [["b"], true, null])

  // With a batch already waiting, a task decided since it was made cannot join it: a clear or a
  // replace leaves that task listed rather than lose its decision. It goes in the batch after.
  const since = model.decide(waiting, "b", "rejected", 4)
  const held = model.clear(since, { resolvedOnly: true }, 5, "ses_1")
  assert.deepEqual([ids(held.state), held.removed], [["b"], 1], "the carried decision goes with its batch; the later one keeps its task")
  assert.deepEqual(held.state.outbox, waiting.outbox, "the waiting batch is not touched")
  assert.deepEqual(ids(model.clear(since, {}, 5, "ses_1").state), ["b"], "and a full clear holds it too")
  const heldReplace = model.applyRequest(since, request([{ id: "c", title: "C" }], true), 5, "ses_1")
  assert.deepEqual([ids(heldReplace.state), heldReplace.removed], [["b", "c"], 1], "a replace holds it in its place, before what is added")
  assert.deepEqual(model.acknowledge(held.state, waiting.outbox, 6), { state: { items: since.items.slice(1), outbox: null }, sent: [] })
  assert.deepEqual(model.unsentDecisions(model.acknowledge(held.state, waiting.outbox, 6).state).map((item) => [item.id, item.status]), [["b", "rejected"]], "the held decision is the next batch")
  // A waiting batch carries what it carries: a task it names may leave, and one never decided may go.
  const gone = model.clear(waiting, {}, 5, "ses_1")
  assert.deepEqual([ids(gone.state), gone.removed, gone.state.outbox], [[], 2, waiting.outbox])
  assert.deepEqual(model.applyRequest(waiting, request([{ id: "c", title: "C" }], true), 5, "ses_1"), {
    state: { items: [{ id: "c", title: "C", status: "pending", sent: false, createdAt: 5, updatedAt: 5 }], outbox: waiting.outbox },
    added: ["c"],
    updated: [],
    removed: 2,
  })
}

// --- slugs ---------------------------------------------------------------------------------------------
assert.equal(model.slug("Fix the login!"), "fix-the-login")
assert.equal(model.slug("  --Write tests--  "), "write-tests")
assert.equal(model.slug("Éé 42"), "42")
assert.equal(model.slug("!!!"), "task")
assert.equal(model.slug("a".repeat(60)), "a".repeat(28))

// --- the pill and the notification ------------------------------------------------------------------------
assert.equal(model.plural(1, "todo"), "1 todo")
assert.equal(model.plural(3, "todo"), "3 todos")
assert.equal(model.plural(2, "decision"), "2 decisions", "the footer counts decisions with the same helper")
assert.equal(model.pillLabel(1), "1 todo for you")
assert.equal(model.pillLabel(3), "3 todos for you")
assert.equal(model.notificationBody(1), "1 todo for you in the Todos panel")
assert.equal(model.notificationBody(3), "3 todos for you in the Todos panel")
// The key names the session and the tasks added, whatever their order; another session or other
// tasks give another.
const noteId = model.notificationId("ses_1", ["a", "b"])
assert.match(noteId, /^opencode-tasks:ses_1:[0-9a-f]{16}$/)
assert.equal(model.notificationId("ses_1", ["b", "a"]), noteId, "the order of the tasks does not matter")
assert.notEqual(model.notificationId("ses_2", ["a", "b"]), noteId)
assert.notEqual(model.notificationId("ses_1", ["a", "b", "c"]), noteId)
assert.notEqual(model.notificationId("ses_1", ["a"]), model.notificationId("ses_1", ["b"]))
assert.notEqual(model.notificationId("ses_1", ["a"]), model.notificationId("ses_1", ["ab"]))
assert.notEqual(model.notificationId("ses_1", ["a,b"]), model.notificationId("ses_1", ["a", "b"]), "a comma in an id cannot forge another batch's key")
const keys = new Set()
for (let i = 0; i < 2000; i++) keys.add(model.notificationId("ses_1", [`t${i}`]))
assert.equal(keys.size, 2000, "two thousand single-task batches, two thousand keys")
const added = ["b", "a"]
model.notificationId("ses_1", added)
assert.deepEqual(added, ["b", "a"], "the caller's list is not reordered")
// The notification itself: the session, and its server when that is known, so a click opens the session.
assert.deepEqual(model.notification("ses_1", 2, ["a", "b"], "local"), {
  id: noteId,
  title: "Todos",
  body: "2 todos for you in the Todos panel",
  sessionId: "ses_1",
  server: "local",
})
const withoutServer = model.notification("ses_1", 1, ["a"], undefined)
assert.deepEqual(withoutServer, { id: model.notificationId("ses_1", ["a"]), title: "Todos", body: "1 todo for you in the Todos panel", sessionId: "ses_1" })
assert.equal(Object.hasOwn(withoutServer, "server"), false)
assert.equal(Object.hasOwn(model.notification("ses_1", 1, ["a"], ""), "server"), false)

console.log("model tests passed")
