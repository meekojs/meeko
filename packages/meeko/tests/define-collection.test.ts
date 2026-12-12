import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import type { CollectionOptions, Schema } from '../src/framework-server.ts'

import { ApiError, defineCollection } from '../src/framework-server.ts'
import { buildProject } from '../src/framework/project.ts'
import { writeStaticApp } from './helpers/static-app.ts'
import { tempProject } from './helpers/temp-project.ts'

interface Guide {
	title: string
	updated?: string
}

/** A Standard Schema that wants a `title` of at most 20 characters. */
const guideSchema: Schema<unknown, Guide> = {
	'~standard': {
		version: 1,
		validate(value) {
			const title = (value as Partial<Guide> | undefined)?.title
			if (typeof title !== 'string') return { issues: [{ path: ['title'], message: 'expected a text' }] }
			return title.length > 20 ? { issues: [{ path: ['title'], message: 'at most 20 characters' }] } : { value: value as Guide }
		},
	},
}

const markdown = (title: string, updated = '2026-10-01') => `---\ntitle: ${title}\nupdated: ${updated}\n---\n\n# ${title}\n`

function guides(files: Record<string, unknown>, options: Partial<CollectionOptions<typeof guideSchema, 'es' | 'en'>> = {}) {
	return defineCollection({ dir: './guides', files, schema: guideSchema, locales: ['es', 'en'], route: '/guides/[slug]', lastmod: ({ data }) => data.updated, ...options })
}

test('a collection reads Markdown and modules by language, in folders or by the ending of the name', async () => {
	let loads = 0
	const collection = guides({
		'./guides/es/start.md': markdown('Inicio'),
		'./guides/en/start.md': async () => (loads++, markdown('Start')),
		'./guides/about.es.ts': { title: 'Acerca de' },
		'./guides/about.en.ts': async () => ({ title: 'About' }),
	})
	assert.equal(loads, 0, 'nothing loads until it is used')
	assert.deepEqual(
		(await collection.list('en')).map(({ slug, data }) => [slug, data.title]),
		[
			['about', 'About'],
			['start', 'Start'],
		],
	)
	assert.equal((await collection.list()).length, 4)
	assert.deepEqual(await collection.get('start', 'en'), { slug: 'start', locale: 'en', file: './guides/en/start.md', data: { title: 'Start', updated: '2026-10-01' }, body: '# Start\n' })
	assert.equal((await collection.get('start')).data.title, 'Inicio', 'the first language is the default one')
	assert.equal(loads, 1)
})

test('an unknown slug or language is a 404 in get and undefined in find', async () => {
	const collection = guides({ './guides/es/start.md': markdown('Inicio'), './guides/en/start.md': markdown('Start') })
	for (const [slug, locale] of [['missing'], ['start', 'fr'], ['constructor'], ['__proto__', '__proto__']] as const) {
		assert.equal(await collection.find(slug, locale), undefined)
		await assert.rejects(collection.get(slug, locale), (error: unknown) => error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND')
	}
	assert.deepEqual(await collection.list('fr'), [])
})

test('the pages of a route give its params and the date of their newest version', async () => {
	const files = { './guides/es/start.md': markdown('Inicio', '2026-09-01'), './guides/en/start.md': markdown('Start', '2026-10-05') }
	const shared = guides(files)
	assert.deepEqual(await shared.prerenderEntries(), [{ slug: 'start' }])
	assert.deepEqual(await shared.sitemapEntries(), [{ params: { slug: 'start' }, lastmod: '2026-10-05' }])

	const localized = guides(files, { route: '/[locale]/guides/[slug]' })
	assert.deepEqual(await localized.sitemapEntries(), [
		{ params: { locale: 'es', slug: 'start' }, lastmod: '2026-09-01' },
		{ params: { locale: 'en', slug: 'start' }, lastmod: '2026-10-05' },
	])

	const single = defineCollection({ dir: './guides', files: { './guides/api/routes.md': markdown('Routes') }, schema: guideSchema, route: '/docs/[...path]' })
	assert.deepEqual(await single.prerenderEntries(), [{ path: 'api/routes' }])
	assert.equal((await single.get('api/routes')).locale, '')
})

test('the error of an invalid collection names every file with its field or line', async () => {
	const collection = guides({
		'./guides/es/a.md': markdown('Un título demasiado largo'),
		'./guides/en/a.md': '---\nupdated: 2026-10-01\n---\n',
		'./guides/es/b.md': '---\ntitle: b\nseo: { title: b }\n---\n',
		'./guides/en/b/c.md': markdown('c'),
		'./guides/d.md': markdown('d'),
		'./other/es/e.md': markdown('e'),
	})
	const expected = [
		'  - ./guides/d.md: the file has no language: put it in a folder (es/) or name it with its ending (.es), one of es, en',
		'  - ./guides/en/a.md: title: expected a text',
		'  - ./guides/en/b/c.md: the slug b/c has folders: the route /guides/[slug] needs a parameter such as [...path]',
		'  - ./guides/es/a.md: title: at most 20 characters',
		'  - ./guides/es/b.md: line 3: cannot read { title: b }: put the text in quotes; nested objects and multiline text are not supported',
		'  - ./other/es/e.md: the file is not in ./guides/; write dir as in the pattern of import.meta.glob',
	]
	await assert.rejects(collection.list(), { message: `The collection ./guides/ is not valid:\n${expected.join('\n')}` })
})

test('every entry exists in every language, unless the collection is partial', async () => {
	const files = { './guides/es/start.md': markdown('Inicio'), './guides/en/start.md': markdown('Start'), './guides/es/new.md': markdown('Nuevo') }
	await assert.rejects(guides(files).prerenderEntries(), /\.\/guides\/es\/new\.md: new is missing in en/)
	const partial = guides(files, { partial: true })
	assert.equal((await partial.get('new')).data.title, 'Nuevo')
	assert.deepEqual(await partial.prerenderEntries(), [{ slug: 'start' }], 'one URL for both languages needs both')
	await assert.rejects(guides({ ...files, './guides/new.es.md': markdown('Otro') }, { partial: true }).list(), /repeats/)
})

test('the front matter reads scalars and lists, and fails instead of guessing', async () => {
	const anySchema: Schema<unknown, unknown> = { '~standard': { version: 1, validate: (value) => ({ value }) } }
	const read = (frontMatter: string) => defineCollection({ dir: 'c', files: { 'c/a.md': `\uFEFF---\r\n${frontMatter.replaceAll('\n', '\r\n')}\r\n---\r\nText\r\n---\r\n` }, schema: anySchema, route: '/[slug]' }).get('a')
	const entry = await read(`title: "Meeko: \\"hi\\"" # comment\nname: 'it''s'\nurl: https://example.com/#top\norder: 3\nratio: -1.5\nversion: 1.0.2\ndraft: false\nempty:\n# comment\ntags: [a, "b, c", 2]\nsteps:\n  - one\n  - "two"\n__proto__: x`)
	assert.deepEqual(Object.entries(entry.data as object), [
		['title', 'Meeko: "hi"'],
		['name', "it's"],
		['url', 'https://example.com/#top'],
		['order', 3],
		['ratio', -1.5],
		['version', '1.0.2'],
		['draft', false],
		['empty', null],
		['tags', ['a', 'b, c', 2]],
		['steps', ['one', 'two']],
		['__proto__', 'x'],
	])
	assert.equal(entry.body, 'Text\n---\n')
	for (const [frontMatter, message] of [
		['title: Meeko: the guide', /line 2: cannot read Meeko: the guide/],
		['a: 1\n  b: 2', /line 3: expected "key: value"/],
		['a: 1\na: 2', /line 3: a is repeated/],
		['a: |', /line 2: cannot read \|/],
		['a: [1, 2', /line 2: the list is not closed/],
		["a: [l'un, l'autre, d'un]", /line 2: cannot read the list/],
		['a: "x" y', /line 2: cannot read/],
	] as const) {
		await assert.rejects(read(frontMatter), message, frontMatter)
	}
})

test('defineCollection rejects a route without one slug and repeated languages', () => {
	for (const route of ['/guides', 'guides/[slug]', '/[section]/[slug]', '/[locale]/guides']) assert.throws(() => guides({}, { route }), /route must be a path with one parameter/, route)
	assert.throws(() => guides({}, { locales: [] }), /locales/)
	assert.throws(() => guides({}, { locales: ['es', 'es'] }), /locales/)
})

test('meeko build prerenders a collection with its sitemap, and its content stays out of the browser bundle', { timeout: 360_000 }, async (t) => {
	const root = await tempProject(t, 'collection-build')
	await writeStaticApp(root, '{ site: "https://example.com", sitemap: true }')
	const files: Record<string, string> = {
		'server/content/schema.ts': 'export const schema = { "~standard": { version: 1 as const, validate: (value: unknown) => ({ value: value as { title: string; updated: string } }) } };\n',
		'server/content/guides.ts': [
			'import { defineCollection } from "@meekojs/meeko/server";',
			'import { schema } from "./schema";',
			'',
			'export const guides = defineCollection({',
			'  dir: "./guides",',
			'  files: { ...import.meta.glob("./guides/**/*.md", { query: "?raw", import: "default" }), ...import.meta.glob("./guides/**/*.ts", { import: "default" }) },',
			'  schema, locales: ["es", "en"], route: "/guides/[slug]", lastmod: ({ data }) => data.updated,',
			'});',
			'',
		].join('\n'),
		'server/content/guides/es/start.md': '---\ntitle: Inicio\nupdated: 2026-10-01\n---\n\nTexto completo de la guia.\n',
		'server/content/guides/en/start.md': '---\ntitle: Start\nupdated: 2026-10-02\n---\n\nWhole text of the guide.\n',
		'server/content/guides/es/code.ts': 'export default { title: "Codigo", updated: "2026-10-03" };\n',
		'server/content/guides/en/code.ts': 'export default { title: "Code", updated: "2026-10-03" };\n',
		'app/pages/guides/[slug].meeko': [
			'<script server lang="ts">',
			'import { definePage } from "@meekojs/meeko/framework";',
			'import { guides } from "../../../server/content/guides";',
			'',
			'export const route = definePage({',
			'  render: "prerender",',
			'  prerenderEntries: guides.prerenderEntries,',
			'  sitemapEntries: guides.sitemapEntries,',
			'  load: async ({ params }) => ({ title: (await guides.get(params.slug!)).data.title }),',
			'});',
			'</script>',
			'<script lang="ts">',
			'const props = defineProps<{ data: { title: string } }>();',
			'</script>',
			'<template><h1>{props.data.title}</h1></template>',
			'',
		].join('\n'),
	}
	for (const [file, contents] of Object.entries(files)) {
		const path = join(root, ...file.split('/'))
		await mkdir(dirname(path), { recursive: true })
		await writeFile(path, contents)
	}
	const { output } = await buildProject(root, { adapter: 'node' })
	const client = join(output, 'client')
	const sitemap = await readFile(join(client, 'sitemap.xml'), 'utf8')
	assert.match(sitemap, /<loc>https:\/\/example\.com\/guides\/start<\/loc><lastmod>2026-10-02<\/lastmod>/)
	assert.match(sitemap, /<loc>https:\/\/example\.com\/guides\/code<\/loc><lastmod>2026-10-03<\/lastmod>/)
	const scripts = (await readdir(client, { recursive: true })).filter((file) => file.endsWith('.js'))
	assert.ok(scripts.length)
	for (const file of scripts) assert.doesNotMatch(await readFile(join(client, file), 'utf8'), /Texto completo|Whole text|Codigo/, file)
})
