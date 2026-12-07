// The written pages of the API reference (docs/reference) against the package and the taxonomy.
// The content modules of meeko-docs-content are TypeScript: Vite loads them as `meeko build` does, without a
// server. See docs/reference/README.md for the rules this checks.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const site = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repositoryRoot = resolve(site, '..', '..')
const require = createRequire(join(site, 'package.json'))

let vite
/** @type {import("meeko-docs-content/content/reference")} */
let reference
/** @type {import("meeko-docs-content/content/reference-taxonomy")} */
let taxonomyModule
/** @type {import("meeko-docs-content/content/api")} */
let api
/** @type {import("meeko-docs-content/content/catalog")} */
let catalog
/** @type {import("meeko-docs-content/content/markdown")} */
let markdown

before(async () => {
	vite = await createServer({
		root: site,
		configFile: false,
		logLevel: 'error',
		appType: 'custom',
		server: { middlewareMode: true, hmr: false, ws: false, watch: null },
		optimizeDeps: { noDiscovery: true, include: [] },
	})
	reference = await vite.ssrLoadModule('meeko-docs-content/content/reference')
	taxonomyModule = await vite.ssrLoadModule('meeko-docs-content/content/reference-taxonomy')
	api = await vite.ssrLoadModule('meeko-docs-content/content/api')
	catalog = await vite.ssrLoadModule('meeko-docs-content/content/catalog')
	markdown = await vite.ssrLoadModule('meeko-docs-content/content/markdown')
})

after(async () => {
	await vite?.close()
})

/** The `##` and `###` headings of a body and the fences of each `###`, outside code blocks. */
function outline(body) {
	const sections = []
	let fence = null
	let current = null
	let subsection = null
	let intro = ''
	for (const line of body.split('\n')) {
		const marker = /^(`{3,}|~{3,})(.*)$/.exec(line)
		if (marker && !fence) {
			fence = marker[1]
			const info = marker[2].trim()
			subsection?.fences.push(info)
			current?.fences.push(info)
			continue
		}
		if (fence) {
			if (line.startsWith(fence) && !line.slice(fence.length).trim()) fence = null
			continue
		}
		const h2 = /^## (.+)$/.exec(line)
		if (h2) {
			current = { title: h2[1].trim(), subsections: [], fences: [] }
			subsection = null
			sections.push(current)
			continue
		}
		const h3 = /^### (.+)$/.exec(line)
		if (h3 && current) {
			subsection = { title: h3[1].trim(), fences: [] }
			current.subsections.push(subsection)
			continue
		}
		if (!current) intro += line
	}
	return { intro, sections }
}

/** Keep the template headings in order while allowing a page to explain a topic between them. */
function assertSectionOrder(titles, required, file) {
	let next = 0
	const seen = new Set()
	const generated = new Set(reference.pageSections.filter((section) => 'generated' in section && section.generated).flatMap((section) => section.titles))
	for (const title of titles) {
		assert.ok(!seen.has(title), `${file}: section "${title}" is duplicated or out of order`)
		seen.add(title)
		assert.ok(!generated.has(title), `${file}: generated section "${title}" must not be written`)
		if (required[next]?.titles.includes(title)) {
			next++
			continue
		}
		assert.ok(next > 0 && next < required.length, `${file}: "${title}" must be between template sections`)
		assert.ok(!required.some((section) => section.titles.includes(title)), `${file}: template section "${title}" is duplicated or out of order`)
	}
	assert.equal(next, required.length, `${file}: the sections must include ${required.map((section) => section.titles.join(' | ')).join(', ')} in order; found ${titles.join(', ')}`)
}

/** Each written page with the entry of the taxonomy that owns it. */
async function pagesWithEntries() {
	const { entries } = await reference.resolvedTaxonomy()
	return reference.writtenPages().map((page) => ({ page, entry: entries.find((candidate) => candidate.page === page) }))
}

test('every symbol of the taxonomy exists in the package', async () => {
	const missing = []
	const seen = new Map()
	for (const group of taxonomyModule.taxonomy()) {
		for (const entry of group.entries) {
			for (const id of entry.symbols) if (!(await reference.referenceSymbol(id))) missing.push(`${group.id}/${entry.name}: ${id}`)
			const first = entry.symbols[0]
			assert.ok(!seen.has(first), `${first} is the symbol of two entries: ${seen.get(first)} and ${entry.name}`)
			seen.set(first, entry.name)
		}
	}
	assert.deepEqual(missing, [], 'symbols of the reference taxonomy that the package does not have')
})

test('an entry declares a slug for a written URL or when its symbol has no generated page', async () => {
	for (const group of taxonomyModule.taxonomy()) {
		for (const entry of group.entries) {
			const symbol = await reference.referenceSymbol(entry.symbols[0])
			if (symbol?.info && entry.slug) {
				assert.ok(
					reference.writtenPages().some((page) => page.slug === entry.slug && page.symbols.includes(entry.symbols[0])),
					`${entry.name}: an explicit slug needs a written page for its symbol`,
				)
			} else if (symbol?.info) assert.equal(entry.slug, undefined)
			else {
				assert.ok(entry.slug, `${entry.name}: ${entry.symbols[0]} has no generated page; give the entry a "slug"`)
				const written = reference.writtenPages().some((page) => page.group === group.id && page.slug === entry.slug)
				assert.ok(entry.fallback || written || symbol?.kind === 'config', `${entry.name}: an entry without a written page nor a generated page needs a "fallback"`)
			}
		}
	}
	const generated = await api.apiSlugSet()
	for (const group of taxonomyModule.taxonomy()) {
		for (const entry of group.entries) if (entry.slug) assert.ok(!generated.has(entry.slug), `${entry.name}: slug ${entry.slug} is already a generated page`)
	}
})

test('every written page belongs to an entry of the taxonomy and no pending entry has a file where its page is read', async () => {
	for (const entry of await reference.pendingEntries()) {
		assert.ok(entry.file, `${entry.group}/${entry.name} has no slug: give it one in the taxonomy`)
		assert.ok(!existsSync(join(repositoryRoot, ...entry.file.split('/'))), `${entry.file} exists, but ${entry.group}/${entry.name} is pending: its page is not read from there`)
	}
	for (const { page, entry } of await pagesWithEntries()) {
		assert.ok(entry, `${page.file} belongs to no entry of the taxonomy: its folder and slug must be those of the entry of its first symbol`)
		assert.equal(page.group, entry.group.id, `${page.file}: group must be its folder`)
		assert.deepEqual(page.symbols[0], entry.entry.symbols[0], `${page.file}: the first symbol must be the one of its entry`)
	}
})

test('the frontmatter of every page names real symbols and versions', async () => {
	const { data } = reference.parseFrontmatter('---\ntitle: x\nsymbols:\n  - "a#b"\nrelated: [c, \'d\']\n---\nBody', 'test.md')
	assert.deepEqual([data.get('title'), data.get('symbols'), data.get('related')], ['x', ['a#b'], ['c', 'd']])
	for (const { page } of await pagesWithEntries()) {
		assert.match(page.since, /^\d+\.\d+\.\d+$/, `${page.file}: since must be a version such as 1.2.0`)
		assert.ok(!/\]\(|\n/.test(page.description), `${page.file}: description is one line without links`)
		for (const id of [...page.symbols, ...page.types]) assert.ok(await reference.referenceSymbol(id), `${page.file}: ${id} is not a symbol of the package`)
		for (const id of page.related) {
			if (/\.md(?:#|$)/.test(id)) continue
			assert.ok(await reference.referenceSymbol(id), `${page.file}: related ${id} is not a symbol of the package`)
		}
		const info = (await reference.referenceSymbol(page.symbols[0]))?.info
		if (info?.since) assert.equal(page.since, info.since, `${page.file}: since must be the @since of ${info.name}`)
		// Renders: the generated types, the related links and the guide sections it names.
		const rendered = await reference.referencePage(page.slug)
		assert.ok(rendered?.body.includes('class="type-block"'), `${page.file}: the "Tipo" section is empty`)
		for (const [, href] of rendered.body.matchAll(/href="([^"]+)"/g)) {
			// A guide resolved from the page's folder instead of the repository root.
			assert.doesNotMatch(href, /docs\/reference\/[\w-]+\/docs\//, `${page.file}: the link ${href} should be a page of the site`)
		}
	}
})

test('every page has the sections of the template, in order', async () => {
	const written = reference.pageSections.filter((section) => !('generated' in section && section.generated))
	for (const { page } of await pagesWithEntries()) {
		const { intro, sections } = outline(page.body)
		assert.ok(intro.trim(), `${page.file}: the page starts with its description, before "## Uso"`)
		const titles = sections.map((section) => section.title)
		assertSectionOrder(titles, written, page.file)
		const mistakes = sections.find((section) => section.title === 'Errores comunes')
		assert.ok(mistakes.subsections.length, `${page.file}: "Errores comunes" needs at least one ### mistake`)
		for (const mistake of mistakes.subsections) {
			const verdicts = mistake.fences.map((info) => info.split(/\s+/).slice(1))
			assert.ok(
				verdicts.some((words) => words.includes('bad')),
				`${page.file}: "${mistake.title}" needs a \`\`\` bad block with the incorrect code`,
			)
			assert.ok(
				verdicts.some((words) => words.includes('good')),
				`${page.file}: "${mistake.title}" needs a \`\`\` good block with the correct code`,
			)
		}
		const examples = sections.find((section) => section.title === 'Ejemplos')
		assert.ok(examples.fences.length, `${page.file}: "Ejemplos" needs code`)
	}
})

test('topic sections cannot hide missing, repeated or reordered template sections', () => {
	const required = reference.pageSections.filter((section) => !('generated' in section && section.generated))
	const titles = required.map((section) => section.titles[0])
	assert.doesNotThrow(() => assertSectionOrder([...titles.slice(0, 3), 'Por prop y evento', ...titles.slice(3)], required, 'example.md'))
	assert.throws(() => assertSectionOrder([...titles.slice(0, 2), 'Por prop y evento', ...titles.slice(3)], required, 'example.md'), /duplicated or out of order/)
	assert.throws(() => assertSectionOrder(titles.slice(0, -1), required, 'example.md'), /sections must include/)
	assert.throws(() => assertSectionOrder([...titles.slice(0, 3), titles[1], ...titles.slice(3)], required, 'example.md'), /duplicated or out of order/)
	assert.throws(() => assertSectionOrder([titles[0], 'Por prop y evento', titles[2], titles[1], ...titles.slice(3)], required, 'example.md'), /duplicated or out of order/)
	assert.throws(() => assertSectionOrder([titles[0], 'Tipo', ...titles.slice(1)], required, 'example.md'), /generated section/)
	assert.throws(() => assertSectionOrder([...titles.slice(0, 3), 'Por prop y evento', 'Por prop y evento', ...titles.slice(3)], required, 'example.md'), /duplicated or out of order/)
})

test('fallback links and related guide sections exist', async () => {
	const anchors = async (href) => {
		const [path, anchor] = href.split('#')
		const entry = catalog.catalog.find((candidate) => candidate.href === path)
		assert.ok(entry, `${href} is not a page of the guides`)
		return !anchor || (await markdown.documentHeadings(entry.source)).has(decodeURIComponent(anchor))
	}
	for (const group of taxonomyModule.taxonomy()) {
		for (const entry of group.entries) if (entry.fallback) assert.ok(await anchors(entry.fallback), `${entry.name}: fallback ${entry.fallback} is not a heading of its guide`)
	}
	for (const { page } of await pagesWithEntries()) {
		for (const item of page.related) {
			const guide = /^([\w./-]+\.md)(?:#(.+))?$/.exec(item)
			if (guide?.[2]) assert.ok((await markdown.documentHeadings(guide[1])).has(guide[2]), `${page.file}: related ${item} is not a heading`)
		}
	}
})

// The examples are files of a Framework app: they use these names without importing them, as an
// application does, because Meeko auto-imports them (packages/meeko/src/autoimports/registry.ts).
const frameworkAutoImports = {
	'@meekojs/meeko/server': ['defineApiRoute', 'defineRpc', 'defineServerMiddleware', 'defineSocketChannel', 'defineServerRuntime', 'ApiError'],
	'@meekojs/meeko/framework': ['defer', 'defineServerRouteMiddleware', 'ClientError', 'isClientError'],
}
const autoImportedClasses = new Set(['ApiError', 'ClientError'])

test('the names the examples use without importing them are auto-imported', async () => {
	const names = await reference.autoImportNames()
	for (const name of Object.values(frameworkAutoImports).flat()) assert.ok(names.has(name), `${name} is no longer auto-imported: remove it from frameworkAutoImports`)
})

test('the ts examples of the pages compile against @meekojs/meeko', async () => {
	const ts = require('@typescript/typescript6')
	const declarations = Object.entries(frameworkAutoImports).flatMap(([specifier, names]) => names.flatMap((name) => [`\tconst ${name}: typeof import('${specifier}').${name}`, ...(autoImportedClasses.has(name) ? [`\ttype ${name} = import('${specifier}').${name}`] : [])]))
	const files = new Map([[join(site, '.reference-examples', 'autoimports.d.ts').replaceAll('\\', '/'), `declare global {\n${declarations.join('\n')}\n}\nexport {}\n`]])
	for (const { page } of await pagesWithEntries()) {
		const lines = page.body.split('\n')
		let fence = null
		let code = []
		let start = 0
		for (const [index, line] of lines.entries()) {
			if (!fence) {
				const marker = /^(`{3,})(\S*)(.*)$/.exec(line)
				if (marker) {
					const words = marker[3].trim().split(/\s+/)
					const previous = lines
						.slice(0, index)
						.reverse()
						.find((candidate) => candidate.trim())
					fence = { marker: marker[1], check: /^(?:ts|typescript)$/.test(marker[2]) && !words.includes('bad') && previous?.trim() !== '<!-- no-check -->' }
					code = []
					start = index + 1
				}
				continue
			}
			if (line.startsWith(fence.marker) && !line.slice(fence.marker.length).trim()) {
				if (fence.check) files.set(join(site, '.reference-examples', `${page.slug}-${start + 1}.ts`).replaceAll('\\', '/'), `${code.join('\n')}\nexport {};\n`)
				fence = null
				continue
			}
			code.push(line)
		}
	}
	if (files.size === 1) return
	const options = {
		target: ts.ScriptTarget.ES2022,
		module: ts.ModuleKind.ESNext,
		moduleResolution: ts.ModuleResolutionKind.Bundler,
		lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
		types: ['node'],
		strict: true,
		noUncheckedIndexedAccess: true,
		exactOptionalPropertyTypes: true,
		skipLibCheck: true,
		noEmit: true,
	}
	const host = ts.createCompilerHost(options)
	const known = (file) => files.has(file.replaceAll('\\', '/'))
	const { fileExists, readFile, getSourceFile } = host
	host.fileExists = (file) => known(file) || fileExists.call(host, file)
	host.readFile = (file) => files.get(file.replaceAll('\\', '/')) ?? readFile.call(host, file)
	host.getSourceFile = (file, language, ...rest) => (known(file) ? ts.createSourceFile(file, files.get(file.replaceAll('\\', '/')), language, true) : getSourceFile.call(host, file, language, ...rest))
	const program = ts.createProgram([...files.keys()], options, host)
	const problems = ts
		.getPreEmitDiagnostics(program)
		.filter((diagnostic) => diagnostic.file && known(diagnostic.file.fileName))
		.map((diagnostic) => {
			const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0)
			const [slug, at] = diagnostic.file.fileName
				.split('/')
				.pop()
				.replace(/\.ts$/, '')
				.split(/-(?=\d+$)/)
			return `${slug}.md, block at line ${Number(at)} + ${line}: TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`
		})
	assert.deepEqual(problems, [], 'ts examples that do not compile: fix them or mark them <!-- no-check -->')
})
