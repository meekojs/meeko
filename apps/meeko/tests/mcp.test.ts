// The tools of the public MCP server against a temporary schema with one snapshot: what an agent
// finds and reads, and what it never sees. Skipped without DATABASE_URL.
import type { Database } from 'meeko-docs-content/db'

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'

import { type ContentModules, moduleLoader } from '../scripts/content.ts'

const site = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (!process.env.DATABASE_URL && existsSync(join(site, '.env'))) process.loadEnvFile(join(site, '.env'))
/** Empty without a database: the tests are then skipped. */
const url = process.env.DATABASE_URL ?? ''

const page = (slug: string, body: string) => `\n---\n\n<!-- https://meekojs.com/en/docs/${slug} -->\n\n${body}\n`
const longBody = `# Long\n\n${'A line of the page.\n'.repeat(3000)}\n## Last\n\nThe end.`

describe('the tools of the MCP server', { skip: url ? false : 'DATABASE_URL is not set', timeout: 120_000 }, () => {
	const schema = `site_mcp_${process.pid}_${randomBytes(4).toString('hex')}`
	let vite: ViteDevServer | undefined
	let admin: Database
	let content: ContentModules['meeko-docs-content/db']
	let mcp: ContentModules['/server/content/mcp.ts']

	/** Runs a tool with its arguments validated, as the server does. */
	async function call(name: keyof ContentModules['/server/content/mcp.ts']['mcpTools'], args: Record<string, unknown>): Promise<string> {
		const tool = mcp.mcpTools[name]
		assert.ok(tool.input)
		const checked = await tool.input['~standard'].validate(args)
		assert.equal(checked.issues, undefined)
		// The server also gives the subject and the context of the request, which these tools do not read.
		const handler = tool.handler as (args: { readonly input: unknown }) => unknown
		const result = await handler({ input: 'value' in checked ? checked.value : undefined })
		assert.ok(typeof result === 'string')
		return result
	}

	before(async () => {
		// Vite would otherwise read `tsconfig.json`, whose references only exist after `meeko check` or a build.
		vite = await createServer({ root: site, tsconfig: '../../packages/docs-content/tsconfig.json', configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, ssr: { external: ['@meekojs/meeko', '@meekojs/meeko/server'] } })
		const load = moduleLoader(vite)
		content = await load('meeko-docs-content/db')
		admin = content.createDatabase({ connectionString: url })
		await admin.query(`CREATE SCHEMA ${schema}`)
		// The shared pool of the site, which the tools use, opens on the temporary schema.
		const target = new URL(url)
		target.searchParams.set('options', `-c search_path=${schema}`)
		process.env.DATABASE_URL = target.href
		const db = content.database()
		await content.migrate(db)
		const guide = (slug: string, title: string) => ({ path: `/docs/${slug}`, locale: 'en' as const, payload: { doc: { title, html: `<p>${title} text</p>` }, toc: [] } })
		const symbol = (slug: string, name: string, html: string, locale: 'en' | 'es' = 'en') => ({ path: `/docs/reference/${slug}`, locale, payload: { written: { title: name, body: html } } })
		const reference = [
			symbol('useform', 'useForm', '<p>Controls a form of <code>Form&lt;Values&gt;</code>: after <code>&lt;!-- app/pages/new.meeko</code>, <code>validateOn</code> says when.</p>'),
			symbol('usefield', 'useField', '<p>One field of useForm, useForm and useForm, with its validateOn, validateOn and validateOn.</p>'),
			symbol('definetask', 'defineTask', '<p>Declares a scheduled task with a cron expression.</p>'),
			symbol('session', 'session', '<p>Conectar con Postgres para guardar la sesión.</p>', 'es'),
		]
		await content.publishSnapshot([guide('forms', 'Forms'), guide('secret', 'Secret'), ...reference, { path: '/llms-full.txt', locale: 'en', payload: { text: `# Meeko\n${page('forms', '# Forms\n\nForms text.')}${page('secret', '# Secret')}${page('long', longBody)}` } }], { db })
		await content.saveModerationRule(db, { site: 'site', path: '/docs/secret', locale: 'en', action: 'hide', author: 'test' })
		mcp = await load('/server/content/mcp.ts')
	})

	after(async () => {
		await content?.closePool()
		await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
		await admin?.end()
		process.env.DATABASE_URL = url
		await vite?.close()
	})

	test('a search names pages that read_doc reads', async () => {
		const found = JSON.parse(await call('search_docs', { query: 'Forms' }))
		assert.equal(found.pages[0].path, '/en/docs/forms')
		assert.match(await call('read_doc', { path: found.pages[0].path }), /Forms text\./)
	})

	// What people write, and the page that answers it.
	const searches: [title: string, query: string, expected: string, note?: RegExp][] = [
		['a symbol', 'defineTask', '/en/docs/reference/definetask'],
		['a symbol with one of its options', 'useForm validateOn', '/en/docs/reference/useform'],
		['a word after the code of a comment', 'controls validateOn', '/en/docs/reference/useform'],
		['a subject', 'cron', '/en/docs/reference/definetask'],
		['a name with a typo', 'usefrom', '/en/docs/reference/useform', /No page has every word/],
		['a question with words that no page has', 'scheduled kubernetes', '/en/docs/reference/definetask', /No page has every word/],
		['a query in the other language', 'conectar postgres', '/docs/reference/session', /are in "es"/],
	]
	for (const [title, query, expected, note] of searches) {
		test(`a search with ${title} finds its page first`, async () => {
			const found = JSON.parse(await call('search_docs', { query }))
			assert.equal(found.pages[0]?.path, expected)
			if (note) assert.match(found.note, note)
		})
	}

	test('a search with nothing to show says so and is counted', async () => {
		const found = JSON.parse(await call('search_docs', { query: 'zzqqxx' }))
		assert.deepEqual(found.pages, [])
		assert.match(found.note, /Nothing found/)
		// The metric is stored without making the agent wait for it.
		const stored = async () => (await content.database().query("SELECT results FROM docs_searches WHERE query = 'zzqqxx'")).rows
		for (const limit = Date.now() + 5000; !(await stored()).length && Date.now() < limit;) await new Promise((done) => setTimeout(done, 20))
		assert.deepEqual(await stored(), [{ results: 0 }])
	})

	test('a component of the catalog comes first among the guides', async () => {
		for (const query of ['UIModal', 'modal']) assert.deepEqual(Object.values(JSON.parse(await call('search_docs', { query })).guides[0]).slice(0, 2), ['ui-components', 'UIModal'])
	})

	test('a page that the site hides does not exist', async () => {
		assert.deepEqual(JSON.parse(await call('search_docs', { query: 'Secret' })).pages, [])
		await assert.rejects(call('read_doc', { path: '/en/docs/secret' }), { code: 'PAGE_NOT_FOUND' })
	})

	test('a long page comes in parts, and one section whole', async () => {
		const first = await call('read_doc', { path: '/en/docs/long' })
		const offset = Number(/continue with offset (\d+)/.exec(first)?.[1])
		assert.ok(offset > 0 && first.length < longBody.length)
		assert.doesNotMatch(await call('read_doc', { path: '/en/docs/long', offset }), /^# Long/m)
		assert.match(await call('read_doc', { path: '/en/docs/long', section: 'Last' }), /## Last\n\nThe end\.$/)
	})

	test('the catalog gives one component, with a warning when the project has another version', async () => {
		const text = await call('read_guide', { name: 'ui-components', section: 'UIModal', version: '^1.15.2' })
		assert.match(text, /The project uses \^1\.15\.2/)
		assert.match(text, /\n- `UIModal`[^\n]*$/)
	})

	test('the JSON Schema of each tool declares the fields that its input accepts', () => {
		for (const { input } of Object.values(mcp.mcpTools)) {
			assert.ok(input && 'entries' in input && typeof input.entries === 'object' && input.entries)
			const schema = mcp.mcpJsonSchema(input)
			assert.ok('properties' in schema && typeof schema.properties === 'object' && schema.properties)
			assert.deepEqual(Object.keys(schema.properties).sort(), Object.keys(input.entries).sort())
		}
	})
})
