import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { repositoryRoot } from './repository'

/*
 * The version of `@meekojs/ui` that added each component, prop, event, model, snippet, field of a prop and named export: packages/ui/since.json, which the
 * package publishes and `meeko check` compares with the version that an app declares (MEEK153). Nothing in it is
 * written by hand: the symbols are those of the sources today, and their version is the first `v*` tag of the
 * repository whose sources of UI name them.
 */

/** Where scripts/ui-catalog.ts writes the index, from the repository root. */
export const uiSincePath = 'packages/ui/since.json'

/** The version of a symbol that no release has. */
export const unreleasedVersion = 'unreleased'

const uiFolder = 'packages/ui'

/** Names by the version that added them, the oldest first. */
export type NamesByVersion = Readonly<Record<string, readonly string[]>>

/** The contents of packages/ui/since.json. */
export interface UISinceIndex {
	/** The version of the package that the index was written for: another one needs the index again. */
	readonly version: string
	/** Named exports of the entries of the package: functions, constants and types. */
	readonly exports: NamesByVersion
	readonly components: Readonly<Record<string, { readonly since: string; readonly props: NamesByVersion; readonly members?: NamesByVersion }>>
}

/** An event, a model, a snippet or a field of a prop: what the index calls it and how the sources of a release name it. */
export interface UISymbolMember {
	/** `on:select`, `model`, `model:open`, `snippet:row` or `items.badge`. */
	readonly name: string
	readonly word: string
	/** The types that declare a field, which may live outside the component. */
	readonly types?: readonly string[]
}

/** The public symbols of the sources, without versions. */
export interface UISymbols {
	readonly exports: readonly string[]
	/** The props of each component. */
	readonly components: Readonly<Record<string, readonly string[]>>
	/** The events, models, snippets and fields of the props of each component. */
	readonly members?: Readonly<Record<string, readonly UISymbolMember[]>>
}

/** The sources of UI in one release, by their path from packages/ui/src. */
export interface UIRelease {
	readonly version: string
	readonly files: ReadonlyMap<string, string>
}

/** The modules that `exports` of the package publishes: each `index.ts` and `runtime.ts`. */
const isEntry = (path: string): boolean => /(?:^|\/)(?:index|runtime)\.ts$/.test(path)

/** The identifiers of a source and its names with hyphens, as the prop `aria-label`. */
const words = (text: string): string[] => [...(text.match(/[A-Za-z_$][\w$]*/g) ?? []), ...(text.match(/[a-z]+(?:-[a-z]+)+/g) ?? [])]

/** The names that the `export { … } from` of an entry publishes. */
export function entryExports(source: string): string[] {
	return [...source.matchAll(/^export (?:type )?\{([^}]*)\}/gm)].flatMap((match) =>
		match[1]!
			.split(',')
			.map((name) =>
				name
					.trim()
					.replace(/^type /, '')
					.replace(/^.* as /, ''),
			)
			.filter((name) => name && name !== 'default'),
	)
}

/** `UIButton` of `app/components/Button.meeko` (up to 1.10) or of `app/components/Button/Index.meeko`. */
function componentOf(path: string): string | undefined {
	const match = /(?:^|\/)components\/(.+)\.meeko$/.exec(path)
	return match ? `UI${match[1]!.replace(/\/Index$/, '').replaceAll('/', '')}` : undefined
}

/** What a release names: its components, the words of each one's sources and the words of the entries. */
interface ReleaseNames {
	readonly exports: ReadonlySet<string>
	readonly components: ReadonlyMap<string, ReadonlySet<string>>
	/** The events that each component declares with `defineEmits` or emits with `emit('name')`. */
	readonly events: ReadonlyMap<string, ReadonlySet<string>>
	/** The words of the declaration of a type in any module; `undefined` when the release does not declare it. */
	readonly typeWords: (name: string) => ReadonlySet<string> | undefined
	/** Whether any module says a word. */
	readonly says: (word: string) => boolean
}

/** The module that a relative import of `from` points at, among `modules`: `./x` is `x.ts` or `x/index.ts`. */
function resolveImport(from: string, specifier: string, modules: ReadonlyMap<string, ReadonlySet<string>>): string | undefined {
	const parts = from.split('/').slice(0, -1)
	for (const part of specifier.split('/')) {
		if (part === '..') parts.pop()
		else if (part !== '.') parts.push(part)
	}
	const base = parts.join('/')
	return [`${base}.ts`, `${base}/index.ts`].find((path) => modules.has(path))
}

/** The relative modules that a source imports, with the names that it takes from each. */
function importedNames(text: string): Array<{ specifier: string; names: string[] }> {
	return [...text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map((match) => ({
		specifier: match[2]!,
		names: match[1]!
			.split(',')
			.map((name) =>
				name
					.trim()
					.replace(/^type /, '')
					.replace(/ as .*$/, ''),
			)
			.filter(Boolean),
	}))
}

/** The words of the declaration of `name` in a module: from `interface Name` or `type Name` to the end of its first block. */
function declarationWords(text: string, name: string): string[] {
	const start = new RegExp(`(?:interface|type)\\s+${name}\\b`).exec(text)
	if (!start) return []
	const open = text.indexOf('{', start.index)
	if (open < 0) return []
	let depth = 0
	for (let index = open; index < text.length; index++) {
		if (text[index] === '{') depth++
		else if (text[index] === '}' && --depth === 0) return words(text.slice(start.index, index + 1))
	}
	return []
}

/** The words of the declaration of `name` and of the declarations of the same module that it names, as `UIToastAction` of `UIToastProps`. */
function declarationClosure(text: string, name: string): string[] {
	const seen = new Set<string>()
	const named: string[] = []
	const visit = (declaration: string): void => {
		if (seen.has(declaration)) return
		seen.add(declaration)
		for (const word of declarationWords(text, declaration)) {
			named.push(word)
			if (word !== declaration) visit(word)
		}
	}
	visit(name)
	return named
}

/** The events that a source declares: the keys or items of `defineEmits` and the names of the `emit('name')` calls. */
function emittedEvents(text: string): string[] {
	const declared = [...text.matchAll(/defineEmits\s*(?:<|\()/g)].flatMap((match) => {
		const open = match.index + match[0].length - 1
		const close = text[open] === '<' ? '>' : ')'
		let depth = 0
		for (let index = open; index < text.length; index++) {
			// `=>` closes no angle bracket: it types a callback inside the declaration.
			if (text[index] === text[open] && text[index - 1] !== '=') depth++
			else if (text[index] === close && text[index - 1] !== '=' && --depth === 0) return words(text.slice(open, index))
		}
		return []
	})
	return [...declared, ...[...text.matchAll(/\bemit\(\s*['"`]([\w$:-]+)['"`]/g)].map((match) => match[1]!)]
}

/**
 * A prop counts as named when any source of its component says it: the component, its folder, the declaration of
 * `UI<Name>Props` in another module, where 1.8 declared them, or a declaration that those import from the types of another component,
 * where a component inherits props (`UICombobox` from `SelectBaseProps`). It may date a prop too early, never
 * too late: `meeko check` would rather miss a prop than report one that the declared version has.
 */
function releaseNames(files: ReadonlyMap<string, string>): ReleaseNames {
	const exported = new Set<string>()
	const components = new Map<string, Set<string>>()
	const events = new Map<string, Set<string>>()
	const sources = new Map([...files].filter(([path]) => path.endsWith('.ts')))
	const modules = new Map([...sources].map(([path, text]) => [path, new Set(words(text))] as const))
	for (const [path, names] of modules) if (isEntry(path)) for (const name of names) exported.add(name)
	for (const [path, text] of files) {
		const component = componentOf(path)
		if (component === undefined) continue
		const folder = path.endsWith('/Index.meeko') ? path.slice(0, path.lastIndexOf('/') + 1) : undefined
		const named = new Set(words(text))
		const own = [...modules.keys()].filter((module) => (folder && module.startsWith(folder)) || modules.get(module)!.has(`${component}Props`))
		const emitted = new Set(emittedEvents(text))
		for (const module of own) {
			const source = sources.get(module)!
			for (const name of emittedEvents(source)) emitted.add(name)
			// A module of the folder is the component's; any other, as `types/feedback.ts` of 1.8, also declares the props of other components, which would date a prop of `UIToast` by those of `UIAlert`.
			const ownWords = folder && module.startsWith(folder) ? modules.get(module)! : declarationClosure(source, `${component}Props`)
			for (const name of ownWords) named.add(name)
			// The props that a component inherits are those of the declarations that it imports from the types of another component, nothing more: following whole modules would reach the shared themes and date a prop before it existed.
			for (const { specifier, names } of importedNames(source)) {
				const target = resolveImport(module, specifier, modules)
				if (target === undefined || !target.includes('components/')) continue
				for (const name of names) for (const word of declarationWords(sources.get(target)!, name)) named.add(word)
			}
		}
		components.set(component, named)
		events.set(component, emitted)
	}
	const declared = new Map<string, ReadonlySet<string> | undefined>()
	const typeWords = (name: string): ReadonlySet<string> | undefined => {
		if (!declared.has(name)) {
			const found = [...sources.values()].flatMap((text) => declarationWords(text, name))
			declared.set(name, found.length ? new Set(found) : undefined)
		}
		return declared.get(name)
	}
	return { exports: exported, components, events, typeWords, says: (word) => [...modules.values()].some((names) => names.has(word)) }
}

/**
 * Whether a release has a member of a component. A field is looked for in the types that declare it today and, when
 * the release has none of them, in every module: as with the props, it may date too early, never too late.
 */
function namesMember(release: ReleaseNames, component: string, { name, word, types = [] }: UISymbolMember): boolean {
	const named = release.components.get(component)
	if (!named) return false
	// An event is named by what the component declares or emits: a prop of the same name, `copy`, does not date it.
	if (name.startsWith('on:')) return release.events.get(component)?.has(word) === true
	if (named.has(word)) return true
	if (!types.length) return false
	const declared = types.map(release.typeWords)
	return declared.some((names) => names?.has(word)) || (declared.includes(undefined) && release.says(word))
}

function byVersion(names: readonly string[], versionOf: (name: string) => string, order: readonly string[]): NamesByVersion {
	const groups = new Map<string, string[]>()
	for (const name of [...new Set(names)].sort()) {
		const version = versionOf(name)
		groups.set(version, [...(groups.get(version) ?? []), name])
	}
	return Object.fromEntries(order.filter((version) => groups.has(version)).map((version) => [version, groups.get(version)!]))
}

/** The index of `symbols` for `version` of the package from its releases, the oldest first. A symbol that none names is of `version`, or of the next one when `version` is a release. */
export function uiSinceIndex(symbols: UISymbols, releases: readonly UIRelease[], version: string): UISinceIndex {
	const next = releases.some((release) => release.version === version) ? unreleasedVersion : version
	const history = releases.map(({ version, files }) => ({ version, names: releaseNames(files) }))
	const first = (matches: (names: ReleaseNames) => boolean): string => history.find(({ names }) => matches(names))?.version ?? next
	const order = [...history.map(({ version }) => version), next]
	return {
		version,
		exports: byVersion(symbols.exports, (name) => first((names) => names.exports.has(name)), order),
		components: Object.fromEntries(
			Object.entries(symbols.components)
				.sort(([left], [right]) => (left < right ? -1 : 1))
				.map(([component, props]) => {
					const members = new Map(symbols.members?.[component]?.map((member) => [member.name, member]))
					return [
						component,
						{
							since: first((names) => names.components.has(component)),
							props: byVersion(props, (prop) => first((names) => names.components.get(component)?.has(prop) === true), order),
							...(members.size ? { members: byVersion([...members.keys()], (name) => first((names) => namesMember(names, component, members.get(name)!)), order) } : {}),
						},
					]
				}),
		),
	}
}

/** The names of an index or of the symbols as one list: `useToast`, `<UIButton>`, `<UIButton size>`, `<UITabs on:change>`. */
const symbolNames = (exports: readonly string[], components: readonly (readonly [string, readonly string[]])[]): string[] => [...exports, ...components.flatMap(([component, props]) => [`<${component}>`, ...props.map((prop) => `<${component} ${prop}>`)])]

/**
 * Why `index` has to be written again: it is of another version, or its symbols are not those of the sources.
 * Without the tags of the repository, which a shallow clone does not have.
 */
export function uiSinceProblems(index: UISinceIndex, symbols: UISymbols, version: string): string[] {
	const indexed = new Set(
		symbolNames(
			Object.values(index.exports).flat(),
			Object.entries(index.components).map(([component, { props, members = {} }]) => [component, [...Object.values(props), ...Object.values(members)].flat()]),
		),
	)
	const current = new Set(
		symbolNames(
			symbols.exports,
			Object.entries(symbols.components).map(([component, props]) => [component, [...props, ...(symbols.members?.[component] ?? []).map(({ name }) => name)]]),
		),
	)
	const missing = [...current].filter((name) => !indexed.has(name))
	const gone = [...indexed].filter((name) => !current.has(name))
	return [...(index.version === version ? [] : [`it is of ${index.version} and the package is ${version}`]), ...(missing.length ? [`it has no ${missing.join(', ')}`] : []), ...(gone.length ? [`it still has ${gone.join(', ')}`] : [])]
}

/** The text of packages/ui/since.json: one line per version of each component, so a change is easy to review. */
export function uiSinceText(index: UISinceIndex): string {
	const versions = (names: NamesByVersion, indent: string): string => {
		const lines = Object.entries(names).map(([version, list]) => `${indent}\t${JSON.stringify(version)}: ${JSON.stringify(list)}`)
		return lines.length ? `{\n${lines.join(',\n')}\n${indent}}` : '{}'
	}
	const components = Object.entries(index.components).map(([name, { since, props, members }]) => `\t\t${JSON.stringify(name)}: { "since": ${JSON.stringify(since)}, "props": ${versions(props, '\t\t')}${members ? `, "members": ${versions(members, '\t\t')}` : ''} }`)
	return `{\n\t"version": ${JSON.stringify(index.version)},\n\t"exports": ${versions(index.exports, '\t')},\n\t"components": {\n${components.join(',\n')}\n\t}\n}\n`
}

const git = (root: string, args: readonly string[], input?: string): Buffer => execFileSync('git', ['--no-optional-locks', ...args], { cwd: root, maxBuffer: 256 * 1024 * 1024, windowsHide: true, ...(input === undefined ? {} : { input }) })

/** The sources of UI in `tag`, read in one call; empty when the tag is older than the package. */
function releaseFiles(root: string, tag: string): Map<string, string> {
	const folder = `${uiFolder}/src/`
	const paths = git(root, ['ls-tree', '-r', '-z', '--name-only', tag, '--', folder])
		.toString('utf8')
		.split('\0')
		.filter((path) => /\.(?:ts|meeko)$/.test(path))
	const files = new Map<string, string>()
	if (!paths.length) return files
	const output = git(root, ['cat-file', '--batch'], paths.map((path) => `${tag}:${path}\n`).join(''))
	let cursor = 0
	for (const path of paths) {
		// `<object> blob <size>`, a line feed, the contents and another line feed.
		const header = output.indexOf(10, cursor)
		const size = Number(output.toString('utf8', cursor, header).split(' ').at(-1))
		files.set(path.slice(folder.length), output.toString('utf8', header + 1, header + 1 + size))
		cursor = header + size + 2
	}
	return files
}

/** The stable releases of the repository with their sources of UI, the oldest first. */
function uiReleases(root: string): UIRelease[] {
	const parts = (version: string): number[] => version.split('.').map(Number)
	return git(root, ['tag', '--list', 'v*'])
		.toString('utf8')
		.split('\n')
		.filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
		.map((tag) => tag.slice(1))
		.sort((left, right) => {
			const [a, b] = [parts(left), parts(right)]
			return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!
		})
		.map((version) => ({ version, files: releaseFiles(root, `v${version}`) }))
		.filter(({ files }) => files.size > 0)
}

/** The named exports of the entries of the package today. */
export function uiExportNames(): string[] {
	const manifest = JSON.parse(readFileSync(join(repositoryRoot(), uiFolder, 'package.json'), 'utf8')) as { exports: Record<string, string | { types?: string }> }
	const entries = Object.values(manifest.exports).flatMap((target) => (typeof target === 'object' && target.types ? [target.types.replace(/^\.\/dist\//, 'src/').replace(/\.d\.ts$/, '.ts')] : []))
	return [...new Set(entries.filter(isEntry).flatMap((entry) => entryExports(readFileSync(join(repositoryRoot(), uiFolder, entry), 'utf8'))))].sort()
}

/** The version of `@meekojs/ui` in the sources. */
function uiVersion(): string {
	return (JSON.parse(readFileSync(join(repositoryRoot(), uiFolder, 'package.json'), 'utf8')) as { version: string }).version
}

/** The index of `symbols` from the tags of the repository. Throws without tags: every symbol would look new. */
export function generateUISince(symbols: UISymbols): UISinceIndex {
	const releases = uiReleases(repositoryRoot())
	if (!releases.length) throw new Error(`${uiSincePath} is written from the tags of the repository and this copy has none: run \`git fetch --tags\``)
	return uiSinceIndex(symbols, releases, uiVersion())
}

/** {@link uiSinceProblems} of the index in the repository. */
export function storedUISinceProblems(symbols: UISymbols): string[] {
	const file = join(repositoryRoot(), uiSincePath)
	return existsSync(file) ? uiSinceProblems(JSON.parse(readFileSync(file, 'utf8')) as UISinceIndex, symbols, uiVersion()) : ['it does not exist']
}
