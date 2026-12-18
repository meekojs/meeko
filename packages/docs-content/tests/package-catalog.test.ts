import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import type { CatalogPiece, ModuleDescription, PackageCatalog } from '../src/content/package-catalog'

import { catalogGuides, catalogPathOf, catalogProblems, catalogText, cataloguedPackages, componentPieces, generatePackageCatalog, moduleId, modulePieces, moduleProblems, moduleSince, pieceSubpaths } from '../src/content/package-catalog'
import { repositoryRoot } from '../src/content/repository'
import { readUICatalogMetadata } from '../src/content/ui-catalog'

const components = readUICatalogMetadata()
const manifestOf = (folder: string): { exports: Record<string, unknown> } => JSON.parse(readFileSync(join(repositoryRoot(), folder, 'package.json'), 'utf8')) as { exports: Record<string, unknown> }
const withoutTags = (name: string): PackageCatalog =>
	generatePackageCatalog(
		cataloguedPackages.find((target) => target.name === name)!,
		{ components, tags: false },
	)
const storedCatalog = (name: string): PackageCatalog => JSON.parse(readFileSync(join(repositoryRoot(), catalogPathOf(cataloguedPackages.find((target) => target.name === name)!)), 'utf8')) as PackageCatalog

/** The entries of `@meekojs/meeko` that an application never imports at run time. */
const meekoTools = ['compiler', 'parse', 'build', 'vite', 'prettier', 'eslint', 'devtools', 'devtools-ui', 'vscode', 'grammar', 'test-loader', 'postgres/testing']

for (const target of cataloguedPackages) {
	test(`every public export of ${target.name} has a line in its manifest, and every line is an export or a component`, () => {
		const subpaths = pieceSubpaths(manifestOf(target.folder).exports)
		const modules = withoutTags(target.name).pieces.filter((piece) => piece.kind === 'module')
		assert.deepEqual(modules.map((piece) => piece.id).sort(), subpaths.map((subpath) => moduleId(target.name, subpath)).sort())
		assert.ok(modules.every((piece) => piece.summary.trim()))
	})

	test(`the manifest of ${target.name} in the repository is what the sources write`, () => {
		assert.deepEqual(catalogProblems(storedCatalog(target.name), withoutTags(target.name)), [])
	})
}

test('internal entries are not pieces', () => {
	assert.deepEqual(pieceSubpaths({ '.': {}, './internal': {}, './builtins/*': {}, './package.json': '', './auth': {} }), ['.', './auth'])
})

test('the entries of tools say so and the rest are for the application', () => {
	const audiences = new Map(withoutTags('@meekojs/meeko').pieces.map((piece) => [piece.id, piece.audience]))
	for (const [id, audience] of audiences) assert.equal(audience, meekoTools.some((tool) => id === `@meekojs/meeko/${tool}`) ? 'tool' : 'app', id)
})

test('every component of @meekojs/ui has a line that points at its section of the catalog', () => {
	const pieces = withoutTags('@meekojs/ui').pieces.filter((piece) => piece.kind === 'component')
	assert.deepEqual(
		pieces.map((piece) => piece.id),
		Object.keys(components).sort(),
	)
	for (const piece of pieces) assert.deepEqual([piece.audience, piece.guide], ['app', `ui-components#${piece.id}`], piece.id)
})

test('a guide of a module is one that the public server has', () => {
	for (const piece of withoutTags('@meekojs/meeko').pieces) if (piece.guide) assert.ok(catalogGuides.includes(piece.guide.split('#')[0]!), `${piece.id}: ${piece.guide}`)
})

const described: Readonly<Record<string, ModuleDescription>> = { '.': { description: 'The core.', guide: 'reactivity' }, './auth': { description: 'Accounts.' }, './vite': { description: 'The plugin.', audience: 'tool' } }

const problemCases: ReadonlyArray<readonly [name: string, subpaths: readonly string[], table: Readonly<Record<string, ModuleDescription>>, problems: readonly string[]]> = [
	['entries that all have a description', ['.', './auth', './vite'], described, []],
	['an entry without description', ['.', './auth', './vite', './push'], described, ['@meekojs/meeko/push is exported by @meekojs/meeko but has no description (add it to the table of its modules)']],
	['a description of an entry that is gone', ['.', './auth'], described, ['the table describes ./vite, which @meekojs/meeko no longer exports (remove the entry)']],
	['an empty description', ['.'], { '.': { description: ' ' } }, ['@meekojs/meeko: the description is empty']],
	['a guide that does not exist', ['.'], { '.': { description: 'The core.', guide: 'nope#x' } }, [`@meekojs/meeko: unknown guide "nope#x" (use ${catalogGuides.join(', ')})`]],
]

for (const [name, subpaths, table, problems] of problemCases) {
	test(`the exports are compared with their descriptions: ${name}`, () => {
		assert.deepEqual(moduleProblems('@meekojs/meeko', subpaths, table), problems)
	})
}

test('a manifest is not written for entries that are not described', () => {
	assert.throws(() => modulePieces('@meekojs/meeko', ['.', './push'], described, () => '1.0.0'), /@meekojs\/meeko\/push is exported/)
})

test('each module gets the first release that exports it, and a new one the version of the package', () => {
	const releases = [
		{ version: '1.0.0', subpaths: new Set(['.']) },
		{ version: '1.1.0', subpaths: new Set(['.', './auth']) },
	]
	assert.deepEqual(['.', './auth', './vite'].map(moduleSince(releases, '1.2.0')), ['1.0.0', '1.1.0', '1.2.0'])
	assert.equal(moduleSince(releases, '1.1.0')('./vite'), 'unreleased')
})

test('the pieces keep the order of the table, with the tools marked and the guide only when there is one', () => {
	const pieces = modulePieces('@meekojs/meeko', ['./vite', './auth', '.'], described, () => '1.0.0')
	assert.deepEqual(pieces, [
		{ id: '@meekojs/meeko', kind: 'module', audience: 'app', since: '1.0.0', summary: 'The core.', guide: 'reactivity' },
		{ id: '@meekojs/meeko/auth', kind: 'module', audience: 'app', since: '1.0.0', summary: 'Accounts.' },
		{ id: '@meekojs/meeko/vite', kind: 'module', audience: 'tool', since: '1.0.0', summary: 'The plugin.' },
	])
})

test('the components are listed in alphabetical order', () => {
	const pieces = componentPieces({ UIB: { summary: 'b' }, UIA: { summary: 'a' } }, (name) => (name === 'UIA' ? '1.0.0' : '2.0.0'))
	assert.deepEqual(
		pieces.map(({ id, since }) => [id, since]),
		[
			['UIA', '1.0.0'],
			['UIB', '2.0.0'],
		],
	)
})

const piece = (id: string, extra: Partial<CatalogPiece> = {}): CatalogPiece => ({ id, kind: 'module', audience: 'app', since: '1.0.0', summary: `About ${id}.`, ...extra })
const written: PackageCatalog = { version: '2.0.0', pieces: [piece('a'), piece('b', { guide: 'auth' })] }

test('the text of a manifest is JSON with a line per piece', () => {
	const text = catalogText(written)
	assert.deepEqual(JSON.parse(text), written)
	assert.equal(text.split('\n').filter((line) => line.includes('"id"')).length, 2)
})

const stale: ReadonlyArray<readonly [name: string, expected: PackageCatalog, problems: readonly string[]]> = [
	['the same pieces', written, []],
	['a new version', { ...written, version: '2.1.0' }, ['it is of 2.0.0 and the package is 2.1.0']],
	['a new piece', { ...written, pieces: [...written.pieces, piece('c')] }, ['it has no c']],
	['a piece that is gone', { ...written, pieces: [written.pieces[0]!] }, ['it still has b']],
	['another summary', { ...written, pieces: [piece('a', { summary: 'New.' }), written.pieces[1]!] }, ['a has another summary']],
	['a guide that goes', { ...written, pieces: [written.pieces[0]!, piece('b')] }, ['b has another guide']],
	['another audience', { ...written, pieces: [piece('a', { audience: 'tool' }), written.pieces[1]!] }, ['a has another audience']],
]

for (const [name, expected, problems] of stale) {
	test(`the manifest is compared with the sources: ${name}`, () => {
		assert.deepEqual(catalogProblems(written, expected), problems)
	})
}

test('the version of a piece is compared only when the tags are there', () => {
	const expected = { ...written, pieces: [piece('a', { since: '1.5.0' }), written.pieces[1]!] }
	assert.deepEqual(catalogProblems(written, expected), [])
	assert.deepEqual(catalogProblems(written, expected, true), ['a has another since'])
	assert.deepEqual(catalogProblems({ ...written, pieces: [piece('a', { since: '' }), written.pieces[1]!] }, expected), ['a has no since'])
})

test('a manifest that does not exist is reported', () => {
	assert.deepEqual(catalogProblems(undefined, written), ['it does not exist'])
})
