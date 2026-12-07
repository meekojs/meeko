// The MCP server for Claude Code: the official client of @modelcontextprotocol/sdk talks to
// `handleMcp` through an in-process fetch, so the protocol is real and nothing listens on a port. The
// tools that read the database run against a temporary schema (skipped without DATABASE_URL).
import type { Queryable } from 'meeko-docs-content/db'

import { ApiError } from '@meekojs/meeko/server'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createDatabase, createMonitoringProject, migrate, recordErrorReports } from 'meeko-docs-content/db'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { handleMcp, mcpTokenDigest, untrustedNotice } from '../server/dashboard/mcp'

const app = fileURLToPath(new URL('../', import.meta.url))
if (!process.env.DATABASE_URL && existsSync(join(app, '.env'))) process.loadEnvFile(join(app, '.env'))
const url = process.env.DATABASE_URL

const token = randomBytes(32).toString('base64url')
const expected = mcpTokenDigest({ DASHBOARD_MCP_TOKEN: token })
/** A database that no test without DATABASE_URL may reach. */
const noDatabase = (): Queryable => ({ query: () => Promise.reject(new Error('no database in this test')) }) as unknown as Queryable

/** `handleMcp` as a fetch, with its ApiError as the JSON answer Meeko would send. */
function mcpFetch(database: () => Queryable, digest: Buffer | undefined): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		try {
			return await handleMcp(new Request(input, init), digest, database)
		} catch (error) {
			if (error instanceof ApiError) return Response.json({ code: error.code }, { status: error.status })
			throw error
		}
	}) as typeof fetch
}

async function connect(database: () => Queryable, authorization = `Bearer ${token}`): Promise<Client> {
	const client = new Client({ name: 'test', version: '1.0.0' })
	await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1/api/mcp'), { fetch: mcpFetch(database, expected), requestInit: { headers: { authorization } } }))
	return client
}

const textOf = (result: Awaited<ReturnType<Client['callTool']>>) => JSON.parse((result.content as [{ text: string }])[0].text) as Record<string, unknown>

test('an MCP client with the token sees the three tools of the errors', async () => {
	const client = await connect(noDatabase)

	const { tools } = await client.listTools()
	await client.close()

	assert.deepEqual(tools.map((tool) => tool.name).sort(), ['get_error', 'list_errors', 'set_error_status'])
})

test('the MCP server shows the Meeko logo served by its own dashboard', async () => {
	const client = await connect(noDatabase)

	const icons = client.getServerVersion()?.icons
	await client.close()

	assert.deepEqual(icons, [{ src: 'http://127.0.0.1/brand/meeko-logo.png', mimeType: 'image/png' }])
})

for (const { title, digest, headers, status } of [
	{ title: 'without DASHBOARD_MCP_TOKEN', digest: undefined, headers: { authorization: `Bearer ${token}` }, status: 404 },
	{ title: 'with a wrong token', digest: expected, headers: { authorization: 'Bearer wrong' }, status: 401 },
	{ title: 'from a browser page', digest: expected, headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example' }, status: 403 },
]) {
	test(`MCP refuses a request ${title}`, async () => {
		const response = await mcpFetch(noDatabase, digest)('http://127.0.0.1/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })

		assert.equal(response.status, status)
	})
}

test('a token shorter than 32 characters stops the start', () => {
	assert.throws(() => mcpTokenDigest({ DASHBOARD_MCP_TOKEN: 'short' }), /at least 32 characters/)
	assert.equal(mcpTokenDigest({}), undefined)
})

describe('MCP tools over the database', { skip: url ? false : 'DATABASE_URL is not set', timeout: 120_000 }, () => {
	const schema = `dash_mcp_${process.pid}_${randomBytes(4).toString('hex')}`
	const admin = createDatabase({ connectionString: url ?? 'postgresql://unused' })
	const db = createDatabase({ connectionString: url ?? 'postgresql://unused', searchPath: schema })

	before(async () => {
		await admin.query(`CREATE SCHEMA ${schema}`)
		await migrate(db)
		const project = await createMonitoringProject(db, 'shop')
		await recordErrorReports(db, project.id, { environment: 'production', release: 'abc123', reports: [{ kind: 'request', name: 'TypeError', message: 'x is undefined', stack: 'TypeError: x is undefined\n    at load (cart.js:1:2)', fingerprint: '0123abcd', requestId: 'req-1', count: 2 }] })
	})

	after(async () => {
		await db.end()
		await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
		await admin.end()
	})

	test('Claude Code lists the open errors of a project, reads one and marks it resolved', async () => {
		const client = await connect(() => db)

		const list = textOf(await client.callTool({ name: 'list_errors', arguments: { project: 'shop' } }))
		const [first] = list.errors as [{ id: number; name: string }]
		const detail = textOf(await client.callTool({ name: 'get_error', arguments: { id: first.id } }))
		await client.callTool({ name: 'set_error_status', arguments: { id: first.id, status: 'resolved' } })
		const open = textOf(await client.callTool({ name: 'list_errors', arguments: { project: 'shop' } }))
		await client.close()

		assert.equal(first.name, 'TypeError')
		assert.match(String(detail.stack), /at load \(cart\.js/)
		assert.equal(list.notice, untrustedNotice)
		assert.equal(detail.notice, untrustedNotice)
		assert.equal(open.total, 0)
	})
})
