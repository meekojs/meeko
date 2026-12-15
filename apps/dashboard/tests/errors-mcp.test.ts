// The MCP server of the errors for Claude Code: what it answers, which keys open it and what happens
// to the retired token of DASHBOARD_MCP_TOKEN.
import { createApiKey } from '@meekojs/meeko/server'
import { createMonitoringProject, recordErrorReports } from 'meeko-docs-content/db'
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { Dashboard } from '../server/dashboard/services'
import type { IsolatedDatabase } from './support/database'
import type { McpHarness } from './support/mcp'

import docsRoute from '../server/api/docs/mcp.post'
import route from '../server/api/mcp.post'
import { docsLevels } from '../server/dashboard/docs-mcp'
import { errorsPermission, retiredTokenWarning, untrustedNotice } from '../server/dashboard/errors-mcp'
import { mcpKeys } from '../server/dashboard/mcp-shared'
import { createIsolatedDatabase, skipWithoutDatabase } from './support/database'
import { serveMcp, textOf } from './support/mcp'

describe('MCP server of the errors', { skip: skipWithoutDatabase, timeout: 120_000 }, () => {
	let isolated: IsolatedDatabase
	let dashboard: Dashboard
	let mcp: McpHarness

	before(async () => {
		isolated = await createIsolatedDatabase('dash_errors_mcp')
		dashboard = { database: () => isolated.db } as unknown as Dashboard
		mcp = serveMcp(route, '/api/mcp', dashboard)
		const project = await createMonitoringProject(isolated.db, 'shop')
		await recordErrorReports(isolated.db, project.id, { environment: 'production', release: 'abc123', reports: [{ kind: 'request', name: 'TypeError', message: 'x is undefined', stack: 'TypeError: x is undefined\n    at load (cart.js:1:2)', fingerprint: '0123abcd', requestId: 'req-1', count: 2 }] })
	})
	after(() => isolated?.drop())

	const createKey = (...permissions: readonly string[]) => createApiKey(mcpKeys(isolated.db), { client: 'test', permissions })

	test('Claude Code lists the open errors of a project, reads one and marks it resolved', async () => {
		const { key } = await createKey(errorsPermission)

		const { list, detail, changed, open } = await mcp.withClient(key, async (client) => {
			const call = async (name: string, args: Record<string, unknown>) => JSON.parse(textOf(await client.callTool({ name, arguments: args })))
			const list = await call('list_errors', { project: 'shop' })
			const { id } = list.errors[0]
			return { list, detail: await call('get_error', { id }), changed: await call('set_error_status', { id, status: 'resolved' }), open: await call('list_errors', { project: 'shop' }) }
		})

		assert.deepEqual([list.notice, list.total, list.page, list.errors[0].name, 'trend' in list.errors[0]], [untrustedNotice, 1, 1, 'TypeError', false])
		assert.equal(detail.notice, untrustedNotice)
		assert.match(detail.stack, /at load \(cart\.js/)
		assert.deepEqual(changed, { id: list.errors[0].id, status: 'resolved' })
		assert.equal(open.total, 0)
	})

	test('only an active key of the errors opens it', async () => {
		const [errors, docs, revoked] = [await createKey(errorsPermission), await createKey(...docsLevels.publish), await createKey(errorsPermission)]
		await mcpKeys(isolated.db).revoke(revoked.record.id)
		const status = async (server: McpHarness, headers: Record<string, string>) => (await server.listTools(headers)).status
		const bearer = ({ key }: { readonly key: string }) => ({ authorization: `Bearer ${key}` })

		assert.equal(await status(mcp, bearer(errors)), 200)
		assert.equal(await status(mcp, {}), 401, 'without a key')
		assert.equal(await status(mcp, bearer(revoked)), 401, 'with a revoked key')
		assert.equal(await status(mcp, bearer(docs)), 403, 'with a key of the documentation')
		assert.equal(await status(mcp, { ...bearer(errors), origin: 'https://evil.example' }), 403, 'from a web page')
		assert.equal(await status(serveMcp(docsRoute, '/api/docs/mcp', dashboard), bearer(errors)), 403, 'a key of the errors does not open the documentation')
	})

	test('the retired token is refused with the reason, and never repeated', async (t) => {
		const token = 'retired-token-of-a-client-that-still-uses-it'
		const before = process.env.DASHBOARD_MCP_TOKEN
		process.env.DASHBOARD_MCP_TOKEN = token
		t.after(() => {
			if (before === undefined) delete process.env.DASHBOARD_MCP_TOKEN
			else process.env.DASHBOARD_MCP_TOKEN = before
		})

		const { status, body } = await mcp.listTools({ authorization: `Bearer ${token}` })
		const warning = retiredTokenWarning(process.env)

		assert.equal(status, 403)
		assert.match(body, /DASHBOARD_MCP_TOKEN_RETIRED_USE_MCP_KEY/)
		assert.match(warning!, /mcp:key create <name> errors/)
		assert.ok(!`${body}${warning}`.includes(token))
		assert.equal((await mcp.listTools({ authorization: 'Bearer other' })).status, 401)
	})
})
