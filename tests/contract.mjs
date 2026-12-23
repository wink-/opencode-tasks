// A contract allowlist for the GUI test harness.
//
// OpenCode Desktop ignores an unknown key in a `ui.*` props object or a spec object: it logs one
// warning and falls back to the default. A permissive mock hides that, so a handler such as
// `onContextMenu` on `ui.row` passed every test while never running in the app.
//
// The harness routes each props object, spec object, service member and enum value through this
// guard, which accepts only what the generated declarations of the targeted OpenCode release
// define (tests/contracts/*.json, written by tests/tools/extract-contract.mjs). A `ui.*`
// constructor that is not in the allowlist fails closed.

import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const CONTRACT_FILE = resolve(dirname(fileURLToPath(import.meta.url)), "contracts/opencode-plugin-contract.v2.6.7.json")

/** @param {string} where - the plugin's call site, such as `gui/init.js:251`. */
export function loadContract(file = CONTRACT_FILE) {
  const data = JSON.parse(readFileSync(file, "utf8"))
  const release = [data.source.repository, data.source.ref].filter(Boolean).join(" @ ")
  const label = `OpenCode plugin contract ${data.contract}${release ? ` (${release})` : ""}`
  const types = new Map()
  const type = (name) => {
    if (!data.interfaces[name]) throw new Error(`${label}: the allowlist has no ${name}`)
    if (!types.has(name)) {
      types.set(name, { members: new Set(data.interfaces[name].members), literals: data.interfaces[name].literals })
    }
    return types.get(name)
  }
  const fail = (message) => {
    throw new Error(`Contract violation (${label}): ${message}`)
  }
  const allowed = (value, union) =>
    typeof value === "number" ? union.number : typeof value === "string" ? union.strings.includes(value) : true
  const must = (union) =>
    union.strings.length
      ? `must be one of ${union.strings.map((s) => JSON.stringify(s)).join(", ")}${union.number ? " or a number" : ""}`
      : "must be a number"

  /** Checks an object's keys and string values against the union of `names`. */
  function check(kind, names, object, where) {
    if (!object || typeof object !== "object") return object
    for (const [key, value] of Object.entries(object)) {
      const owners = names.filter((n) => type(n).members.has(key))
      if (!owners.length) {
        fail(`${where}: ${names.join(" | ")} has no "${key}". Desktop ignores an unknown key, so "${kind}.${key}" would silently do nothing.`)
      }
      const union = owners.map((n) => type(n).literals[key]).find(Boolean)
      if (union && !allowed(value, union)) fail(`${where}: ${kind}.${key} ${must(union)}, not ${JSON.stringify(value)}.`)
    }
    return object
  }

  return {
    label,
    /** The contract version the allowlist was taken from, such as `1.21`. */
    version: data.contract,
    /** The plugin.toml enumerations: `StoreScope`, `Capability`, `Platform` and `Channel`. */
    enums: data.manifest.enums,
    /** Whether the allowlist covers `ui.<name>()`. */
    has: (name) => Object.hasOwn(data.ui, name),
    /** A `ui.*` props object, such as the first argument of `ui.row`. */
    ui(name, props, where) {
      const owners = data.ui[name]
      if (!owners) fail(`${where}: the allowlist does not cover ui.${name}(). Re-run tests/tools/extract-contract.mjs for the targeted OpenCode release.`)
      return check(`ui.${name}`, owners, props, where)
    },
    /** A spec object: a panel, a command, its slash form, a `session.panel` menu item, an MCP tool, the options of opening a panel and of a server request. */
    spec(kind, object, where) {
      const name = data.specs[kind]
      if (!name) fail(`${where}: the allowlist does not cover the "${kind}" spec.`)
      return check(kind, [name], object, where)
    },
    /** A window-half context: `ctx.<member>` must exist on `WindowContext`. */
    context(impl, where) {
      const members = type(data.context).members
      return new Proxy(impl, {
        get(target, key) {
          if (typeof key === "string" && !members.has(key)) fail(`${where}: WindowContext has no "${key}".`)
          return target[key]
        },
      })
    },
    /** A host service: an unknown member is `undefined` in the app, and fails when called. */
    service(name, impl, where) {
      const owner = data.services[name]
      if (!owner) fail(`${where}: ctx.GetService has no "${name}" service.`)
      const members = type(owner).members
      return new Proxy(impl, {
        get(target, key) {
          if (typeof key === "string" && !members.has(key)) fail(`${where}: the ${name} service has no "${key}".`)
          return target[key]
        },
      })
    },
  }
}
