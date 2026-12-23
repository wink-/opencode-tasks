#!/usr/bin/env node
// Type-checks the GUI scripts against OpenCode Desktop's real plugin declarations, with TypeScript.
//
//   node tests/typecheck-gui.mjs --dts <opencode.d.ts> [--tsc <typescript/bin/tsc>]
//
// The declarations are not kept in this repository. Download the ones for the release the plugin
// was verified against (the release is recorded in tests/contracts/opencode-plugin-contract.v2.6.7.json):
//
//   curl -fsSL -o /tmp/opencode/opencode.d.ts \
//     https://raw.githubusercontent.com/anomalyco/opencode/v2.6.7/packages/desktop/plugins/opencode.d.ts
//
// The default tests hold the scripts to the same contract without TypeScript, through the
// allowlist; this is the full check, on the declarations themselves.

import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseToml } from "./manifest.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")

function parseArgs(argv) {
  const out = { dts: undefined, tsc: undefined }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dts") out.dts = argv[++i]
    else if (argv[i] === "--tsc") out.tsc = argv[++i]
    else {
      console.error("usage: node tests/typecheck-gui.mjs --dts <opencode.d.ts> [--tsc <typescript/bin/tsc>]")
      process.exit(argv[i] === "--help" || argv[i] === "-h" ? 0 : 2)
    }
  }
  if (!out.dts || !existsSync(out.dts)) {
    console.error("pass --dts <path to the release's packages/desktop/plugins/opencode.d.ts>")
    process.exit(2)
  }
  return out
}

function findTsc(explicit) {
  if (explicit) return explicit
  try {
    return createRequire(import.meta.url).resolve("typescript/bin/tsc")
  } catch {
    console.error("TypeScript is not installed here: pass --tsc <path to typescript/bin/tsc>")
    process.exit(2)
  }
}

const args = parseArgs(process.argv.slice(2))
const tsc = findTsc(args.tsc)
const dts = readFileSync(args.dts, "utf8")

// The declarations must know every API the manifest targets.
const declared = /^\/\/ OpenCode plugin contract (\d+)\.(\d+):/.exec(dts)
const target = parseToml(readFileSync(join(root, "gui/plugin.toml"), "utf8")).contract
if (!declared) {
  console.error(`${args.dts} is not an OpenCode plugin declaration file`)
  process.exit(2)
}
const [major, minor] = target.split(".").map(Number)
if (Number(declared[1]) !== major || Number(declared[2]) < minor) {
  console.error(`plugin.toml targets contract ${target}, but ${args.dts} declares ${declared[1]}.${declared[2]}`)
  process.exit(2)
}

// A private project: the declarations, the GUI scripts, and nothing else that could satisfy a require.
const base = process.env.OPENCODE_TMP || (existsSync("/tmp/opencode") ? "/tmp/opencode" : tmpdir())
mkdirSync(base, { recursive: true })
const dir = mkdtempSync(join(base, "opencode-tasks-typecheck-"))
let status = 1
try {
  const copied = join(dir, "opencode.d.ts")
  copyFileSync(args.dts, copied)
  const scripts = readdirSync(join(root, "gui")).filter((name) => name.endsWith(".js")).map((name) => join(root, "gui", name))
  const config = join(dir, "tsconfig.json")
  writeFileSync(
    config,
    JSON.stringify(
      {
        compilerOptions: {
          allowJs: true,
          checkJs: true,
          noEmit: true,
          strict: true,
          // The scripts are plain JavaScript; parameter types are inferred, not annotated.
          noImplicitAny: false,
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          types: [],
          skipLibCheck: true,
          lib: ["ES2023"],
        },
        files: [copied, ...scripts],
      },
      null,
      2,
    ),
  )
  console.log(`type-checking gui/*.js against ${args.dts} (contract ${declared[1]}.${declared[2]}; plugin targets ${target})`)
  // `process.exit()` does not run `finally`, so the exit status is taken out first.
  status = spawnSync(process.execPath, [tsc, "--noEmit", "-p", config, "--pretty", "false"], { stdio: "inherit" }).status ?? 1
} finally {
  rmSync(dir, { recursive: true, force: true })
}
if (status === 0) console.log("typecheck passed")
process.exit(status)
