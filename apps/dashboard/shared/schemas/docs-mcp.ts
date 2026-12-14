// The inputs of the documentation MCP server, with the JSON Schema that its clients read: Valibot
// alone does not produce it. The lists repeat the ones of meeko-docs-content/agent/remote, whose
// module loads the render; the tests compare them.
import * as v from 'valibot'

/** Documents of one request: what a run of the agent publishes at most without review. */
export const maxChanges = 8
const maxEdits = 40
const path = { minLength: 1, maxLength: 300 } as const
const query = { minLength: 2, maxLength: 200 } as const
const note = { minLength: 1, maxLength: 1000 } as const
const text = { maxLength: 300_000 } as const
const hashPattern = '^[0-9a-f]{64}$'

export const docsGuides = ['glossary', 'reference-pages', 'skill', 'translating'] as const
const locales = ['es', 'en'] as const
const kinds = ['guide', 'reference', 'skill'] as const

const bounded = ({ minLength = 0, maxLength }: { readonly minLength?: number; readonly maxLength: number }) => v.pipe(v.string(), v.minLength(minLength), v.maxLength(maxLength))
const line = v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)))
const id = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(Number.MAX_SAFE_INTEGER))

export const listDocumentsInput = v.strictObject({ locale: v.optional(v.picklist(locales)), kind: v.optional(v.picklist(kinds)) })
export const readDocumentInput = v.strictObject({ file: bounded(path), from_line: line, to_line: line })
export const searchDocumentsInput = v.strictObject({ query: bounded(query), locale: v.optional(v.picklist(locales)) })
export const describeSymbolInput = v.strictObject({ id: bounded(path) })
export const translationDiffInput = v.strictObject({ file: bounded(path) })
export const guideInput = v.strictObject({ name: v.picklist(docsGuides) })
export const draftInput = v.strictObject({ id })
export const changesInput = v.strictObject({
	changes: v.pipe(
		v.array(
			v.strictObject({
				file: bounded(path),
				note: bounded(note),
				edits: v.optional(v.pipe(v.array(v.strictObject({ old_text: bounded({ minLength: 1, ...text }), new_text: bounded(text) })), v.minLength(1), v.maxLength(maxEdits))),
				markdown: v.optional(bounded({ minLength: 1, ...text })),
				base_hash: v.optional(v.pipe(v.string(), v.regex(new RegExp(hashPattern)))),
			}),
		),
		v.minLength(1),
		v.maxLength(maxChanges),
	),
})

const object = (properties: Record<string, object>, required: readonly string[] = []) => ({ type: 'object', additionalProperties: false, required, properties })
const fileProperty = { type: 'string', ...path, description: 'The document, such as docs/api.md, docs/en/api.md or plugins/meeko/skills/meeko/references/forms.md.' }
const localeProperty = { enum: locales, description: 'Only this language: es are the originals, en the translations.' }
const lineProperty = { type: 'integer', minimum: 1 }
const idProperty = { type: 'integer', minimum: 1, description: 'The revision id, as list_drafts gives it.' }

const jsonSchemas = new Map<unknown, object>([
	[listDocumentsInput, object({ locale: localeProperty, kind: { enum: kinds } })],
	[readDocumentInput, object({ file: fileProperty, from_line: lineProperty, to_line: lineProperty }, ['file'])],
	[searchDocumentsInput, object({ query: { type: 'string', ...query, description: 'A literal text, such as useForm.' }, locale: localeProperty }, ['query'])],
	[describeSymbolInput, object({ id: { type: 'string', ...path, description: 'A fact id: @meekojs/meeko#signal, cli:dev, diagnostic:MEEK138, config:server, ui:UIButton…' } }, ['id'])],
	[translationDiffInput, object({ file: fileProperty }, ['file'])],
	[guideInput, object({ name: { enum: docsGuides } }, ['name'])],
	[draftInput, object({ id: idProperty }, ['id'])],
	[
		changesInput,
		object(
			{
				changes: {
					type: 'array',
					minItems: 1,
					maxItems: maxChanges,
					items: object(
						{
							file: fileProperty,
							note: { type: 'string', ...note, description: 'Why, in one line: it becomes the note of the revision.' },
							edits: {
								type: 'array',
								minItems: 1,
								maxItems: maxEdits,
								description: 'Exact replacements, applied in order. Prefer them for a document that exists.',
								items: object({ old_text: { type: 'string', minLength: 1, ...text, description: 'Text that appears once, without the line numbers of read_document.' }, new_text: { type: 'string', ...text } }, ['old_text', 'new_text']),
							},
							markdown: { type: 'string', minLength: 1, ...text, description: 'The whole text, frontmatter included, instead of edits: for a new document or a rewrite.' },
							base_hash: { type: 'string', pattern: hashPattern, description: 'The base_hash of read_document; required with markdown when the document exists.' },
						},
						['file', 'note'],
					),
				},
			},
			['changes'],
		),
	],
])

/** `toJsonSchema` of the MCP server: the schema written next to each input. */
export function docsMcpJsonSchema(schema: unknown): object {
	const json = jsonSchemas.get(schema)
	if (!json) throw new TypeError('An input of the documentation MCP server has no JSON Schema')
	return json
}
