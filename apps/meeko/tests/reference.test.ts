// The taxonomy of the API reference against the package. The written pages are documents of the
// database, not files: their rules (sections, symbols, examples, links) are `referenceProblems()` of
// meeko-docs-content, which the documentation health and the gate of the agent run over the
// documents they hold (see packages/docs-content/tests/reference-check.test.ts). What is checked here
// needs no page: it is code.
// The content modules of meeko-docs-content are TypeScript: Vite loads them as `meeko build` does,
// without a server.
import assert from 'node:assert/strict'
import { dirname, resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'

import { type ContentModules, moduleLoader } from '../scripts/content.ts'

const site = resolve(dirname(fileURLToPath(import.meta.url)), '..')

let vite: ViteDevServer | undefined
let reference: ContentModules['meeko-docs-content/content/reference']
let taxonomyModule: ContentModules['meeko-docs-content/content/reference-taxonomy']
let api: ContentModules['meeko-docs-content/content/api']

before(async () => {
	vite = await createServer({
		root: site,
		configFile: false,
		logLevel: 'error',
		appType: 'custom',
		server: { middlewareMode: true, hmr: false, ws: false, watch: null },
		optimizeDeps: { noDiscovery: true, include: [] },
	})
	const load = moduleLoader(vite)
	reference = await load('meeko-docs-content/content/reference')
	taxonomyModule = await load('meeko-docs-content/content/reference-taxonomy')
	api = await load('meeko-docs-content/content/api')
})

after(async () => {
	await vite?.close()
})

test('every symbol of the taxonomy exists in the package', async () => {
	const missing: string[] = []
	const seen = new Map<string, string>()
	for (const group of taxonomyModule.taxonomy()) {
		for (const entry of group.entries) {
			for (const id of entry.symbols) if (!(await reference.referenceSymbol(id))) missing.push(`${group.id}/${entry.name}: ${id}`)
			const first = entry.symbols[0]
			assert.ok(first, `${group.id}/${entry.name} has no symbol`)
			assert.ok(!seen.has(first), `${first} is the symbol of two entries: ${seen.get(first)} and ${entry.name}`)
			seen.set(first, entry.name)
		}
	}
	assert.deepEqual(missing, [], 'symbols of the reference taxonomy that the package does not have')
})

test('an entry has a slug when its symbol has no generated page, and never one that a generated page has', async () => {
	const generated = await api.apiSlugSet()
	for (const group of taxonomyModule.taxonomy()) {
		for (const entry of group.entries) {
			const first = entry.symbols[0]
			assert.ok(first, `${group.id}/${entry.name} has no symbol`)
			const symbol = await reference.referenceSymbol(first)
			if (!symbol?.info) assert.ok(entry.slug, `${entry.name}: ${first} has no generated page; give the entry a "slug"`)
			if (entry.slug) assert.ok(!generated.has(entry.slug), `${entry.name}: slug ${entry.slug} is already a generated page`)
		}
	}
})

test('the frontmatter of a page is read as a list of strings', () => {
	const { data } = reference.parseFrontmatter('---\ntitle: x\nsymbols:\n  - "a#b"\nrelated: [c, \'d\']\n---\nBody', 'test.md')
	assert.deepEqual([data.get('title'), data.get('symbols'), data.get('related')], ['x', ['a#b'], ['c', 'd']])
})
