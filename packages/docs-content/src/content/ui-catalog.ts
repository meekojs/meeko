import type { UIComponentMembers } from './ui-package'
import type { UIPropRow } from './ui-props'

import { readUIApi, readUILiteralTypes, uiComponentNames } from './ui-package'
import { readUIPropTranslations, uiMemberSignature, uiPropTables } from './ui-props'

/*
 * The catalog of the components of `@meekojs/ui` that the public MCP server gives to agents as the guide
 * `ui-components` (apps/meeko/server/content/mcp.ts). Everything about a component comes from the installed package: its
 * group, its one-line purpose and the version that added it from its `api.json`, and its props, models, snippets and
 * events as ui-props.ts reads them. Only the introduction and the titles of the groups are written here.
 */

/** Where scripts/ui-catalog.ts writes the catalog, from the repository root. */
export const uiCatalogPath = 'packages/docs-content/src/content/ui-components.md'

/** The command that writes the catalog; the generated file names it on its first line. */
export const uiCatalogCommand = 'bun run skill:catalog'

/** The groups of the catalog, with the ids that `api.json` gives, in the order they are written. */
export const uiCatalogGroups = [
	{ id: 'content', title: 'Content and layout' },
	{ id: 'form', title: 'Forms' },
	{ id: 'navigation', title: 'Navigation' },
	{ id: 'overlay', title: 'Menus and overlays' },
	{ id: 'chat', title: 'Chat' },
] as const

/** The ids that a package writes in another way: `@meekojs/editor` says `forms`. */
const groupAliases: Readonly<Record<string, string>> = { forms: 'form' }

/** What the package says of a component besides its API. */
export interface UICatalogMetadata {
	/** The id of one of {@link uiCatalogGroups}; any other is a problem. */
	readonly group: string
	/** One line, in English, for an agent: what it is for. */
	readonly summary: string
	/** The minor version that added the component, `5.1`; absent for the ones every project has. */
	readonly since?: string
}

/** What the package says about a component, already as the catalog writes it: `title*` for a required prop. */
export interface UIComponentApi {
	readonly props: readonly string[]
	readonly models: readonly string[]
	readonly snippets: readonly string[]
	readonly events: readonly string[]
}

/** The most values of a union of literals that the catalog spells out: a longer one is a list to look up, not to read here. */
const maxCatalogValues = 6

/** A literal of a union: `'sm'` or `2`. */
const literalValue = /^(?:'([\w-]+)'|(\d+))$/

/** The values of a type that is a union of at most {@link maxCatalogValues} literals (`'sm' | 'md'`), joined by `|`; `undefined` for any other. */
export function literalValues(type: string): string | undefined {
	const values = type.split(' | ').map((value) => literalValue.exec(value))
	return values.length > 1 && values.length <= maxCatalogValues && values.every(Boolean) ? values.map((value) => value![1] ?? value![2]).join('|') : undefined
}

/** A list of a type of the package, which says what its items are: `readonly UIStep[]`. */
const packageList = /^(?:readonly )?(UI\w+(?:<[\w, ]+>)?\[\])$/

/** The component rows that are props of its own: neither its models and attributes nor the `class` that most take. */
const isModel = (row: UIPropRow): boolean => row.name === 'model' || row.name.startsWith('model:')
const isOwnProp = (row: UIPropRow): boolean => !isModel(row) && row.type !== 'HTML' && row.name !== 'class'

/**
 * The compact API of a component from its table of props (any language: the names and the types are the same), the
 * props that every alternative of its type requires and its snippets and events. A prop says what it takes when that is
 * short: `size: sm|md|lg` for a union of at most {@link maxCatalogValues} literals, also one that `types` names, and
 * `items: UIStep[]` for a list of a type of the package.
 */
export function uiComponentApi(rows: readonly UIPropRow[], required: readonly string[], members: UIComponentMembers | undefined, types: Readonly<Record<string, string>> = {}): UIComponentApi {
	return {
		props: rows.filter(isOwnProp).map((row) => {
			const hint = literalValues(types[row.type] ?? row.type) ?? packageList.exec(row.type)?.[1]
			return `${row.name}${required.includes(row.name) ? '*' : ''}${hint ? `: ${hint}` : ''}`
		}),
		models: rows.filter(isModel).map((row) => row.name),
		snippets: (members?.snippets ?? []).map(uiMemberSignature),
		events: (members?.events ?? []).map(uiMemberSignature),
	}
}

/** The components that the catalog cannot write, one sentence each: of an unknown group, or without a summary. */
export function uiCatalogProblems(metadata: Readonly<Record<string, UICatalogMetadata>>): string[] {
	const groups = new Set<string>(uiCatalogGroups.map((group) => group.id))
	return [
		...Object.entries(metadata)
			.filter(([, entry]) => !groups.has(entry.group))
			.map(([name, entry]) => `${name}: unknown group "${entry.group}" (add it to uiCatalogGroups; it has ${[...groups].join(', ')})`),
		...Object.entries(metadata)
			.filter(([, entry]) => !entry.summary.trim())
			.map(([name]) => `${name}: the summary in the api.json of its package is empty`),
	]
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

/** What is true of the whole kit, before its components. */
const introduction = (count: number): readonly string[] => [
	`**Check this catalog before writing a custom component or adding an external UI dependency.** ${count} components of \`@meekojs/ui\` 5, auto-registered with the \`UI\` prefix (no imports); the ones of a package of its own, such as \`@meekojs/editor\`, say so. A version after a name is the one that added it: check the installed version before using it.`,
	'',
	'Notation: `prop*` is a required prop, `prop: a|b` takes one of those values, `prop: UIStep[]` a list of that type, `model` and `model:x` are two-way models, `S:` are snippets (with their parameters) and `E:` events. Most components also take `class`, which is not listed, and many the attributes of their HTML element. The types, `UI<Name>Props` among them, are in `@meekojs/ui/runtime`; how each component is used is in its `notes` in the `api.json` of the package.',
	'',
	'In 5.0, which changes the components and props of 4.x (`MIGRATION.md` of the package):',
	'',
	'- The look is `variant` (`default`, `page`, `ghost`, `inverted`), `border` (`all`, `none`, a side, `x` or `y`) and `status`, plus `danger` for what cannot be undone. There is no `color`, `radius` or `ui` prop. The primary action of a screen is its only `inverted` button.',
	'- A form control has its own `label`, `description` and `error`, and takes `bind:field="form.field(\'x\')"` of `useForm`.',
	'- Mount `<UIApp><MeekoOutlet /></UIApp>` once, in `app/app.meeko`: `useToast()`, `useModal()` and `useConfirm()` need it.',
	'- Style with your own `class` and the public CSS variables (`--color-*`, `--radius-*`, `--size-control`, `--text-*`, in `DESIGN.md` of the package). As a last resort, after those variables, the props and `class`, name in your sheet a public class: those of the `classes` of a component in `api.json` of the package and its `utilities` (`ui-visually-hidden`), which only change in a major version. Every other `ui-…` class and the `--_…` variables are internal.',
	'',
	'Usage notes and recipes are in [tooling.md](tooling.md#meekojsui).',
]

/**
 * The whole catalog as Markdown: an introduction, then the components of each group in alphabetical order. Throws
 * with every problem of the metadata at once.
 */
export function uiCatalogMarkdown(components: readonly string[], apis: Readonly<Record<string, UIComponentApi>>, metadata: Readonly<Record<string, UICatalogMetadata>>): string {
	const problems = uiCatalogProblems(metadata)
	if (problems.length) throw new Error(`The catalog of @meekojs/ui cannot be written:\n- ${problems.join('\n- ')}`)
	const sections = uiCatalogGroups.map((group) => {
		const lines = [...components]
			.filter((name) => metadata[name]!.group === group.id)
			.sort((a, b) => a.localeCompare(b))
			.map((name) => componentLine(name, apis[name], metadata[name]!))
		return lines.length ? [`## ${group.title}`, '', ...lines, ''] : []
	})
	return [`<!-- Generated by \`${uiCatalogCommand}\` from the installed @meekojs/ui and @meekojs/editor: do not edit it by hand. -->`, '', '# `@meekojs/ui` component catalog', '', ...introduction(components.length), '', ...sections.flat()].join('\n').replace(/\n+$/, '\n')
}

/** Every project on the major that the catalog describes has the components of its first version. */
const firstVersion = { major: 5, minor: 0 }
const isNoted = (major: number, minor: number): boolean => major > firstVersion.major || (major === firstVersion.major && minor > firstVersion.minor)

/** The group, the summary and the version that the packages publish of each of their components. */
export function readUICatalogMetadata(): Record<string, UICatalogMetadata> {
	return Object.fromEntries(
		Object.entries(readUIApi()).map(([name, { group = '', summary = '', since = '' }]) => {
			const [major = 0, minor = 0] = since.split('.').map(Number)
			return [name, { group: groupAliases[group] ?? group, summary, ...(isNoted(major, minor) ? { since: `${major}.${minor}` } : {}) }]
		}),
	)
}

/** The catalog of components for agents, as Markdown, that the installed packages give today. */
export function generateUICatalog(): string {
	const names = uiComponentNames()
	const types = readUILiteralTypes()
	const { tables, members, required } = uiPropTables(names, readUIPropTranslations())
	const apis = Object.fromEntries(names.map((name) => [name, uiComponentApi(tables.en[name] ?? [], required[name] ?? [], members.en[name], types)]))
	return uiCatalogMarkdown(names, apis, readUICatalogMetadata())
}
