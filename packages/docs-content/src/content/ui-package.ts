import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'

import { repositoryRoot, sourceCache } from './repository'

/*
 * What the documentation reads of the installed packages of components, `@meekojs/ui` and `@meekojs/editor`, which live in
 * their own repositories: the `api.json` that each one publishes, with its components, their group and summary, their
 * props, models, snippets and events with their JSDoc. This is the only module that knows where the packages are.
 */

/** The languages of the descriptions: the one a package writes its JSDoc in, and the one they are translated into. */
export type UILanguage = 'en' | 'es'

/** The packages whose components the documentation describes, with the language of their JSDoc. */
const componentPackages = [
	{ name: '@meekojs/ui', language: 'en' },
	{ name: '@meekojs/editor', language: 'es' },
] as const satisfies readonly { readonly name: string; readonly language: UILanguage }[]

type UIPackageName = (typeof componentPackages)[number]['name']

/** A prop as the package declares it. */
export interface UISourceProp {
	readonly name: string
	readonly type: string
	/** Empty when the package says nothing of it. */
	readonly description: string
	readonly default?: string
	readonly since?: string
}

/** A row as read from the package: a prop, a model, or the attributes of the element, which are not among the props. */
export type UISourceRow = (UISourceProp & { readonly kind: 'prop'; readonly required: boolean }) | { readonly kind: 'model'; readonly name: string; readonly type: string; readonly default?: string; readonly since?: string } | { readonly kind: 'attributes' }

/** A snippet or an event of a component, with the names of its parameters: `item(item, current)`, `close`. */
export interface UIComponentMember {
	readonly name: string
	readonly params: readonly string[]
	readonly description?: string
	readonly since?: string
}

/** The snippets and the events of a component, as its `defineSnippets` and `defineEmits` declare them. */
export interface UIComponentMembers {
	readonly snippets: readonly UIComponentMember[]
	readonly events: readonly UIComponentMember[]
}

/** What the package declares about a component. */
export interface UIPackageComponent {
	/** The language of its descriptions. */
	readonly language: UILanguage
	/** Its props in the order of its type, then its models and the attributes of its element. */
	readonly rows: readonly UISourceRow[]
	readonly members: UIComponentMembers
	/** The props that every alternative of its type requires. */
	readonly required: readonly string[]
}

/** A component of `api.json`, with the fields that the documentation reads: the others are ignored. */
interface ApiComponent extends UIComponentMembers {
	/** `content`, `form`… */
	readonly group: string
	/** One line, in English, for an agent: what it is for. */
	readonly summary: string
	/** The version that added it: `1.15.0`. */
	readonly since: string
	/** Whether it takes the other attributes of its HTML element. */
	readonly attributes?: boolean
	readonly props: readonly (Omit<UISourceProp, 'description'> & { readonly description?: string; readonly required?: boolean })[]
	readonly models: readonly { readonly name: string; readonly type: string; readonly default?: string; readonly since?: string }[]
}

/** The folder of an installed package of components, without symbolic links. */
export function uiPackageFolder(name: UIPackageName = '@meekojs/ui'): string {
	const manifest = createRequire(`${repositoryRoot()}/packages/docs-content/package.json`).resolve(`${name}/package.json`)
	return dirname(realpathSync(manifest)).replaceAll('\\', '/')
}

type InstalledComponent = ApiComponent & { readonly language: UILanguage }

const readPackageApi = ({ name, language }: (typeof componentPackages)[number]): [string, InstalledComponent][] => {
	const { components } = JSON.parse(readFileSync(`${uiPackageFolder(name)}/api.json`, 'utf8')) as { components: Record<string, ApiComponent> }
	return Object.entries(components).map(([component, api]) => [component, { ...api, language }])
}

/** Every public component of the packages, by name. Read once per source context. */
export const readUIApi = (): Readonly<Record<string, InstalledComponent>> => sourceCache('ui-package:api', () => Object.fromEntries(componentPackages.flatMap(readPackageApi)))

/** The names of the components, in alphabetical order: each one gets its table. */
export const uiComponentNames = (): string[] => Object.keys(readUIApi()).sort((a, b) => a.localeCompare(b))

/**
 * The unions of literals that `@meekojs/ui` gives a name, by name: `UIVariant` is `'default' | 'ghost' | …`. A prop of
 * `api.json` says the name; who reads it wants the values.
 */
export const readUILiteralTypes = (): Readonly<Record<string, string>> => sourceCache('ui-package:literal-types', () => Object.fromEntries([...readFileSync(`${uiPackageFolder()}/dist/app/types/ui.d.ts`, 'utf8').matchAll(/^export type (UI\w+) = ((?:'[\w-]+'|\d+)(?: \| (?:'[\w-]+'|\d+))*);/gm)].map(([, name, values]) => [name!, values!])))

/** What the package declares about `components`, in the language of its JSDoc, by name. */
export function readUIComponents(components: readonly string[]): Record<string, UIPackageComponent> {
	const api = readUIApi()
	return Object.fromEntries(
		components.map((name) => {
			const component = api[name]
			if (!component) throw new Error(`${name}: no package has such a component`)
			return [name, packageComponent(component)]
		}),
	)
}

function packageComponent({ language, props, models, snippets, events, attributes }: InstalledComponent): UIPackageComponent {
	const rows: UISourceRow[] = [
		...props.map(({ name, type, description = '', default: value, since, required = false }): UISourceRow => ({ kind: 'prop', required, name, type, description, ...(value === undefined ? {} : { default: value }), ...(since ? { since } : {}) })),
		...models.map(({ name, type, default: value, since }): UISourceRow => ({ kind: 'model', name, type, ...(value === undefined ? {} : { default: value }), ...(since ? { since } : {}) })),
		...(attributes ? [{ kind: 'attributes' } as const] : []),
	]
	return {
		language,
		rows,
		members: { snippets, events },
		required: props.filter(({ required }) => required).map(({ name }) => name),
	}
}
