import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'

import { repositoryRoot, sourceCache } from './repository'

/*
 * What the documentation reads of the installed `@meekojs/ui`, which lives in its own repository: the `api.json` that the
 * package publishes, with every component, its props with their JSDoc and its classes. This is the only module that
 * knows where the package is.
 */

/** A prop as the package declares it, in Spanish. */
export interface UISourceProp {
	readonly name: string
	readonly type: string
	readonly description: string
	readonly default?: string
	readonly since?: string
}

/** A row as read from the package: a prop, a model, the parts of `ui`, or the attributes the root receives. */
export type UISourceRow = (UISourceProp & { readonly kind: 'prop'; readonly required: boolean }) | { readonly kind: 'model'; readonly name: string; readonly type: string; readonly default?: string } | { readonly kind: 'ui'; readonly parts: readonly string[] } | { readonly kind: 'attributes' }

/** A snippet or an event of a component, with the names of its parameters: `item(item, current)`, `close`. */
export interface UIComponentMember {
	readonly name: string
	readonly params: readonly string[]
}

/** The snippets and the events of a component, as its `defineSnippets` and `defineEmits` declare them. */
export interface UIComponentMembers {
	readonly snippets: readonly UIComponentMember[]
	readonly events: readonly UIComponentMember[]
}

/** What a stylesheet can use of a component: the class of each part of `ui` and the variables that adjust it. */
export interface UIComponentStyles {
	readonly parts: readonly { readonly name: string; readonly class: string }[]
	readonly variables: readonly { readonly name: string; readonly default?: string }[]
}

/** What the package declares about a component. */
export interface UIPackageComponent {
	/** Its props in the order of its type, then its models, the parts of `ui` and the attributes of the root. */
	readonly rows: readonly UISourceRow[]
	readonly members: UIComponentMembers
	/** The props that every alternative of its type requires. */
	readonly required: readonly string[]
	/** The short shape of the props that are arrays of objects: `{title, description?, …}[]`. */
	readonly shapes: Readonly<Record<string, string>>
	readonly styles: UIComponentStyles
}

/** A component of `api.json`, with the fields that the documentation reads. */
interface ApiComponent extends UIComponentMembers, UIComponentStyles {
	/** One line, in English, for an agent: what it is for. */
	readonly summary: string
	/** The version that added it: `1.15.0`. */
	readonly since: string
	/** Whether the root receives the other attributes. */
	readonly attributes: boolean
	readonly props: readonly (UISourceProp & { readonly required?: boolean; readonly shape?: string })[]
	readonly models: readonly { readonly name: string; readonly type: string; readonly default?: string }[]
}

/** The folder of the installed package, without symbolic links. */
export function uiPackageFolder(): string {
	const manifest = createRequire(`${repositoryRoot()}/packages/docs-content/package.json`).resolve('@meekojs/ui/package.json')
	return dirname(realpathSync(manifest)).replaceAll('\\', '/')
}

/** Every public component of `@meekojs/ui` and of `@meekojs/ui/editor`, by name. Read once per source context. */
export const readUIApi = (): Readonly<Record<string, ApiComponent>> => sourceCache('ui-package:api', () => (JSON.parse(readFileSync(`${uiPackageFolder()}/api.json`, 'utf8')) as { components: Record<string, ApiComponent> }).components)

/** The names of the components, in alphabetical order: each one gets its table. */
export const uiComponentNames = (): string[] => Object.keys(readUIApi()).sort((a, b) => a.localeCompare(b))

/** What the package declares about `components`, in Spanish, by name. */
export function readUIComponents(components: readonly string[]): Record<string, UIPackageComponent> {
	const api = readUIApi()
	return Object.fromEntries(
		components.map((name) => {
			const component = api[name]
			if (!component) throw new Error(`${name}: @meekojs/ui has no such component`)
			return [name, packageComponent(component)]
		}),
	)
}

function packageComponent({ props, models, parts, variables, snippets, events, attributes }: ApiComponent): UIPackageComponent {
	const rows: UISourceRow[] = [
		...props.map(({ name, type, description, default: value, since, required = false }): UISourceRow => ({ kind: 'prop', required, name, type, description, ...(value === undefined ? {} : { default: value }), ...(since ? { since } : {}) })),
		...models.map(({ name, type, default: value }): UISourceRow => ({ kind: 'model', name, type, ...(value === undefined ? {} : { default: value }) })),
		...(parts.length ? [{ kind: 'ui', parts: parts.map(({ name }) => name) } as const] : []),
		...(attributes ? [{ kind: 'attributes' } as const] : []),
	]
	return {
		rows,
		members: { snippets, events },
		required: props.filter(({ required }) => required).map(({ name }) => name),
		shapes: Object.fromEntries(props.flatMap(({ name, shape }) => (shape ? [[name, shape]] : []))),
		styles: { parts, variables },
	}
}
