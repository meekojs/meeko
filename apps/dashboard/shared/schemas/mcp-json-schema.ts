// The JSON Schema that the clients of an MCP server read. Valibot alone does not produce it, so each
// input is written next to its own.

/** An object schema that admits only its properties. */
export const objectSchema = (properties: Record<string, object>, required: readonly string[] = []) => ({ type: 'object', additionalProperties: false, required, properties })

/** `toJsonSchema` of an MCP server: the schema written for each input. */
export const jsonSchemaOf =
	(schemas: ReadonlyMap<unknown, object>) =>
	(schema: unknown): object => {
		const json = schemas.get(schema)
		if (!json) throw new TypeError('An input of an MCP server has no JSON Schema')
		return json
	}
