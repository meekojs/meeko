import type { Schema } from '@meekojs/meeko/server'

/** Un JSON Schema, como objeto listo para `JSON.stringify`. */
export type JsonSchema = Readonly<Record<string, unknown>>

/** Versión de JSON Schema que se pide a la librería del esquema. */
const JSON_SCHEMA_TARGET = 'draft-2020-12'

/**
 * Esquema Standard Schema que sabe describirse como JSON Schema, con la interfaz Standard JSON Schema
 * (`~standard.jsonSchema`) o con un método `toJSONSchema`. Los de Zod 4 tienen las dos.
 */
export type JsonSchemaSource = Schema<unknown, unknown> & {
	readonly '~standard': { readonly jsonSchema?: { readonly input: (options: { readonly target: typeof JSON_SCHEMA_TARGET }) => Record<string, unknown> } }
	readonly toJSONSchema?: (options: { readonly io: 'input'; readonly target: typeof JSON_SCHEMA_TARGET }) => object
}

/** Opciones de {@link strictJsonSchema}. */
export interface StrictJsonSchemaOptions {
	/**
	 * Qué hacer con una propiedad opcional sin valor por defecto: `nullable` (por defecto) la hace
	 * obligatoria y acepta `null`; `error` lanza, para descubrirla al escribir el esquema.
	 */
	readonly optional?: 'error' | 'nullable'
}

/** Formatos de texto que admite la salida estructurada de Claude. */
const SUPPORTED_FORMATS: ReadonlySet<unknown> = new Set(['date', 'date-time', 'duration', 'email', 'hostname', 'ipv4', 'ipv6', 'time', 'uri', 'uuid'])

/** Restricciones que la API rechaza y que el modelo sí entiende escritas en la descripción. */
const DESCRIBED_KEYWORDS = ['contentEncoding', 'contentMediaType', 'examples', 'exclusiveMaximum', 'exclusiveMinimum', 'maxItems', 'maxLength', 'maxProperties', 'maximum', 'minLength', 'minProperties', 'minimum', 'multipleOf', 'uniqueItems'] as const

/** Palabras clave que cambian la forma del valor y no tienen equivalente estricto. */
const REJECTED_KEYWORDS = ['contains', 'dependentRequired', 'dependentSchemas', 'else', 'if', 'not', 'patternProperties', 'prefixItems', 'then'] as const

/** Palabras clave que la API no admite junto a `anyOf`. */
const SHAPE_KEYWORDS = ['$ref', 'const', 'enum', 'items', 'properties', 'type'] as const

/** Repetición máxima de un `{n,m}` que se deja en un patrón; la API rechaza los rangos grandes. */
const MAX_PATTERN_REPEAT = 100

/** Estado de una conversión: de dónde salen las definiciones y cuáles están ya convertidas. */
interface Conversion {
	/** Definiciones en curso, para detectar un esquema recursivo. */
	readonly active: Set<string>
	readonly converted: Map<string, JsonSchema>
	readonly optional: 'error' | 'nullable'
	readonly root: JsonSchema
}

function isObject(value: unknown): value is JsonSchema {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function unsupported(path: string, reason: string): TypeError {
	return new TypeError(`El esquema no se puede usar en modo estricto: ${path || 'la raíz'} ${reason}`)
}

/** Si la API admite un patrón: sin grupos especiales, sin referencias ni límites de palabra y sin rangos grandes. */
function isSimplePattern(pattern: string): boolean {
	if (pattern.includes('(?')) return false
	for (const [, escaped] of pattern.matchAll(/\\(.)/g)) if (/[^dws\W]/.test(escaped ?? '')) return false
	for (const [, min, max] of pattern.matchAll(/\{(\d+)(?:,(\d*))?\}/g)) if (Math.max(Number(min), Number(max ?? 0)) > MAX_PATTERN_REPEAT) return false
	return true
}

/** Añade a la descripción las restricciones que se han quitado del esquema, como `{minimum: 1, maximum: 5}`. */
function describe(description: unknown, constraints: readonly (readonly [string, unknown])[]): string | undefined {
	const text = typeof description === 'string' ? description : ''
	if (constraints.length === 0) return text || undefined
	const note = `{${constraints.map(([keyword, value]) => `${keyword}: ${JSON.stringify(value)}`).join(', ')}}`
	return text ? `${text}\n\n${note}` : note
}

/** Separa las restricciones que la API acepta de las que tienen que ir en la descripción. */
function splitConstraints(node: JsonSchema): { described: (readonly [string, unknown])[]; kept: Record<string, unknown> } {
	const kept: Record<string, unknown> = {}
	const described: (readonly [string, unknown])[] = []
	const { format, minItems, pattern } = node
	if (SUPPORTED_FORMATS.has(format)) kept.format = format
	else if (format !== undefined) described.push(['format', format])
	// A supported format already limits the text, and the pattern that comes with it is usually too complex.
	if (typeof pattern === 'string' && kept.format === undefined) {
		if (isSimplePattern(pattern)) kept.pattern = pattern
		else described.push(['pattern', pattern])
	}
	if (typeof minItems === 'number') {
		kept.minItems = Math.min(minItems, 1)
		if (minItems > 1) described.push(['minItems', minItems])
	}
	for (const keyword of DESCRIBED_KEYWORDS) {
		const value = node[keyword]
		// The bounds of a safe integer say nothing to the model.
		if (value !== undefined && Math.abs(Number(value)) !== Number.MAX_SAFE_INTEGER) described.push([keyword, value])
	}
	return { described, kept }
}

/**
 * Integra `allOf` en el propio esquema. Una sola parte se funde con él; varias que solo añaden
 * restricciones (dos `pattern`, por ejemplo) pasan a la descripción.
 */
function flattenAllOf(node: JsonSchema, path: string): JsonSchema {
	const { allOf, ...rest } = node
	if (allOf === undefined) return node
	const parts = (Array.isArray(allOf) ? allOf : []).filter(isObject)
	if (parts.length === 1) return flattenAllOf({ ...parts[0], ...rest }, path)
	const constraints = parts.flatMap((part) => Object.entries(part))
	const shapes = ['allOf', 'anyOf', 'oneOf', ...SHAPE_KEYWORDS, ...REJECTED_KEYWORDS]
	if (constraints.some(([keyword]) => shapes.includes(keyword))) throw unsupported(path, 'combina varios esquemas con allOf. Júntalos en un solo objeto.')
	return { ...rest, description: describe(rest.description, constraints) }
}

/** Convierte la definición a la que apunta `ref` y devuelve la referencia. */
function convertReference(ref: unknown, path: string, conversion: Conversion): string {
	const [, container, encoded] = /^#\/(\$defs|definitions)\/([^/]+)$/.exec(String(ref)) ?? []
	if (ref === '#') throw unsupported(path, 'se contiene a sí mismo, y la API no admite esquemas recursivos.')
	const definitions = container === undefined ? undefined : conversion.root[container]
	const name = decodeURIComponent(encoded ?? '')
		.replaceAll('~1', '/')
		.replaceAll('~0', '~')
	const definition = isObject(definitions) && Object.hasOwn(definitions, name) ? definitions[name] : undefined
	if (definition === undefined) throw unsupported(path, `usa la referencia ${JSON.stringify(ref)}, que no está en $defs.`)
	if (conversion.active.has(name)) throw unsupported(path, 'se contiene a sí mismo, y la API no admite esquemas recursivos.')
	if (!conversion.converted.has(name)) {
		conversion.active.add(name)
		conversion.converted.set(name, convert(definition, path, conversion))
		conversion.active.delete(name)
	}
	return `#/$defs/${encoded}`
}

/** Si el esquema ya acepta `null` por sí mismo. */
function acceptsNull(schema: JsonSchema): boolean {
	if (schema.const === null || schema.type === 'null') return true
	const { anyOf, enum: values, type } = schema
	if (Array.isArray(type) && type.includes('null')) return values === undefined || (Array.isArray(values) && values.includes(null))
	return (Array.isArray(values) && type === undefined && values.includes(null)) || (Array.isArray(anyOf) && anyOf.some((option) => isObject(option) && acceptsNull(option)))
}

/** Convierte las propiedades de un objeto y las hace todas obligatorias. */
function convertProperties(node: JsonSchema, path: string, conversion: Conversion): JsonSchema {
	const source = isObject(node.properties) ? node.properties : {}
	const names = Object.keys(source)
	if (names.length === 0 && node.additionalProperties !== undefined && node.additionalProperties !== false) {
		throw unsupported(path, 'es un objeto de claves libres, y el modelo solo podría devolver {}. Usa un array de objetos { key, value }.')
	}
	const required = new Set(Array.isArray(node.required) ? node.required : [])
	const properties: Record<string, JsonSchema> = {}
	for (const name of names) {
		const propertyPath = path ? `${path}.${name}` : name
		const property = convert(source[name], propertyPath, conversion)
		// With a default, the model writes the value itself: the original schema accepts it as is.
		const optional = !required.has(name) && property.default === undefined
		if (optional && conversion.optional === 'error') throw unsupported(propertyPath, 'es opcional. Hazla obligatoria o usa { optional: "nullable" }.')
		// `defineProperty` keeps a property called `__proto__` as data.
		Object.defineProperty(properties, name, { configurable: true, enumerable: true, value: optional && !acceptsNull(property) ? { anyOf: [property, { type: 'null' }] } : property, writable: true })
	}
	return { additionalProperties: false, properties, required: names }
}

/** Convierte un esquema, y los que contiene, a la parte de JSON Schema que admite el modo estricto. */
function convert(source: unknown, path: string, conversion: Conversion): JsonSchema {
	if (!isObject(source)) throw unsupported(path, 'acepta cualquier valor. Dale un tipo.')
	const node = flattenAllOf(source, path)
	for (const keyword of REJECTED_KEYWORDS) if (node[keyword] !== undefined) throw unsupported(path, `usa ${keyword}, que la API no admite.`)

	const { described, kept } = splitConstraints(node)
	const description = describe(node.description, described)
	const annotations = {
		...(node.title === undefined ? {} : { title: node.title }),
		...(description === undefined ? {} : { description }),
		...(node.default === undefined ? {} : { default: node.default }),
	}

	// `oneOf` is not supported; the original schema still rejects a value that matches two options.
	const options = node.anyOf ?? node.oneOf
	if (options !== undefined) {
		if (!Array.isArray(options) || (node.anyOf !== undefined && node.oneOf !== undefined) || SHAPE_KEYWORDS.some((keyword) => node[keyword] !== undefined)) {
			throw unsupported(path, 'mezcla una unión con otras palabras clave. Deja solo la unión.')
		}
		return { ...annotations, anyOf: options.map((option) => convert(option, path, conversion)) }
	}
	if (node.$ref !== undefined) return { ...annotations, $ref: convertReference(node.$ref, path, conversion) }

	const values = node.enum ?? (node.const === undefined ? [] : [node.const])
	if (!Array.isArray(values) || values.some((value) => typeof value === 'object' && value !== null)) throw unsupported(path, 'tiene un enum o un const con objetos o arrays. Usa solo textos, números, booleanos o null.')

	const isObjectType = node.type === undefined ? node.properties !== undefined : [node.type].flat().includes('object')
	const isArrayType = [node.type].flat().includes('array')
	if (node.type === undefined && !isObjectType && values.length === 0) throw unsupported(path, 'acepta cualquier valor. Dale un tipo.')
	return {
		...(node.type === undefined && !isObjectType ? {} : { type: node.type ?? 'object' }),
		...annotations,
		...kept,
		...(node.enum === undefined ? {} : { enum: node.enum }),
		...(node.const === undefined ? {} : { const: node.const }),
		...(isArrayType ? { items: convert(node.items, `${path}[]`, conversion) } : {}),
		...(isObjectType ? convertProperties(node, path, conversion) : {}),
	}
}

/** Pide a la librería el JSON Schema de lo que el esquema acepta: lo que el modelo tiene que escribir. */
function readJsonSchema(schema: JsonSchemaSource): unknown {
	const standard = schema['~standard'].jsonSchema
	if (standard) return standard.input({ target: JSON_SCHEMA_TARGET })
	if (schema.toJSONSchema) return schema.toJSONSchema({ io: 'input', target: JSON_SCHEMA_TARGET })
	throw new TypeError('El esquema no sabe describirse como JSON Schema: usa uno con Standard JSON Schema ("~standard".jsonSchema) o con toJSONSchema(), como los de Zod 4.')
}

/**
 * Convierte un esquema en el JSON Schema estricto que piden la salida estructurada de Claude
 * (`output_config.format`) y las herramientas con `strict: true`:
 *
 * - Todas las propiedades van en `required` y cada objeto lleva `additionalProperties: false`.
 * - Una propiedad opcional pasa a aceptar `null`, o lanza con `optional: 'error'`. Una con valor por
 *   defecto solo se hace obligatoria: el modelo escribe el valor.
 * - Las restricciones que la API rechaza (`minimum`, `maxLength`, patrones complejos…) se mueven a la
 *   descripción, para que el modelo las siga.
 * - Lo que no tiene equivalente (objetos de claves libres, tuplas, esquemas recursivos, `z.any()`…)
 *   lanza `TypeError` con la ruta de la propiedad.
 *
 * Valida siempre la respuesta con el esquema original: el modelo puede saltarse una restricción movida
 * a la descripción. Como una propiedad opcional puede llegar como `null`, declárala con `.nullish()`
 * en vez de `.optional()`. La API admite 16 propiedades con unión por petición, y cada opcional
 * convertida cuenta como una.
 *
 * @param schema Esquema Standard Schema con soporte de JSON Schema.
 * @throws {TypeError} Si el esquema no tiene JSON Schema o usa algo que el modo estricto no admite.
 *
 * @example
 * ```ts
 * import { strictJsonSchema } from '@meekojs/ai/server'
 * import { z } from 'zod'
 *
 * const receipt = z.object({ total: z.number().min(0), store: z.string().nullish() })
 *
 * const format = { type: 'json_schema', schema: strictJsonSchema(receipt) }
 * // Después: receipt.parse(JSON.parse(text))
 * ```
 */
export function strictJsonSchema(schema: JsonSchemaSource, options: StrictJsonSchemaOptions = {}): JsonSchema {
	const root = readJsonSchema(schema)
	if (!isObject(root)) throw unsupported('', 'acepta cualquier valor. Dale un tipo.')
	const conversion: Conversion = { active: new Set(), converted: new Map(), optional: options.optional ?? 'nullable', root }
	const strict = convert(root, '', conversion)
	return conversion.converted.size === 0 ? strict : { ...strict, $defs: Object.fromEntries(conversion.converted) }
}
