// Reads the subset of TOML that plugin.toml uses: `key = value` lines, `[table]` and
// `[[array-of-tables]]` headers, and strings, numbers, booleans and one-dimensional arrays of
// them. Anything else throws, so a construct this reader does not understand can never pass as
// an empty or partial manifest.

const ESCAPES = { n: "\n", t: "\t", r: "\r", '"': '"', "\\": "\\" }
const KEY = /^\s*([A-Za-z0-9_-]+)\s*=\s*(.*)$/
const HEADER = /^\[\[?\s*([A-Za-z0-9_-]+)\s*\]\]?\s*$/

/** Parses one value at the start of `src`; returns `{ value, rest }`. */
function parseValue(src, where) {
  const s = src.trimStart()
  if (s.startsWith('"')) {
    let out = ""
    for (let i = 1; i < s.length; i++) {
      const ch = s[i]
      if (ch === '"') return { value: out, rest: s.slice(i + 1) }
      if (ch === "\\") out += ESCAPES[s[++i]] ?? s[i]
      else out += ch
    }
    throw new Error(`${where}: unterminated string`)
  }
  if (s.startsWith("[")) {
    const items = []
    let rest = s.slice(1)
    for (;;) {
      if (rest.trimStart().startsWith("]")) return { value: items, rest: rest.trimStart().slice(1) }
      const parsed = parseValue(rest, where)
      items.push(parsed.value)
      rest = parsed.rest.trimStart()
      if (rest.startsWith(",")) rest = rest.slice(1)
      else if (!rest.startsWith("]")) throw new Error(`${where}: expected "," or "]" after ${JSON.stringify(parsed.value)}`)
    }
  }
  for (const [word, value] of [["true", true], ["false", false]]) {
    if (s.startsWith(word) && /[\s#]/.test(s[word.length] || " ")) return { value, rest: s.slice(word.length) }
  }
  const num = /^-?\d+(?:\.\d+)?(?=[\s#])/.exec(s)
  if (num) return { value: Number(num[0]), rest: s.slice(num[0].length) }
  throw new Error(`${where}: unsupported value ${JSON.stringify(src.trim())}`)
}

/** @returns {Record<string, any>} */
export function parseToml(text, where = "plugin.toml") {
  const root = {}
  let table = root
  text.split(/\r?\n/).forEach((raw, index) => {
    const at = `${where}:${index + 1}`
    if (!raw.trim() || raw.trimStart().startsWith("#")) return
    const header = HEADER.exec(raw)
    if (header) {
      const name = header[1]
      if (raw.startsWith("[[")) (root[name] ||= []).push((table = {}))
      else root[name] = table = {}
      return
    }
    const m = KEY.exec(raw)
    if (!m) throw new Error(`${at}: expected a key or a table header, got ${JSON.stringify(raw.trim())}`)
    const parsed = parseValue(m[2], at)
    const rest = parsed.rest.trim()
    if (rest && !rest.startsWith("#")) throw new Error(`${at}: unexpected ${JSON.stringify(rest)}`)
    table[m[1]] = parsed.value
  })
  return root
}
