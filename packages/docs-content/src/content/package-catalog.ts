import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { UISinceIndex } from './ui-since'

import { knownSubpaths } from './api-groups'
import { repositoryRoot } from './repository'
import { unreleasedVersion } from './ui-since'

/*
 * The manifest of what each published package offers: packages/meeko/catalog.json and packages/ui/catalog.json, one line
 * per piece, which an agent or a project reads to learn what Meeko brings without opening the documentation. The pieces
 * are the public entries of `exports` and, in `@meekojs/ui`, its components. Nothing in the file is written by hand: the
 * summary of a module is the description that the reference of the API already has (api-groups.ts) or the table below, the
 * summary of a component is the one of ui-catalog.json, and the version of each piece is the first `v*` tag of the repository
 * that has it (the same rule as packages/ui/since.json). `pnpm skill:catalog` writes them and `pnpm skill:check` compares them.
 */

/** What a piece is: an entry of `exports` or a component of `@meekojs/ui`. */
export type PieceKind = 'module' | 'component'

/** Who imports a piece: `app` for the code of an application, `tool` for what only runs when building, linting, testing or editing. */
export type PieceAudience = 'app' | 'tool'

/** One line of a manifest. The keys are in the order the file writes them. */
export interface CatalogPiece {
	/** `@meekojs/meeko/auth` for a module, `UIButton` for a component. */
	readonly id: string
	readonly kind: PieceKind
	readonly audience: PieceAudience
	/** The version of the package that added it, or `unreleased`. */
	readonly since: string
	/** One line of what it resolves. */
	readonly summary: string
	/** The guide of the public MCP server that covers it, with `#section` when it has one; absent when none does. */
	readonly guide?: string
}

/** The contents of a `catalog.json`. */
export interface PackageCatalog {
	/** The version of the package that the file was written for: another one needs the file again. */
	readonly version: string
	readonly pieces: readonly CatalogPiece[]
}

/** What a table says about a public entry of `exports`. */
export interface ModuleDescription {
	readonly description: string
	/** `tool` when an application does not import it at run time. */
	readonly audience?: 'tool'
	readonly guide?: string
}

/** A published package with a manifest. */
export interface CataloguedPackage {
	readonly name: string
	/** From the repository root. */
	readonly folder: string
	/** Whether its manifest lists components too. */
	readonly hasComponents?: true
}

/** The packages with a manifest, which each publishes in `files`. */
export const cataloguedPackages: readonly CataloguedPackage[] = [
	{ name: '@meekojs/meeko', folder: 'packages/meeko' },
	{ name: '@meekojs/ui', folder: 'packages/ui', hasComponents: true },
]

/** The name of the manifest inside its package. */
export const catalogFileName = 'catalog.json'

/** Where a package keeps its manifest, from the repository root. */
export const catalogPathOf = ({ folder }: CataloguedPackage): string => `${folder}/${catalogFileName}`

/** The guide of the public MCP server that covers the components of `@meekojs/ui`: it reads a component as a section. */
export const uiComponentsGuide = 'ui-components'

/**
 * The guides of the public MCP server that a piece may name (the table of `SKILL.md`). The text of each lives in
 * PostgreSQL, so this is the only list the repository can check against.
 */
export const catalogGuides: readonly string[] = ['components', 'reactivity', 'components-advanced', 'framework-routing', 'framework-server', 'forms', 'design', 'auth', 'tooling', uiComponentsGuide]

/** The entries of `exports` that are not pieces: the manifest of the package and what only compiled components import. */
const hiddenSubpaths = new Set(['./package.json', './internal', './builtins/*'])

/** What `@meekojs/ui` says about its entries, in reading order. The summary of a component is in ui-catalog.json. */
export const uiModules: Readonly<Record<string, ModuleDescription>> = {
	'.': { description: 'The Meeko module of the UI kit: registers the `UI*` components and the Tailwind styles, and types its options and tokens.', guide: 'tooling#@meekojs/ui' },
	'./runtime': { description: 'Composables, utilities and the `UI<Name>Props` types: `useModal`, `useModalParam`, `copyText` and `withViewTransition`.' },
	'./theme': { description: 'The style recipe of each component (`<name>Theme`), to extend or replace per slot.' },
	'./theme/hues': { description: 'The names and palettes of the Radix Colors hues that a prop takes as a raw color.' },
	'./editor': { description: 'The light half of the Markdown editor: the splicer of the source and the types of `UIMarkdownEditor`.' },
	'./editor/module': { description: 'The Meeko module that registers `UIMarkdownEditor` and its lazy editor chunk.' },
	'./hues': { description: 'Optional CSS with the raw Radix hues and their tones, which the main entry leaves out.' },
	'./styles/code.css': { description: 'The code blocks of rendered Markdown, with the look of `UICodeBlock`.' },
	'./styles/fonts.css': { description: 'The Geist and Geist Mono variable fonts, self-hosted.' },
	'./styles/prose.css': { description: 'The `meeko-ui-prose` class: long-form text rendered from Markdown, with a reading measure.' },
}

/** The tables of the modules by package. */
const moduleTables: Readonly<Record<string, Readonly<Record<string, ModuleDescription>>>> = {
	'@meekojs/meeko': knownSubpaths,
	'@meekojs/ui': uiModules,
}

/** `@meekojs/meeko` for `.`, `@meekojs/meeko/auth` for `./auth`. */
export const moduleId = (packageName: string, subpath: string): string => (subpath === '.' ? packageName : `${packageName}/${subpath.slice(2)}`)

/** The entries of `exports` that are pieces of the manifest, in the order the package declares them. */
export const pieceSubpaths = (exports: Readonly<Record<string, unknown>>): string[] => Object.keys(exports).filter((subpath) => !hiddenSubpaths.has(subpath))

/** The disagreements between the entries of `exports` and the table that describes them, one sentence each. */
export function moduleProblems(packageName: string, subpaths: readonly string[], described: Readonly<Record<string, ModuleDescription>>): string[] {
	const exported = new Set(subpaths)
	return [
		...subpaths.filter((subpath) => !described[subpath]).map((subpath) => `${moduleId(packageName, subpath)} is exported by ${packageName} but has no description (add it to the table of its modules)`),
		...Object.keys(described)
			.filter((subpath) => !exported.has(subpath))
			.map((subpath) => `the table describes ${subpath}, which ${packageName} no longer exports (remove the entry)`),
		...Object.entries(described)
			.filter(([subpath, { description }]) => exported.has(subpath) && !description.trim())
			.map(([subpath]) => `${moduleId(packageName, subpath)}: the description is empty`),
		...Object.entries(described)
			.filter(([subpath, { guide }]) => exported.has(subpath) && guide !== undefined && !catalogGuides.includes(guide.split('#')[0]!))
			.map(([subpath, { guide }]) => `${moduleId(packageName, subpath)}: unknown guide "${guide}" (use ${catalogGuides.join(', ')})`),
	]
}

/** The version of each entry of `exports` of a package in one release. */
export interface ReleasedSubpaths {
	readonly version: string
	readonly subpaths: ReadonlySet<string>
}

/** The version that added a piece: of the package, or `unreleased` while a release of that version is out. */
export type SinceOf = (key: string) => string

/** The first release that has each entry, the oldest first in `releases`; a new one is of `version`, or of the next one when `version` is a release. */
export function moduleSince(releases: readonly ReleasedSubpaths[], version: string): SinceOf {
	const next = releases.some((release) => release.version === version) ? unreleasedVersion : version
	return (subpath) => releases.find((release) => release.subpaths.has(subpath))?.version ?? next
}

/** The pieces of the entries of `exports`: the described ones, in the order of their table. */
export function modulePieces(packageName: string, subpaths: readonly string[], described: Readonly<Record<string, ModuleDescription>>, since: SinceOf): CatalogPiece[] {
	const exported = new Set(subpaths)
	const problems = moduleProblems(packageName, subpaths, described)
	if (problems.length) throw new Error(`The manifest of ${packageName} is out of step with its exports:\n- ${problems.join('\n- ')}`)
	return Object.entries(described)
		.filter(([subpath]) => exported.has(subpath))
		.map(([subpath, { description, audience, guide }]) => ({
			id: moduleId(packageName, subpath),
			kind: 'module',
			audience: audience ?? 'app',
			since: since(subpath),
			summary: description,
			...(guide ? { guide } : {}),
		}))
}

/** The pieces of the components of `@meekojs/ui`, in alphabetical order. A component is read as a section of the guide of the catalog. */
export function componentPieces(metadata: Readonly<Record<string, { readonly summary: string }>>, since: SinceOf): CatalogPiece[] {
	return Object.keys(metadata)
		.sort((left, right) => (left < right ? -1 : 1))
		.map((name) => ({ id: name, kind: 'component', audience: 'app', since: since(name), summary: metadata[name]!.summary, guide: `${uiComponentsGuide}#${name}` }))
}

/** The text of a `catalog.json`: one line per piece, so a change is easy to review. */
export function catalogText(catalog: PackageCatalog): string {
	const line = (piece: CatalogPiece): string =>
		`\t\t{ ${Object.entries(piece)
			.map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`)
			.join(', ')} }`
	return `{\n\t"version": ${JSON.stringify(catalog.version)},\n\t"pieces": [\n${catalog.pieces.map(line).join(',\n')}\n\t]\n}\n`
}

const pieceFields = ['kind', 'audience', 'summary', 'guide'] as const

/**
 * Why `stored` has to be written again: it is of another version, or its pieces are not those of the sources. The version of
 * each piece (`since`) is compared only with `comparesSince`, because it comes from the tags of the repository, which a
 * shallow clone does not have.
 */
export function catalogProblems(stored: PackageCatalog | undefined, expected: PackageCatalog, comparesSince = false): string[] {
	if (!stored) return ['it does not exist']
	const written = new Map(stored.pieces.map((piece) => [piece.id, piece]))
	const wanted = new Map(expected.pieces.map((piece) => [piece.id, piece]))
	const missing = [...wanted.keys()].filter((id) => !written.has(id))
	const gone = [...written.keys()].filter((id) => !wanted.has(id))
	const differing = [...wanted].flatMap(([id, piece]) => {
		const other = written.get(id)
		if (!other) return []
		const fields = [...pieceFields, ...(comparesSince ? (['since'] as const) : [])].filter((field) => other[field] !== piece[field])
		return [...fields.map((field) => `${id} has another ${field}`), ...(!comparesSince && !other.since ? [`${id} has no since`] : [])]
	})
	return [
		...(stored.version === expected.version ? [] : [`it is of ${stored.version} and the package is ${expected.version}`]),
		...(missing.length ? [`it has no ${missing.join(', ')}`] : []),
		...(gone.length ? [`it still has ${gone.join(', ')}`] : []),
		...differing,
	]
}

const git = (root: string, args: readonly string[]): string => execFileSync('git', ['--no-optional-locks', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })

interface Manifest {
	readonly version: string
	readonly exports: Readonly<Record<string, unknown>>
}

/** The `package.json` of a package of the working copy. */
function readManifest({ folder }: CataloguedPackage): Manifest {
	return JSON.parse(readFileSync(join(repositoryRoot(), folder, 'package.json'), 'utf8')) as Manifest
}

/** The stable releases of the repository, the oldest first. */
function releaseVersions(root: string): string[] {
	const parts = (version: string): number[] => version.split('.').map(Number)
	return git(root, ['tag', '--list', 'v*'])
		.split('\n')
		.filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
		.map((tag) => tag.slice(1))
		.sort((left, right) => {
			const [a, b] = [parts(left), parts(right)]
			return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!
		})
}

/** The entries of `exports` of a package in each release that had it. Throws without tags: every entry would look new. */
function releasedSubpaths(root: string, { folder }: CataloguedPackage): ReleasedSubpaths[] {
	const versions = releaseVersions(root)
	if (!versions.length) throw new Error(`${catalogFileName} is written from the tags of the repository and this copy has none: run \`git fetch --tags\``)
	return versions.flatMap((version) => {
		try {
			const exports = (JSON.parse(git(root, ['show', `v${version}:${folder}/package.json`])) as { exports?: unknown }).exports
			return exports && typeof exports === 'object' ? [{ version, subpaths: new Set(Object.keys(exports)) }] : []
		} catch {
			// The package did not exist in that release.
			return []
		}
	})
}

/** What the manifest of a package is written from besides its `exports`. */
export interface CatalogSources {
	/** The components of `@meekojs/ui`, for a package that has them: the entries of ui-catalog.json. */
	readonly components?: Readonly<Record<string, { readonly summary: string }>>
	/** The versions of its components, from packages/ui/since.json. */
	readonly since?: UISinceIndex
	/** Whether to read the tags of the repository for the version of each module; without them every `since` is empty, which is enough to compare the rest. */
	readonly tags: boolean
}

/** The manifest of a package as the sources and, with `tags`, the releases of the repository give it today. */
export function generatePackageCatalog(target: CataloguedPackage, { components, since, tags }: CatalogSources): PackageCatalog {
	const { version, exports } = readManifest(target)
	const moduleSinceOf = tags ? moduleSince(releasedSubpaths(repositoryRoot(), target), version) : () => ''
	const componentSinceOf: SinceOf = (name) => (tags ? (since?.components[name]?.since ?? unreleasedVersion) : '')
	return {
		version,
		pieces: [...modulePieces(target.name, pieceSubpaths(exports), moduleTables[target.name] ?? {}, moduleSinceOf), ...(target.hasComponents && components ? componentPieces(components, componentSinceOf) : [])],
	}
}

/** The manifest in the repository for a package; `undefined` when it does not exist. */
function readStoredCatalog(target: CataloguedPackage): PackageCatalog | undefined {
	const file = join(repositoryRoot(), catalogPathOf(target))
	return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as PackageCatalog) : undefined
}

/**
 * The comparison of each manifest of the repository with what the sources give today, without the tags: the problems of
 * each package by name. `components` are the entries of ui-catalog.json.
 */
export function storedCatalogProblems(components: Readonly<Record<string, { readonly summary: string }>>): Record<string, string[]> {
	return Object.fromEntries(cataloguedPackages.map((target) => [target.name, catalogProblems(readStoredCatalog(target), generatePackageCatalog(target, { components, tags: false }))]))
}
