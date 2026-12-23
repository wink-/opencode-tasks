import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { loadContract } from "./contract.mjs"
import { parseToml } from "./manifest.mjs"
import { validate } from "./schema.mjs"
import { usedConstructors } from "./tools/extract-contract.mjs"

// Checks what Desktop relies on in the package layout and the manifest:
// - `exports["./gui-experimental"]` must resolve to a file named `plugin.toml`,
// - Desktop reads only `plugin.toml`, `*.js`, `locales/*.json` and `icons/*.svg` from that folder,
// - `plugin.toml` must satisfy the release's own plugin.schema.json, kept beside the allowlist,
// - the stores the scripts read must be declared, and the capabilities they need must be asked for.

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const read = (rel) => readFileSync(join(root, rel), "utf8")
const contract = loadContract()
const pkg = JSON.parse(read("package.json"))
const manifest = parseToml(read("gui/plugin.toml"))
const release = contract.label.match(/@ (v\d+\.\d+\.\d+)\)/)
const SCHEMA = `tests/contracts/plugin.schema.${release ? release[1] : "unknown"}.json`

// --- plugin.toml against the release's schema -------------------------------------------------------
// The schema is the release's own file, unchanged: its digest was recorded as it was taken, and
// the committed copy must still match it.
const schemaBytes = readFileSync(join(root, SCHEMA))
const recorded = read(`tests/contracts/plugin.schema.${release ? release[1] : "unknown"}.sha256`).trim()
assert.match(recorded, /^[0-9a-f]{64}$/, `tests/contracts: the schema's digest file is malformed`)
assert.equal(createHash("sha256").update(schemaBytes).digest("hex"), recorded, `${SCHEMA} differs from the release's file: take it again from the release, never edit it`)
const problems = validate(manifest, JSON.parse(schemaBytes.toString("utf8")))
assert.deepEqual(problems, [], `plugin.toml does not satisfy ${SCHEMA}:\n  ${problems.join("\n  ")}`)

// The manifest names this plugin, as the assignment fixed it.
assert.equal(manifest.id, "opencode-tasks")
assert.equal(manifest.name, "Tasks")
assert.match(manifest.version, /^\d+\.\d+\.\d+$/, "plugin.toml: version is semver")
assert.match(manifest.contract, /^\d+\.\d+$/, "plugin.toml: contract is MAJOR.MINOR")
// The allowlist is taken from a host at least as new as the contract the manifest asks for.
const [major, minor] = manifest.contract.split(".").map(Number)
const [haveMajor, haveMinor] = contract.version.split(".").map(Number)
assert.ok(haveMajor === major && haveMinor >= minor, `plugin.toml targets contract ${manifest.contract}; the allowlist is from ${contract.version}. Regenerate it for the release the plugin targets`)
assert.deepEqual(manifest.capabilities, ["server-write"], "plugin.toml: sending decisions needs the server-write capability, and nothing else")
assert.deepEqual(
  (manifest.stores || []).map((store) => [store.name, store.scope]),
  [["tasks", "session"]],
  "plugin.toml: one store, tasks, one value per session",
)

// Every session store the window half reads is declared with the scope it is read with.
const declared = new Map((manifest.stores || []).map((store) => [store.name, store.scope]))
for (const [, name] of read("gui/init.js").matchAll(/Store\.SessionValue\(\s*"([^"]+)"/g)) {
  assert.equal(declared.get(name), "session", `plugin.toml: gui/init.js reads "${name}" per session, but does not declare it so`)
}
assert.equal(read("gui/init.js").includes("Store.Value("), false, "plugin.toml: a global store is read but the plugin keeps everything per session")
// A POST needs the capability, and the capability is used for a POST and nothing else.
assert.match(read("gui/init.js"), /Server\.RequestAsync\(\s*"POST"/, "gui/init.js: server-write is declared for a POST the scripts never make")
assert.doesNotMatch(read("gui/init.js"), /Server\.RequestAsync\(\s*"(PUT|PATCH|DELETE)"/, "gui/init.js: only a POST is sent")

// --- package.json ------------------------------------------------------------------------------------
assert.equal(pkg.name, manifest.id, "package.json name and plugin.toml id must match, or the server and Desktop list two ids")
assert.equal(pkg.version, manifest.version, "package.json version and plugin.toml version must match")
const guiExport = pkg.exports && pkg.exports["./gui-experimental"]
assert.equal(typeof guiExport, "string", 'package.json: exports["./gui-experimental"] is required')
assert.equal(basename(guiExport), "plugin.toml", 'exports["./gui-experimental"] must resolve to a file named plugin.toml; Desktop ignores any other target')
assert.ok(statSync(join(root, guiExport)).isFile(), `package.json: ${guiExport} does not exist`)
assert.deepEqual(Object.keys(pkg.exports), ["./gui-experimental"], "package.json: the package is the GUI part only: no server, TUI or web entry")
assert.deepEqual(pkg.files, ["gui"], "package.json: files lists the GUI folder and nothing else")
assert.equal(pkg.type, "module", 'package.json: "type" is "module", so the tests are ES modules; the GUI scripts are CommonJS by a wrapper of their own')

// --- the GUI folder -----------------------------------------------------------------------------------
const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [relative(join(root, "gui"), path).split(/[\\/]/).join("/")]
  })
const READ_BY_DESKTOP = /^(plugin\.toml|[^/]+\.js|locales\/[^/]+\.json|icons\/[^/]+\.svg)$/
for (const file of files(join(root, "gui"))) {
  assert.match(file, READ_BY_DESKTOP, `gui/${file}: Desktop reads only plugin.toml, *.js, locales/*.json and icons/*.svg`)
}
assert.ok(files(join(root, "gui")).includes(manifest.entry || "init.js"), "plugin.toml: the window half's script is missing")
// Every module the scripts require is one of the folder's own, or one of the two the host provides.
const provided = new Set(["@opencode/plugin", "@opencode/ui"])
const inFolder = new Set(files(join(root, "gui")).filter((file) => file.endsWith(".js")).map((file) => `./${file.replace(/\.js$/, "")}`))
for (const file of files(join(root, "gui")).filter((name) => name.endsWith(".js"))) {
  for (const [, id] of read(`gui/${file}`).matchAll(/\brequire\(\s*"([^"]+)"\s*\)/g)) {
    assert.ok(provided.has(id) || inFolder.has(id), `gui/${file}: requires "${id}", which is neither the host's nor a module of the folder`)
  }
}

// --- the allowlist covers every constructor the window half uses -------------------------------------
for (const name of usedConstructors(join(root, "gui"))) {
  assert.ok(contract.has(name), `tests/contracts does not cover ui.${name}(); re-run tests/tools/extract-contract.mjs`)
}

console.log(`package tests passed (plugin.toml ${manifest.id}@${manifest.version}, contract ${manifest.contract}, satisfies ${SCHEMA})`)
