// The documentation MCP server over the official client of @modelcontextprotocol/sdk and an in-process
// fetch: who may call it, which tools each key has and how a publication starts. The worker is fake;
// the last test runs the real one. What the requests do is tested in meeko-docs-content.
import type { StoredApiKeySubject } from '@meekojs/meeko/server'
import type { RemoteReply, RemoteRequest } from 'meeko-docs-content/agent/remote'

import { createApiKey, createRequestContext, dispatchApiRoute, MemorySessionStore, SessionManager } from '@meekojs/meeko/server'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { writingGuides } from 'meeko-docs-content/agent/remote'
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { DocsRunner } from '../server/dashboard/docs-mcp'
import type { JobRequest, JobRunner } from '../server/dashboard/jobs'
import type { Dashboard } from '../server/dashboard/services'
import type { IsolatedDatabase } from './support/database'

import route from '../server/api/docs/mcp.post'
import { docsAuthor, docsKeyPrefix, docsKeys, docsLevels } from '../server/dashboard/docs-mcp'
import { createDashboard } from '../server/dashboard/services'
import { docsGuides } from '../shared/schemas/docs-mcp'
import { createIsolatedDatabase, databaseUrl, fixtureSources, insertDocuments, skipWithoutDatabase } from './support/database'

const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
const change = { file: 'docs/doctor.md', note: 'Corrige el texto', edits: [{ old_text: 'uno', new_text: 'dos' }] }

test('the guides of the schema are the ones of the package', () => {
	assert.deepEqual(docsGuides, writingGuides)
})

describe('documentation MCP server', { skip: skipWithoutDatabase, timeout: 240_000 }, () => {
	let isolated: IsolatedDatabase
	before(async () => {
		isolated = await createIsolatedDatabase('dash_docs_mcp')
		await insertDocuments(isolated.db, ...fixtureSources())
	})
	after(() => isolated?.drop())

	const keyFor = async (level: keyof typeof docsLevels, client = level as string) => (await createApiKey(docsKeys(isolated.db), { client, prefix: docsKeyPrefix, permissions: docsLevels[level] })).key

	/** A dashboard whose worker gives `reply` and whose jobs only take note; `busy` while a publication runs. */
	function fakeDashboard(reply: Partial<RemoteReply> = {}, busy = false) {
		const requests: RemoteRequest[] = []
		const started: JobRequest[] = []
		const docs = {
			send: async ({ request }: { request: RemoteRequest }) => {
				requests.push(request)
				return { content: 'ok', isError: false, needsPublication: false, ...reply }
			},
		} as unknown as DocsRunner
		const jobs = { status: () => ({ content: busy ? { status: 'running' } : null }), start: (job: JobRequest) => void started.push(job) } as unknown as JobRunner
		return { dashboard: { database: () => isolated.db, docs, jobs } as unknown as Dashboard, requests, started }
	}

	const fetchFrom = (dashboard: Dashboard): typeof fetch =>
		(async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			return request.method === 'POST' ? dispatchApiRoute(route, createRequestContext(request, { dashboard } as never, await sessions.load(request)), sessions as never) : new Response(null, { status: 405 })
		}) as typeof fetch

	/** Runs `task` with a client connected with `key`. */
	async function withClient<T>(dashboard: Dashboard, key: string, task: (client: Client) => Promise<T>): Promise<T> {
		const client = new Client({ name: 'test', version: '1.0.0' })
		await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1/api/docs/mcp'), { fetch: fetchFrom(dashboard), requestInit: { headers: { authorization: `Bearer ${key}` } } }) as never)
		try {
			return await task(client)
		} finally {
			await client.close()
		}
	}

	const textOf = (result: unknown) => (result as { content: [{ text: string }] }).content[0].text

	for (const { level, writes } of [
		{ level: 'read', writes: [] },
		{ level: 'propose', writes: ['discard_draft', 'save_drafts'] },
		{ level: 'publish', writes: ['discard_draft', 'publish_changes', 'publish_site', 'save_drafts'] },
	] as const) {
		test(`a key to ${level} has ${writes.length} tools that write`, async () => {
			const { tools } = await withClient(fakeDashboard().dashboard, await keyFor(level), (client) => client.listTools())

			const writing = tools.filter((tool) => !tool.annotations?.readOnlyHint).map((tool) => tool.name)
			assert.deepEqual(writing.sort(), writes)
			assert.ok(tools.some((tool) => tool.name === 'check_changes'))
		})
	}

	test('a key cannot call a tool it does not have', async () => {
		const { dashboard, requests } = fakeDashboard()

		await withClient(dashboard, await keyFor('propose'), (client) => assert.rejects(client.callTool({ name: 'publish_changes', arguments: { changes: [change] } }), /Unknown tool/))

		assert.deepEqual(requests, [])
	})

	test('a request without a key, with a revoked one or from a web page is refused', async () => {
		const { dashboard } = fakeDashboard()
		const { key, record } = await createApiKey(docsKeys(isolated.db), { client: 'old', permissions: docsLevels.publish })
		await docsKeys(isolated.db).revoke(record.id)
		const valid = await keyFor('read')
		const post = async (headers: Record<string, string>) => (await fetchFrom(dashboard)('http://127.0.0.1/api/docs/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })).status

		assert.deepEqual([await post({}), await post({ authorization: `Bearer ${key}` }), await post({ authorization: `Bearer ${valid}`, origin: 'https://evil.example' })], [401, 401, 403])
	})

	test('what is published is signed by the key and starts the publication of the site', async () => {
		const { dashboard, requests, started } = fakeDashboard({ needsPublication: true })

		const result = await withClient(dashboard, await keyFor('publish', 'laptop'), (client) => client.callTool({ name: 'publish_changes', arguments: { changes: [change] } }))

		const author = docsAuthor({ client: 'laptop' } as StoredApiKeySubject)
		assert.deepEqual(requests, [{ kind: 'publish', changes: [change], author }])
		assert.deepEqual(started, [{ kind: 'publish', publishedBy: author, note: 'Documentation MCP' }])
		assert.match(textOf(result), /publication_status/)
	})

	test('nothing is published while the site is being published', async () => {
		const { dashboard, requests } = fakeDashboard({}, true)

		const result = await withClient(dashboard, await keyFor('publish'), (client) => client.callTool({ name: 'publish_changes', arguments: { changes: [change] } }))

		assert.deepEqual([result.isError, textOf(result), requests.length], [true, 'JOB_RUNNING', 0])
	})

	test('the real worker reads a document and checks a change of it', async () => {
		const dashboard = createDashboard({ DATABASE_URL: databaseUrl, DASHBOARD_DATABASE_SCHEMA: isolated.schema })
		try {
			const [document, check] = await withClient(dashboard, await keyFor('read'), async (client) => {
				const read = textOf(await client.callTool({ name: 'read_document', arguments: { file: 'docs/doctor.md' } }))
				const title = /^\s*1\t(.+)$/m.exec(read)![1]!
				return [read, textOf(await client.callTool({ name: 'check_changes', arguments: { changes: [{ ...change, edits: [{ old_text: title, new_text: `${title} nuevo` }] }] } }))]
			})

			assert.match(document!, /^base_hash: [0-9a-f]{64}$/m)
			assert.match(check!, /^docs\/doctor\.md: passes; source-hash/)
		} finally {
			await dashboard.close()
		}
	})
})
