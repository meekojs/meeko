import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import type { CatalogPiece, ModuleDescription, PackageCatalog } from '../src/content/package-catalog'

import { catalogGuides, catalogPath, catalogProblems, catalogText, cataloguedPackage, generatePackageCatalog, moduleId, modulePieces, moduleProblems, moduleSince, pieceSubpaths } from '../src/content/package-catalog'
import { packageFolder, repositoryRoot } from '../src/content/repository'

const readJson = (file: string): unknown => JSON.parse(readFileSync(join(repositoryRoot(), file), 'utf8'))
const generated = generatePackageCatalog({ tags: false })

/** The entries of `@meekojs/meeko` that an application never imports at run time. */
const meekoTools = ['compiler', 'parse', 'build', 'vite', 'prettier', 'eslint', 'devtools', 'devtools-ui', 'vscode', 'grammar', 'test-loader', 'testing', 'postgres/testing']

test('every public export of @meekojs/meeko has a line in its manifest, and every line is an export', () => {
	const { exports } = readJson(`${packageFolder}/package.json`) as { exports: Record<string, unknown> }
	assert.deepEqual(
		generated.pieces.map((piece) => piece.id).sort(),
		pieceSubpaths(exports)
			.map((subpath) => moduleId(cataloguedPackage, subpath))
			.sort(),
	)
	assert.ok(generated.pieces.every((piece) => piece.summary.trim()))
})

test('the manifest in the repository is what the sources write', () => {
	assert.deepEqual(catalogProblems(readJson(catalogPath) as PackageCatalog, generated), [])
})

test('internal entries are not pieces', () => {
	assert.deepEqual(pieceSubpaths({ '.': {}, './internal': {}, './builtins/*': {}, './package.json': '', './auth': {} }), ['.', './auth'])
})

test('the entries of tools say so and the rest are for the application', () => {
	const audiences = new Map(generated.pieces.map((piece) => [piece.id, piece.audience]))
	for (const [id, audience] of audiences) assert.equal(audience, meekoTools.some((tool) => id === `@meekojs/meeko/${tool}`) ? 'tool' : 'app', id)
})

test('a guide of a module is one that the public server has', () => {
	for (const piece of generated.pieces) if (piece.guide) assert.ok(catalogGuides.includes(piece.guide.split('#')[0]!), `${piece.id}: ${piece.guide}`)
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

/** The pieces for an application that the guides do not explain yet: they stay here until one does. */
const piecesWithoutGuide = ['analytics', 'analytics/server', 'i18n', 'i18n/module']

test('every piece for an application names its guide, except the few that no guide explains yet', () => {
	const withoutGuide = generated.pieces.filter((piece) => piece.audience === 'app' && !piece.guide).map((piece) => piece.id)
	assert.deepEqual(withoutGuide.sort(), piecesWithoutGuide.map((name) => `@meekojs/meeko/${name}`).sort())
})

test('the push pieces point to the section of push notifications', () => {
	const guides = new Map(generated.pieces.map((piece) => [piece.id, piece.guide]))
	assert.equal(guides.get('@meekojs/meeko/push'), 'framework-server#Push notifications and PWA')
	assert.equal(guides.get('@meekojs/meeko/push/client'), 'framework-server#Push notifications and PWA')
})
