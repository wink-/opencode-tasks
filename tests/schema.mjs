// A small JSON Schema validator for the keywords plugin.schema.json uses (draft 7): type,
// required, properties, additionalProperties, pattern, enum, const, items, uniqueItems, the
// length and range limits, anyOf, oneOf, allOf, not, and local $ref. `format` is an annotation
// there and is not checked. It returns the problems it finds, each with its path.

/** @param {unknown} value @param {any} schema @param {any} root @param {string} path @returns {string[]} */
export function validate(value, schema, root = schema, path = "$") {
  if (!schema || typeof schema !== "object") return []
  if (typeof schema.$ref === "string") {
    if (!schema.$ref.startsWith("#/")) return [`${path}: a $ref this validator cannot follow: ${schema.$ref}`]
    const target = schema.$ref
      .slice(2)
      .split("/")
      .reduce((node, part) => (node == null ? undefined : node[part.replace(/~1/g, "/").replace(/~0/g, "~")]), root)
    if (target === undefined) return [`${path}: $ref ${schema.$ref} points at nothing`]
    const rest = { ...schema }
    delete rest.$ref
    return [...validate(value, target, root, path), ...validate(value, rest, root, path)]
  }
  const problems = []
  const type = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type]
  if (type.length) {
    const kind = Array.isArray(value) ? "array" : value === null ? "null" : typeof value
    const name = kind === "number" && Number.isInteger(value) ? "integer" : kind
    const fits = (want) => want === name || (want === "number" && kind === "number") || (want === "integer" && kind === "number" && Number.isInteger(value))
    if (!type.some(fits)) problems.push(`${path}: must be ${type.join(" or ")}, not ${name}`)
    if (problems.length) return problems
  }
  if (schema.enum !== undefined && !schema.enum.some((entry) => JSON.stringify(entry) === JSON.stringify(value))) {
    problems.push(`${path}: must be one of ${schema.enum.map((entry) => JSON.stringify(entry)).join(", ")}, not ${JSON.stringify(value)}`)
  }
  if (schema.const !== undefined && JSON.stringify(schema.const) !== JSON.stringify(value)) {
    problems.push(`${path}: must be ${JSON.stringify(schema.const)}`)
  }
  if (typeof value === "string") {
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, "u").test(value)) {
      problems.push(`${path}: ${JSON.stringify(value)} does not match ${schema.pattern}`)
    }
    if (schema.minLength !== undefined && value.length < schema.minLength) problems.push(`${path}: shorter than ${schema.minLength}`)
    if (schema.maxLength !== undefined && value.length > schema.maxLength) problems.push(`${path}: longer than ${schema.maxLength}`)
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) problems.push(`${path}: less than ${schema.minimum}`)
    if (schema.maximum !== undefined && value > schema.maximum) problems.push(`${path}: more than ${schema.maximum}`)
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) problems.push(`${path}: fewer than ${schema.minItems} items`)
    if (schema.maxItems !== undefined && value.length > schema.maxItems) problems.push(`${path}: more than ${schema.maxItems} items`)
    if (schema.uniqueItems === true) {
      const seen = new Set()
      for (const entry of value) {
        const key = JSON.stringify(entry)
        if (seen.has(key)) problems.push(`${path}: lists ${key} more than once`)
        seen.add(key)
      }
    }
    if (schema.items !== undefined) value.forEach((entry, index) => problems.push(...validate(entry, schema.items, root, `${path}[${index}]`)))
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const key of schema.required || []) {
      if (!Object.hasOwn(value, key)) problems.push(`${path}: "${key}" is required`)
    }
    const properties = schema.properties || {}
    for (const [key, entry] of Object.entries(value)) {
      if (Object.hasOwn(properties, key)) problems.push(...validate(entry, properties[key], root, `${path}.${key}`))
      else if (schema.additionalProperties === false) problems.push(`${path}: no such property "${key}"`)
      else if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        problems.push(...validate(entry, schema.additionalProperties, root, `${path}.${key}`))
      }
    }
  }
  for (const [keyword, sense] of [["anyOf", "some"], ["oneOf", "one"], ["allOf", "every"]]) {
    if (schema[keyword] === undefined) continue
    const counts = schema[keyword].map((option) => validate(value, option, root, path).length)
    const good = sense === "some" ? counts.some((n) => n === 0) : sense === "one" ? counts.filter((n) => n === 0).length === 1 : counts.every((n) => n === 0)
    if (!good) problems.push(`${path}: matches ${counts.filter((n) => n === 0).length} of ${schema[keyword].length} ${keyword} options (${sense} needed)`)
  }
  if (schema.not !== undefined && validate(value, schema.not, root, path).length === 0) problems.push(`${path}: must not match ${JSON.stringify(schema.not)}`)
  return problems
}
