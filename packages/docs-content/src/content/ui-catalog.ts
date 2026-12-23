import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { UIComponentMembers } from './ui-package'
import type { UIPropRow } from './ui-props'

import { repositoryRoot } from './repository'
import { documentedComponents, readUICatalogPieces, uiComponentNames } from './ui-package'
import { readUIPropTranslations, uiMemberSignature, uiPropTables } from './ui-props'

/*
 * The catalog of the components of `@meekojs/ui` that the public MCP server gives to agents as the guide
 * `ui-components` (apps/meeko/server/content/mcp.ts). Props, models, snippets and events are the ones
 * ui-props.ts reads from the installed package, and the one-line purpose and the version that added a component come
 * from its `catalog.json`; only the group is written by hand, in ui-catalog.json, and the generation fails when that
 * file and the components disagree.
 */

/** Where scripts/ui-catalog.ts writes the catalog, from the repository root. */
export const uiCatalogPath = 'packages/docs-content/src/content/ui-components.md'

/** The hand-written part of the catalog, the group of each component, from the repository root. */
export const uiCatalogGroupsPath = 'packages/docs-content/src/content/ui-catalog.json'

/** The command that writes the catalog; the generated file names it on its first line. */
export const uiCatalogCommand = 'bun run skill:catalog'

/** The groups of the catalog, in the order they are written. */
export const uiCatalogGroups = [
	{ id: 'structure', title: 'Structure and layout' },
	{ id: 'actions', title: 'Actions and text' },
	{ id: 'forms', title: 'Forms' },
	{ id: 'navigation', title: 'Navigation' },
	{ id: 'data', title: 'Data display' },
	{ id: 'feedback', title: 'Feedback and overlays' },
	{ id: 'conversation', title: 'Conversation and AI interfaces' },
] as const

/** The identifier of a group of the catalog. */
export type UICatalogGroupId = (typeof uiCatalogGroups)[number]['id']

/** What the types cannot say about a component. The package publishes all but the group. */
export interface UICatalogMetadata {
	readonly group: UICatalogGroupId
	/** One line, in English, for an agent: what it is for. */
	readonly summary: string
	/** The minor version that added the component, `1.15`; absent for the ones every project has. */
	readonly since?: string
}

/** What the package says about a component, already as the catalog writes it: `title*` for a required prop. */
export interface UIComponentApi {
	readonly props: readonly string[]
	readonly models: readonly string[]
	readonly snippets: readonly string[]
	readonly events: readonly string[]
}

/** Props that every component takes, so the catalog does not repeat them. */
const universalProps = new Set(['class', 'ui'])

/** The most values of a union of literals that the catalog spells out: a longer one is a list to look up, not to read here. */
const maxCatalogValues = 6

/** The words that are types, not values, in a union of words: `string | undefined` says no value. */
const typeWords = new Set(['any', 'bigint', 'boolean', 'never', 'null', 'number', 'object', 'string', 'symbol', 'undefined', 'unknown', 'void'])

/** Props whose values every reader knows and that many components repeat: the `target` of a link. */
const knownValueProps = new Set(['target'])

/**
 * The values of a prop whose type is a union of at most {@link maxCatalogValues} literals as the table writes it
 * (`soft | outline | solid`), joined by `|`; `undefined` for any other type.
 */
export function literalValues(prop: string, type: string): string | undefined {
	if (knownValueProps.has(prop)) return undefined
	const values = type.split(' | ')
	const isLiteral = (value: string): boolean => /^[a-z0-9_][\w-]*$/.test(value) && !typeWords.has(value)
	return values.length > 1 && values.length <= maxCatalogValues && values.every(isLiteral) ? values.join('|') : undefined
}

/** The component rows that are not props of the component. */
const isModel = (row: UIPropRow): boolean => row.name === 'model' || row.name.startsWith('model:')
const isAttributes = (row: UIPropRow): boolean => row.name === 'attributes' && row.type === 'HTML'

/** The component rows that are props of its own: neither its models and attributes nor what every component takes. */
const isOwnProp = (row: UIPropRow): boolean => !isModel(row) && !isAttributes(row) && !universalProps.has(row.name)

/**
 * The compact API of a component from its table of props (any language: the names and the types are the same), the
 * props that every alternative of its type requires, its snippets and events and the shape of its props that are
 * arrays of objects. A prop says what it takes when that is short: `size: sm|md|lg` for a union of at most
 * {@link maxCatalogValues} literals, `items: {title, description?, …}[]` for an array of objects.
 */
export function uiComponentApi(rows: readonly UIPropRow[], required: readonly string[], members: UIComponentMembers | undefined, shapes: Readonly<Record<string, string>> = {}): UIComponentApi {
	const props = rows.filter(isOwnProp)
	return {
		props: props.map((row) => {
			const hint = shapes[row.name] ?? literalValues(row.name, row.type)
			return `${row.name}${required.includes(row.name) ? '*' : ''}${hint ? `: ${hint}` : ''}`
		}),
		models: rows.filter(isModel).map((row) => row.name),
		snippets: (members?.snippets ?? []).map(uiMemberSignature),
		events: (members?.events ?? []).map(uiMemberSignature),
	}
}

/** The disagreements between the components of `@meekojs/ui` and the metadata of the catalog, one sentence each. */
export function uiCatalogProblems(components: readonly string[], metadata: Readonly<Record<string, UICatalogMetadata>>): string[] {
	const groups = new Set<string>(uiCatalogGroups.map((group) => group.id))
	const known = new Set(components)
	return [
		...components.filter((name) => !metadata[name]).map((name) => `${name} is exported by @meekojs/ui but has no entry in ${uiCatalogGroupsPath} (add its group)`),
		...Object.keys(metadata)
			.filter((name) => !known.has(name))
			.map((name) => `${uiCatalogGroupsPath} describes ${name}, which @meekojs/ui no longer exports (remove the entry)`),
		...Object.entries(metadata)
			.filter(([name, entry]) => known.has(name) && !groups.has(entry.group))
			.map(([name, entry]) => `${name}: unknown group "${entry.group}" (use ${[...groups].join(', ')})`),
		...Object.entries(metadata)
			.filter(([name, entry]) => known.has(name) && !entry.summary.trim())
			.map(([name]) => `${name}: the summary in the catalog.json of @meekojs/ui is empty`),
	]
}

/** Throws with every problem of the metadata at once. */
function assertUICatalogMetadata(components: readonly string[], metadata: Readonly<Record<string, UICatalogMetadata>>): void {
	const problems = uiCatalogProblems(components, metadata)
	if (problems.length) throw new Error(`The catalog of @meekojs/ui is out of step with its metadata:\n- ${problems.join('\n- ')}`)
}

/** A list as the catalog writes it: `` `a`, `b` ``. */
const codes = (names: readonly string[]): string => names.map((name) => `\`${name}\``).join(', ')

/** The sentence of one component. */
function componentLine(name: string, api: UIComponentApi | undefined, entry: UICatalogMetadata): string {
	const summary = /[.!?]$/.test(entry.summary) ? entry.summary : `${entry.summary}.`
	const parts = [
		`\`${name}\`${entry.since ? ` (${entry.since})` : ''}: ${summary}`,
		api?.props.length ? `Props: ${codes(api.props)}.` : '',
		api?.models.length ? `Models: ${codes(api.models)}.` : '',
		api?.snippets.length ? `S: ${codes(api.snippets)}.` : '',
		api?.events.length ? `E: ${codes(api.events)}.` : '',
	]
	return `- ${parts.filter(Boolean).join(' ')}`
}

/**
 * The whole catalog as Markdown: an introduction, then the components of each group in alphabetical order. Throws
 * with every problem of the metadata at once.
 */
export function uiCatalogMarkdown(components: readonly string[], apis: Readonly<Record<string, UIComponentApi>>, metadata: Readonly<Record<string, UICatalogMetadata>>): string {
	assertUICatalogMetadata(components, metadata)
	const sections = uiCatalogGroups.map((group) => {
		const lines = [...components]
			.filter((name) => metadata[name]!.group === group.id)
			.sort((a, b) => a.localeCompare(b))
			.map((name) => componentLine(name, apis[name], metadata[name]!))
		return lines.length ? [`## ${group.title}`, '', ...lines, ''] : []
	})
	return [
		`<!-- Generated by \`${uiCatalogCommand}\` from the installed @meekojs/ui and ${uiCatalogGroupsPath}: do not edit it by hand. -->`,
		'',
		'# `@meekojs/ui` component catalog',
		'',
		`**Check this catalog before writing a custom component or adding an external UI dependency.** ${components.length} components, auto-registered with the \`UI\` prefix (no imports); the ones of a separate module, such as \`@meekojs/ui/editor\`, say so. "(1.x)" is the version that added a component: check the installed version before using a newer one.`,
		'',
		'Notation: `prop*` is a required prop, `prop: a|b` takes one of those values, `prop: {a, b?, …}[]` an array of objects with those keys (`?` optional, `…` more), `model` and `model:x` are two-way models, `S:` are snippets (with their parameters) and `E:` events. Every component also takes `class` and `ui` (classes per slot), which are not listed; form controls take `bind:field="form.field(\'x\')"` (1.15). Prop types `UI<Name>Props` are in `@meekojs/ui/runtime`, recipes `<name>Theme` in `@meekojs/ui/theme`, defaults in `ui.defaults.<name>`. Usage notes and recipes are in [tooling.md](tooling.md#meekojsui).',
		'',
		...sections.flat(),
	]
		.join('\n')
		.replace(/\n+$/, '\n')
}

/** The version of UI from which the catalog says which one added a component: every project has the older ones. */
const firstNotedVersion = { major: 1, minor: 15 }
const isNoted = (major: number, minor: number): boolean => major > firstNotedVersion.major || (major === firstNotedVersion.major && minor >= firstNotedVersion.minor)

/** The metadata of the catalog: the group of ui-catalog.json with the summary and the version that the package publishes. */
export function readUICatalogMetadata(): Record<string, UICatalogMetadata> {
	const groups = JSON.parse(readFileSync(join(repositoryRoot(), uiCatalogGroupsPath), 'utf8')) as Record<string, UICatalogGroupId>
	const pieces = readUICatalogPieces()
	return Object.fromEntries(
		Object.entries(groups).map(([name, group]) => {
			const { summary = '', since = '' } = pieces[name] ?? {}
			const [major = 0, minor = 0] = since.split('.').map(Number)
			return [name, { group, summary, ...(isNoted(major, minor) ? { since: `${major}.${minor}` } : {}) }]
		}),
	)
}

/** The catalog of components for agents, as Markdown, that the installed `@meekojs/ui` and the groups give today. */
export function generateUICatalog(): string {
	const names = uiComponentNames()
	const metadata = readUICatalogMetadata()
	// Before the slow part: a component without a group is known from the names alone.
	assertUICatalogMetadata(names, metadata)
	const documented = documentedComponents()
	const { tables, members, required, shapes } = uiPropTables(documented, readUIPropTranslations())
	const apis = Object.fromEntries(documented.map((name) => [name, uiComponentApi(tables.en[name] ?? [], required[name] ?? [], members[name], shapes[name])]))
	return uiCatalogMarkdown(names, apis, metadata)
}
