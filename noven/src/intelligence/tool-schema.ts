interface Param {
  readonly required?: boolean
  readonly type: string
  readonly description?: string
  readonly enum?: readonly string[]
  readonly properties?: Readonly<Record<string, Param>>
  readonly items?: Param
  readonly minItems?: number
  readonly maxItems?: number
  readonly additionalProperties?: boolean
}

function describe(spec: Param): object {
  const { required: _presence, items, properties, ...value } = spec
  return { ...value, ...(items && { items: describe(items) }), ...(properties && toolSchema(properties, spec.additionalProperties)) }
}

/** Convert Noven's tool descriptions to a shared object schema, including nested task lists. */
export function toolSchema(parameters: Readonly<Record<string, Param>>, additionalProperties = false): object {
  const entries = Object.entries(parameters)
  return {
    type: 'object', additionalProperties,
    required: entries.filter(([, field]) => field.required).map(([name]) => name),
    properties: Object.fromEntries(entries.map(([name, field]) => [name, describe(field)])),
  }
}
