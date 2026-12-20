// The MCP server of the dashboard over the official client of @modelcontextprotocol/sdk and an
// in-process fetch: which tools it has, who may call it and how a publication starts. The worker is
// fake; the last test runs the real one. What the requests do is tested in meeko-docs-content.
import type { RemoteReply, RemoteRequest } from 'meeko-docs-content/agent/remote'

import { writingGuides } from 'meeko-docs-content/agent/remote'
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { DocsRunner } from '../server/dashboard/docs-mcp'
import type { JobRequest, JobRunner } from '../server/dashboard/jobs'
import type { Dashboard } from '../server/dashboard/services'
import type { IsolatedDatabase } from './support/database'

import route from '../server/api/mcp.post'
import { docsAuthor } from '../server/dashboard/docs-mcp'
import { createDashboard } from '../server/dashboard/services'
import { docsGuides } from '../shared/schemas/docs-mcp'
import { createIsolatedDatabase, databaseUrl, fixtureSources, insertDocuments, skipWithoutDatabase } from './support/database'
import { serveMcp, testToken, testUser, textOf } from './support/mcp'

const change = { file: 'docs/doctor.md', note: 'Corrige el texto', edits: [{ old_text: 'uno', new_text: 'dos' }] }

const serve = (dashboard: Dashboard) => serveMcp(route, '/api/mcp', dashboard)
/** A dashboard for what never reaches the database or the worker. */
const idle = {} as Dashboard

test('the guides of the schema are the ones of the package', () => {
	assert.deepEqual(docsGuides, writingGuides)
})

test('one server has the tools of the errors and of the documentation, and five of them write', async () => {
	const { tools } = await serve(idle).withClient((client) => client.listTools())

	const writing = tools.filter((tool) => !tool.annotations?.readOnlyHint).map((tool) => tool.name)
	assert.deepEqual(writing.sort(), ['discard_draft', 'publish_changes', 'publish_site', 'save_drafts', 'set_error_status'])
	assert.ok(['list_errors', 'get_performance', 'read_document', 'check_changes'].every((name) => tools.some((tool) => tool.name === name)))
})

test('a request without its token or from a web page is refused', async () => {
	const post = async (headers: Record<string, string>) => (await serve(idle).listTools(headers)).status

	assert.deepEqual([await post({}), await post({ authorization: 'Bearer other' }), await post({ authorization: `Bearer ${testToken}`, origin: 'https://evil.example' })], [401, 401, 403])
})

describe('tools of the documentation of the MCP server', { skip: skipWithoutDatabase, timeout: 240_000 }, () => {
	let isolated: IsolatedDatabase
	before(async () => {
		isolated = await createIsolatedDatabase('dash_docs_mcp')
		await insertDocuments(isolated.db, ...fixtureSources())
	})
	after(() => isolated?.drop())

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

	test('what is published is signed by the administrator and starts the publication of the site', async () => {
		const { dashboard, requests, started } = fakeDashboard({ needsPublication: true })

		const result = await serve(dashboard).withClient((client) => client.callTool({ name: 'publish_changes', arguments: { changes: [change] } }))

		const author = docsAuthor(testUser)
		assert.deepEqual(requests, [{ kind: 'publish', changes: [change], author }])
		assert.deepEqual(started, [{ kind: 'publish', publishedBy: author, note: 'Documentation MCP' }])
		assert.match(textOf(result), /publication_status/)
	})

	test('nothing is published while the site is being published', async () => {
		const { dashboard, requests } = fakeDashboard({}, true)

		const result = await serve(dashboard).withClient((client) => client.callTool({ name: 'publish_changes', arguments: { changes: [change] } }))

		assert.deepEqual([result.isError, textOf(result), requests.length], [true, 'JOB_RUNNING', 0])
	})

	test('the real worker reads a document and checks a change of it', async () => {
		const dashboard = createDashboard({ DATABASE_URL: databaseUrl, DASHBOARD_DATABASE_SCHEMA: isolated.schema })
		try {
			const [document, check] = await serve(dashboard).withClient(async (client) => {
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
