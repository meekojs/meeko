// The tools of the public MCP server (server/api/mcp.post.ts): an agent in any project searches and
// reads the published documentation. Read only, and with the moderation of the site: a hidden page
// does not exist here either.
import { version as currentVersion } from '@meekojs/meeko/package.json' with { type: 'json' }
import { ApiError, defineMcpTool } from '@meekojs/meeko/server'
import { createMarkdownReader, markdownHeadings, markdownPart, markdownSection, readAgentGuides, searchSections } from 'meeko-docs-content/agent-docs'
import { docsLocales, localizedPath, splitLocalePath } from 'meeko-docs-content/locale'
import { isHiddenPath } from 'meeko-docs-content/moderation'
import * as v from 'valibot'

import uiCatalog from '../../../../plugins/meeko/skills/meeko/references/ui-components.md?raw'
import { searchPages, siteModeration } from './db'

/** The guide that is not a document: the catalog of `@meekojs/ui`, generated from the code of this build. */
const uiCatalogName = 'ui-components'
const maxSearchResults = 8
/** Sections of one guide in a search, so that a long one does not fill it. */
const maxSectionsPerGuide = 2
/** Sections that the answer lists when a document does not fit in one part. */
const maxListedSections = 120

const query = { maxLength: 120, minLength: 1 } as const
const name = { maxLength: 300, minLength: 1 } as const
const maxOffset = 10_000_000

const versionField = v.optional(v.pipe(v.string(), v.regex(/^[\^~]?\d{1,4}\.\d{1,4}(?:\.[\w.+-]{1,40})?$/, 'Use the installed version, such as 2.0.0')))
const readFields = { section: v.optional(v.pipe(v.string(), v.minLength(name.minLength), v.maxLength(name.maxLength))), offset: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(maxOffset)), 0), version: versionField }

const searchInput = v.strictObject({
	query: v.pipe(v.string(), v.trim(), v.minLength(query.minLength), v.maxLength(query.maxLength)),
	locale: v.optional(v.picklist(docsLocales), 'en'),
	version: versionField,
})
const readDocInput = v.strictObject({ path: v.pipe(v.string(), v.minLength(name.minLength), v.maxLength(name.maxLength)), ...readFields })
const readGuideInput = v.strictObject({ name: v.pipe(v.string(), v.minLength(name.minLength), v.maxLength(name.maxLength)), ...readFields })

const versionProperty = { type: 'string', description: 'Version of @meekojs/meeko installed in the project, from its package.json.' }
const readProperties = {
	section: { type: 'string', ...name, description: 'Heading of the section to read, with its subsections, or the name of a component in ui-components. Prefer it to reading a long document whole.' },
	offset: { type: 'integer', minimum: 0, maximum: maxOffset, default: 0, description: 'Where to continue, as the previous answer says.' },
	version: versionProperty,
}

/** The JSON Schema of each input, which Valibot alone does not produce. */
const jsonSchemas = new Map<unknown, object>([
	[searchInput, { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string', ...query, description: 'A symbol, a component, a diagnostic code or a few words. Every word must match.' }, locale: { enum: [...docsLocales], default: 'en', description: 'Language of the pages.' }, version: versionProperty } }],
	[readDocInput, { type: 'object', additionalProperties: false, required: ['path'], properties: { path: { type: 'string', ...name, description: 'Path or URL of the page, as search_docs returns it: /en/docs/reference/useform.' }, ...readProperties } }],
	[readGuideInput, { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string', ...name, description: 'Name of the guide: SKILL, forms, ui-components…' }, ...readProperties } }],
])

/** `toJsonSchema` of the MCP server: the schema written next to each input. */
export function mcpJsonSchema(schema: unknown): object {
	const json = jsonSchemas.get(schema)
	if (!json) throw new TypeError('An input of the MCP server has no JSON Schema')
	return json
}

/** Which version the documentation describes, and a warning when the project has another one. */
function versionNote(version: string | undefined): string {
	const note = `Documentation of @meekojs/meeko ${currentVersion}.`
	const minor = (value: string): string =>
		value
			.replace(/^[\^~]/, '')
			.split('.', 2)
			.join('.')
	if (version === undefined || minor(version) === minor(currentVersion)) return note
	return `${note} The project uses ${version}: what is labelled "since" a later version is not available there, and older API may have been removed here. Check the installed .d.ts files.`
}

interface ReadOptions {
	readonly section?: string | undefined
	readonly offset: number
	readonly version?: string | undefined
}

/** The part of a document that was asked for, after a line on its version and how to go on. */
function readDocument(markdown: string, { section, offset, version }: ReadOptions): string {
	const text = section === undefined ? markdown : markdownSection(markdown, section)
	const sections = (): string[] => markdownHeadings(text ?? markdown).map((heading) => `${'#'.repeat(heading.level)} ${heading.text}`)
	if (text === null) throw new ApiError('SECTION_NOT_FOUND', 404, { details: { sections: sections().slice(0, maxListedSections) } })
	if (offset > 0 && offset >= text.length) throw new ApiError('OFFSET_OUT_OF_RANGE', 400, { details: { length: text.length } })
	const part = markdownPart(text, offset)
	const notes = [versionNote(version)]
	if (part.nextOffset !== null) {
		notes.push(`Characters ${offset}-${part.nextOffset} of ${part.length}: continue with offset ${part.nextOffset}, or read one section.`)
		if (offset === 0) notes.push(`Sections:\n${sections().slice(0, maxListedSections).join('\n')}`)
	}
	return `${notes.join('\n')}\n\n---\n\n${part.text}`
}

const readPages = createMarkdownReader()

/** The guides of the database and the generated catalog. */
async function guides(): Promise<ReadonlyMap<string, string>> {
	return new Map([...(await readAgentGuides()), [uiCatalogName, uiCatalog]])
}

const annotations = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const

export const mcpTools = {
	search_docs: defineMcpTool({
		title: 'Search the Meeko documentation',
		description: 'Finds pages of the Meeko documentation and sections of its guides for agents: API symbols, components, options, MEEK diagnostic codes. Then read a page with read_doc or a section with read_guide.',
		input: searchInput,
		annotations,
		handler: async ({ input }) => {
			const [pages, documents] = await Promise.all([searchPages(input.query, maxSearchResults, input.locale), guides()])
			const sections = [...documents]
				.flatMap(([guide, markdown]) => searchSections(markdown, input.query, maxSectionsPerGuide).map((match) => ({ guide, ...match })))
				.sort((left, right) => right.rank - left.rank)
				.slice(0, maxSearchResults)
				.map(({ guide, heading, excerpt }) => ({ guide, section: heading, excerpt }))
			return JSON.stringify({ note: versionNote(input.version), pages: pages.map(({ url, title, excerpt }) => ({ path: url, title, excerpt })), guides: sections }, null, 1)
		},
	}),
	read_doc: defineMcpTool({
		title: 'Read a page of the documentation',
		description: 'A guide or a page of the API reference as Markdown. Long pages come in parts: read one section when you know which.',
		input: readDocInput,
		annotations,
		handler: async ({ input }) => {
			const url = URL.parse(input.path, 'https://meekojs.com')
			const { locale, path } = splitLocalePath(url?.pathname ?? '/')
			const publicPath = localizedPath(path.replace(/\/$/, ''), locale)
			const [pages, moderation] = await Promise.all([readPages(locale), siteModeration(locale)])
			const markdown = isHiddenPath(moderation, publicPath) ? undefined : pages.get(publicPath)
			if (markdown === undefined) throw new ApiError('PAGE_NOT_FOUND', 404, { details: { hint: 'Find the path with search_docs' } })
			return readDocument(markdown, input)
		},
	}),
	read_guide: defineMcpTool({
		title: 'Read a guide for agents',
		description: 'The terse guides for agents that write Meeko code. SKILL has the core rules and says which guide covers each area (components, reactivity, framework-routing, framework-server, forms, auth, tooling…); design says how to lay out forms and screens: read it before you create one; ui-components is the catalog of every UI* component of @meekojs/ui.',
		input: readGuideInput,
		annotations,
		handler: async ({ input }) => {
			const documents = await guides()
			const markdown = documents.get(input.name.replace(/^references\//, '').replace(/\.md$/, ''))
			if (markdown === undefined) throw new ApiError('GUIDE_NOT_FOUND', 404, { details: { guides: [...documents.keys()] } })
			return readDocument(markdown, input)
		},
	}),
}
