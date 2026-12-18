// The MCP server of the errors for Claude Code: what it answers, which keys open it and what happens
// to the retired token of DASHBOARD_MCP_TOKEN.
import { createApiKey } from '@meekojs/meeko/server'
import { createMonitoringProject, recordErrorReports, recordPerformance } from 'meeko-docs-content/db'
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { Dashboard } from '../server/dashboard/services'
import type { IsolatedDatabase } from './support/database'
import type { McpHarness } from './support/mcp'

import docsRoute from '../server/api/docs/mcp.post'
import route from '../server/api/mcp.post'
import { docsLevels } from '../server/dashboard/docs-mcp'
import { errorsPermission, performanceNotice, retiredTokenWarning, untrustedNotice } from '../server/dashboard/errors-mcp'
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

	/** The JSON answer of a tool, untyped as `JSON.parse` gives it: each test reads the fields it checks. */
	type Answer = ReturnType<typeof JSON.parse>

	/** Runs `task` with a call that parses the JSON answer of a tool, and one that returns the raw result. */
	async function withTools<T>(task: (call: (name: string, args: Record<string, unknown>) => Promise<Answer>, raw: (name: string, args: Record<string, unknown>) => Promise<unknown>) => Promise<T>): Promise<T> {
		const { key } = await createKey(errorsPermission)
		return mcp.withClient(key, (client) => {
			const raw = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args })
			return task(async (name, args) => JSON.parse(textOf(await raw(name, args))), raw)
		})
	}

	/** A project with one error per fingerprint, each reported once. */
	async function projectWithErrors(name: string, fingerprints: readonly string[]): Promise<number> {
		const project = await createMonitoringProject(isolated.db, name)
		await recordErrorReports(isolated.db, project.id, { environment: 'production', release: 'def456', reports: fingerprints.map((fingerprint) => ({ kind: 'request' as const, name: 'Error', message: fingerprint, fingerprint, requestId: 'req-1', count: 1 })) })
		return project.id
	}

	test('Claude Code lists the open errors of a project with their release, reads one and marks it resolved', async () => {
		const { list, detail, changed, open } = await withTools(async (call) => {
			const list = await call('list_errors', { project: 'shop' })
			const { id } = list.errors[0]
			return { list, detail: await call('get_error', { id }), changed: await call('set_error_status', { ids: [id], status: 'resolved' }), open: await call('list_errors', { project: 'shop' }) }
		})

		assert.deepEqual([list.notice, list.total, list.page, list.errors[0].name, list.errors[0].lastRelease, 'trend' in list.errors[0]], [untrustedNotice, 1, 1, 'TypeError', 'abc123', false])
		assert.equal(detail.notice, untrustedNotice)
		assert.match(detail.stack, /at load \(cart\.js/)
		assert.deepEqual(changed, { status: 'resolved', note: null, updated: [list.errors[0].id], notFound: [] })
		assert.equal(open.total, 0)
	})

	test('an error says the release that first reported it and the one that last did', async () => {
		const project = await createMonitoringProject(isolated.db, 'releases')
		const report = (release: string) => recordErrorReports(isolated.db, project.id, { environment: 'production', release, reports: [{ kind: 'request', name: 'Error', message: 'boom', fingerprint: 'dddd0001', requestId: 'req-1', count: 1 }] })
		await report('v1')
		await report('v2')

		const { errors } = await withTools(async (call) => call('list_errors', { project: 'releases' }))

		assert.deepEqual([errors[0].firstRelease, errors[0].lastRelease], ['v1', 'v2'])
	})

	test('get_error gives only the days with occurrences', async () => {
		const projectId = await projectWithErrors('quiet', ['aaaa0001'])
		await isolated.db.query(`INSERT INTO monitoring_issue_days (issue_id, day, occurrences) SELECT id, (now() AT TIME ZONE 'UTC')::date - 10, 4 FROM monitoring_issues WHERE project_id = $1`, [projectId])

		const detail = await withTools(async (call) => call('get_error', { id: (await call('list_errors', { project: 'quiet' })).errors[0].id }))

		assert.deepEqual(
			detail.days.map(({ occurrences }: { occurrences: number }) => occurrences),
			[4, 1],
		)
	})

	test('set_error_status changes several errors at once and keeps the reason in each one', async () => {
		await projectWithErrors('batch', ['bbbb0001', 'bbbb0002', 'bbbb0003'])
		const note = 'Fixed in def789: the cart loads the user first'

		const { ids, changed, details, open } = await withTools(async (call) => {
			const ids: number[] = (await call('list_errors', { project: 'batch' })).errors.map(({ id }: { id: number }) => id).sort((a: number, b: number) => a - b)
			const changed = await call('set_error_status', { ids: [ids[1], ids[0], ids[0], 999_999], status: 'ignored', note })
			return { ids, changed, details: await Promise.all(ids.map((id) => call('get_error', { id }))), open: await call('list_errors', { project: 'batch' }) }
		})

		assert.deepEqual(changed, { status: 'ignored', note, updated: [ids[0], ids[1]], notFound: [999_999] })
		assert.deepEqual(
			details.map(({ status, statusNote }) => [status, statusNote]),
			[
				['ignored', note],
				['ignored', note],
				['open', null],
			],
		)
		assert.equal(open.total, 1)
	})

	test('set_error_status refuses an empty list and more than one page of errors at once', async () => {
		const results = await withTools(async (_call, raw) => [await raw('set_error_status', { ids: [], status: 'resolved' }), await raw('set_error_status', { ids: Array.from({ length: 101 }, (_, index) => index + 1), status: 'resolved' })])

		assert.deepEqual(
			results.map((result) => [(result as { isError?: boolean }).isError, textOf(result).split('\n')[0]]),
			[
				[true, 'INVALID_INPUT'],
				[true, 'INVALID_INPUT'],
			],
		)
	})

	test('get_performance reads the latency and the Web Vitals of a project per route', async () => {
		const project = await createMonitoringProject(isolated.db, 'measured')
		await recordPerformance(isolated.db, project.id, 'production', [
			{ metric: 'server', route: '/products/[id]', buckets: [[40, 3]] },
			{ metric: 'server', route: 'GET /api/users/[id]', buckets: [[20, 2]] },
		])

		const { view, unknown } = await withTools(async (call, raw) => ({ view: await call('get_performance', { project: 'measured' }), unknown: await raw('get_performance', { project: 'missing' }) }))

		assert.deepEqual([view.notice, view.project, view.environment, view.days], [performanceNotice, 'measured', 'production', 7])
		assert.deepEqual(
			[...view.pages, ...view.endpoints].map(({ route, server }: { route: string; server: { samples: number } }) => [route, server.samples]),
			[
				['/products/[id]', 3],
				['GET /api/users/[id]', 2],
			],
		)
		assert.deepEqual([(unknown as { isError?: boolean }).isError, textOf(unknown).split('\n')[0]], [true, 'PROJECT_NOT_FOUND'])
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
