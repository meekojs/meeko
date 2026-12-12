// `@meekojs/meeko/analytics/server` against a real server, through an application of the core: what it
// stores, what it refuses and its summary. It lives here for the same reason as core-postgres.test.ts.
// Skipped without DATABASE_URL.
import type { AnalyticsOptions } from '@meekojs/meeko/analytics/server'
import type { AppManifest } from '@meekojs/meeko/server'

import { analyticsInput, analyticsRateLimit, createAnalytics, migrateAnalytics } from '@meekojs/meeko/analytics/server'
import { temporarySchema } from '@meekojs/meeko/postgres/testing'
import { createServerApp, defineApiRoute } from '@meekojs/meeko/server'
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import pg from 'pg'

import { databaseUrl, skipWithoutDatabase } from './support/database'

const origin = 'http://localhost'
const manifest: AppManifest = {
	version: 1,
	routes: ['/pricing', '/orders/[id]'].map((id) => ({ id, file: `${id}.meeko`, layouts: [] })),
	server: { api: [{ kind: 'api', file: 'analytics', pathname: '/api/analytics', method: 'POST', clientKey: 'analytics' }], rpc: [], socket: [] },
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/entry.js', css: [], preload: [] },
}
const today = new Date().toISOString().slice(0, 10)

/** An application that collects into a temporary schema, and what a browser sends to it. */
async function collecting(t: test.TestContext, options: AnalyticsOptions = {}) {
	const { db } = await temporarySchema(t, { connect: (connectionString) => new pg.Pool({ connectionString }), prefix: 'analytics', hosts: [new URL(databaseUrl!).host] })
	await migrateAnalytics(db)
	const analytics = createAnalytics(db, options)
	const route = defineApiRoute({ body: analyticsInput, status: 204, rateLimit: analyticsRateLimit, handler: analytics.collect })
	const app = await createServerApp({ manifest, production: false, load: async () => ({ default: route }) })
	t.after(() => app.close())
	const send = async (body: unknown, headers: Readonly<Record<string, string>> = {}) => (await app.fetch(new Request(`${origin}/api/analytics`, { method: 'POST', headers: { origin, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0', ...headers }, body: JSON.stringify(body) }))).status
	return { db, analytics, send, summary: () => analytics.summary({ from: today, to: today }) }
}

describe('the analytics of the core', { skip: skipWithoutDatabase }, () => {
	test('views, events and answers add up by route and by parameters, without any URL', async (t) => {
		const { send, summary } = await collecting(t)

		for (const path of ['/orders/7', '/orders/8', '/pricing', '/made-up']) assert.equal(await send({ kind: 'view', path }), 204)
		await send({ kind: 'event', name: 'resize', params: { format: 'webp', lossless: true } })
		await send({ kind: 'event', name: 'resize', params: { lossless: true, format: 'webp' } })
		await send({ kind: 'feedback', path: '/pricing', helpful: true })
		await send({ kind: 'feedback', path: '/pricing', helpful: false, comment: 'Falta el precio anual' })

		assert.deepEqual(await summary(), {
			totals: { views: 3, events: 2, helpful: 1, unhelpful: 1 },
			days: [{ day: today, views: 3 }],
			months: [],
			pages: [
				{ page: '/orders/[id]', views: 2, helpful: 0, unhelpful: 0 },
				{ page: '/pricing', views: 1, helpful: 1, unhelpful: 1 },
			],
			events: [{ name: 'resize', params: { format: 'webp', lossless: true }, total: 2 }],
			comments: [{ day: today, page: '/pricing', helpful: false, comment: 'Falta el precio anual' }],
		})
	})

	for (const { title, body, headers, status } of [
		{ title: 'a path with a query', body: { kind: 'view', path: '/pricing?email=ana' }, status: 400 },
		{ title: 'an unknown kind', body: { kind: 'click', path: '/pricing' }, status: 400 },
		{ title: 'a number as a parameter', body: { kind: 'event', name: 'resize', params: { bytes: 18_231 } }, status: 400 },
		{ title: 'a comment that is too long', body: { kind: 'feedback', path: '/pricing', helpful: true, comment: 'x'.repeat(2001) }, status: 400 },
		{ title: 'a comment with a NUL, which PostgreSQL cannot store', body: { kind: 'feedback', path: '/pricing', helpful: true, comment: 'a\0' }, status: 400 },
		{ title: 'a path with a control character', body: { kind: 'view', path: '/pricing\0' }, status: 400 },
		{ title: 'a parameter with a control character', body: { kind: 'event', name: 'resize', params: { format: '\u0001' } }, status: 400 },
		{ title: 'a request of another site', body: { kind: 'view', path: '/pricing' }, headers: { origin: 'https://evil.example' }, status: 403 },
		{ title: 'a bot', body: { kind: 'view', path: '/pricing' }, headers: { 'user-agent': 'Googlebot/2.1' }, status: 204 },
		{ title: 'a parameter that looks personal', body: { kind: 'event', name: 'search', params: { q: 'ana@example.com' } }, status: 204 },
		{ title: 'an event that is not declared', body: { kind: 'event', name: 'made_up' }, status: 204 },
	]) {
		test(`${title} stores nothing and answers ${status}`, async (t) => {
			const { send, db } = await collecting(t, { events: ['resize', 'search'] })

			assert.equal(await send(body, headers), status)

			assert.deepEqual((await db.query('SELECT name FROM meeko_analytics_days UNION ALL SELECT page FROM meeko_analytics_comments')).rows, [])
		})
	}

	test('a comment that looks personal is dropped and its answer counts', async (t) => {
		const { send, summary } = await collecting(t)

		await send({ kind: 'feedback', path: '/pricing', helpful: false, comment: 'Escríbeme a ana@example.com' })

		const { totals, comments } = await summary()
		assert.equal(totals.unhelpful, 1)
		assert.deepEqual(comments, [])
	})

	test('past the daily limit only what is already known adds up', async (t) => {
		const { send, summary } = await collecting(t, { maxPerDay: 1 })

		for (const name of ['first', 'second', 'first']) await send({ kind: 'event', name })

		assert.deepEqual((await summary()).events, [{ name: 'first', params: {}, total: 2 }])
	})

	test('made-up events never use up the room of the pages', async (t) => {
		const { send, summary } = await collecting(t, { maxPerDay: 2 })

		for (const name of ['first', 'second', 'third']) await send({ kind: 'event', name })
		await send({ kind: 'view', path: '/pricing' })

		const { events, pages } = await summary()
		assert.equal(events.length, 2)
		assert.deepEqual(
			pages.map(({ page, views }) => [page, views]),
			[['/pricing', 1]],
		)
	})

	test('a month keeps its most frequent events, up to the daily limit, and every page', async (t) => {
		const { db, analytics } = await collecting(t, { maxPerDay: 2 })
		await db.query(`INSERT INTO meeko_analytics_days (day, kind, name, total) SELECT day::date, 'event', 'made_up_' || day::date, 1 FROM generate_series('2020-01-01'::date, '2020-01-20'::date, '1 day') AS day`)
		await db.query(`INSERT INTO meeko_analytics_days (day, kind, name, total) VALUES ('2020-01-10', 'event', 'resize', 5), ('2020-01-11', 'event', 'resize', 5), ('2020-01-10', 'view', '/a', 1), ('2020-01-10', 'view', '/b', 1), ('2020-01-10', 'view', '/c', 1)`)

		await analytics.compact()

		const january = await analytics.summary({ from: '2020-01-01', to: '2020-01-31' })
		assert.deepEqual([january.events.length, january.events[0]], [2, { name: 'resize', params: {}, total: 10 }])
		assert.equal(january.pages.length, 3)
	})

	test('expired days become the total of their month and their comments go', async (t) => {
		const { db, analytics } = await collecting(t, { retentionDays: 30 })
		await db.query(`INSERT INTO meeko_analytics_days (day, kind, name, total) VALUES ('2020-01-10', 'view', '/pricing', 3), ('2020-01-20', 'view', '/pricing', 4), ((now() AT TIME ZONE 'UTC')::date, 'view', '/pricing', 1)`)
		await db.query(`INSERT INTO meeko_analytics_comments (day, page, helpful, comment) VALUES ('2020-01-10', '/pricing', true, 'Bien')`)

		await analytics.compact()
		await analytics.compact()

		const january = await analytics.summary({ from: '2020-01-01', to: '2020-01-31' })
		assert.deepEqual(january.months, [{ month: '2020-01-01', views: 7 }])
		assert.deepEqual(january.days, [])
		assert.equal(january.totals.views, 7)
		assert.deepEqual(january.comments, [])
		assert.equal((await analytics.summary({ from: today, to: today })).totals.views, 1)
	})
})
