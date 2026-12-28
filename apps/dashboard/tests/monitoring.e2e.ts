// The error screens in Chrome against a temporary schema: the test migrates it, starts `meeko dev`
// with DASHBOARD_DATABASE_SCHEMA, registers a project there and sends errors through the reporter of
// the core. The status changes happen in that schema only; the real tables are never read or
// written. Skipped without DATABASE_URL.
import { createErrorReporter } from '@meekojs/meeko/server'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

import { moduleLoader } from '../scripts/modules.ts'
import { adminEnv, login, startDashboard, testAdmin } from './fixtures/auth.ts'
import { textOf } from './support/page.ts'

const app = fileURLToPath(new URL('../', import.meta.url))
const screenshots = join(app, '.meeko', 'screenshots')
if (!process.env.DATABASE_URL && existsSync(join(app, '.env'))) process.loadEnvFile(join(app, '.env'))
const url = process.env.DATABASE_URL ?? ''

test('the error screens list, filter and open the issues, and change their status', { skip: url ? false : 'DATABASE_URL is not set', timeout: 240_000 }, async (context) => {
	const vite = await createServer({ root: app, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
	const { createDatabase, createMonitoringProject, migrate } = await moduleLoader(vite)('meeko-docs-content/db')
	const schema = `dash_mon_e2e_${process.pid}_${randomBytes(4).toString('hex')}`
	const admin = createDatabase({ connectionString: url })
	const cleanups: (() => unknown)[] = []
	context.after(async () => {
		for (const cleanup of cleanups.reverse()) await cleanup()
		try {
			await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
		} finally {
			await admin.end()
			await vite.close()
		}
	})
	await admin.query(`CREATE SCHEMA ${schema}`)
	const db = createDatabase({ connectionString: url, searchPath: schema })
	cleanups.push(() => db.end())
	await migrate(db)

	const account = await testAdmin()
	const server = await startDashboard({ ...adminEnv(account), DASHBOARD_DATABASE_SCHEMA: schema })
	cleanups.push(() => server.stop())
	const { origin } = server

	const browser = await chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true })
	cleanups.push(() => browser.close())
	const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await login(page, origin, account)
	mkdirSync(screenshots, { recursive: true })
	const hydrated = () => page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0, undefined, { timeout: 60_000 })

	try {
		// Without projects, the list says how to register one.
		await page.goto(origin + '/errors', { waitUntil: 'networkidle' })
		assert.equal(await page.getByRole('navigation', { name: 'Meeko' }).getByRole('link', { name: 'Errores' }).getAttribute('aria-current'), 'page', 'the section of the header')
		await page.getByText('Todavía no hay aplicaciones registradas').waitFor()
		assert.match(await textOf(page.locator('pre').first()), /monitoring:project/)

		// A project receives two server errors (one of them twice) and one of the browser.
		const { key } = await createMonitoringProject(db, 'shop')
		const reporter = createErrorReporter({ endpoint: `${origin}/api/monitoring/ingest`, key, app: 'shop', release: 'abc123' })
		reporter.observe(new TypeError('x is undefined'), 'req-1')
		reporter.observe(new TypeError('x is undefined'), 'req-2')
		reporter.observe(new RangeError('too far'), 'req-3')
		reporter.observeClient({ name: 'SyntaxError', message: 'bad token', path: '/cart' })
		await reporter.close()

		await page.goto(origin + '/errors', { waitUntil: 'networkidle' })
		await hydrated()
		assert.equal((await textOf(page.getByRole('navigation', { name: 'Errores por estado' }).locator('[aria-current="page"]'))).trim(), 'Abiertos')
		assert.match(await textOf(page.getByRole('status').first()), /3 de 3 errores/)
		const rows = page.locator('table tbody tr')
		assert.equal(await rows.count(), 3)
		const typeRow = rows.filter({ hasText: 'TypeError' })
		assert.match(await textOf(typeRow), /x is undefined/)
		assert.match(await textOf(typeRow), /shop · production · Petición/)
		assert.equal(await typeRow.getByRole('cell', { name: '2', exact: true }).count(), 1, 'its two occurrences')
		assert.match(await textOf(rows.filter({ hasText: 'SyntaxError' })), /Navegador · \/cart/)
		await page.screenshot({ path: join(screenshots, 'errors-list.png'), fullPage: true })

		// The search is a GET form: the filter lives in the address.
		await page.getByLabel('Buscar').fill('too')
		await Promise.all([page.waitForURL((address) => address.searchParams.get('q') === 'too'), page.getByRole('button', { name: 'Filtrar' }).click()])
		await page.waitForLoadState('networkidle')
		assert.equal(await page.locator('table tbody tr').count(), 1)
		assert.match(await textOf(page.locator('table tbody tr')), /RangeError/)

		// The detail: totals, the task for Claude Code, the chart, the stack and the facts.
		await page.goto(origin + '/errors', { waitUntil: 'networkidle' })
		await Promise.all([page.waitForURL(/\/errors\/\d+$/), page.locator('table tbody tr').filter({ hasText: 'TypeError' }).getByRole('link').click()])
		await page.waitForLoadState('networkidle')
		await hydrated()
		const id = Number(new URL(page.url()).pathname.split('/').at(-1))
		await page.getByRole('heading', { name: 'TypeError: x is undefined' }).waitFor()
		const prompt = await textOf(page.locator('.issue-prompt pre'))
		assert.match(prompt, /Corrige este error de producción de la aplicación «shop» \(production\)/)
		assert.match(prompt, /Versión desplegada: abc123\./)
		assert.match(prompt, /TypeError: x is undefined/)
		assert.ok(await page.getByRole('application', { name: 'Veces por día del error en los últimos 30 días' }).isVisible(), 'the chart of the last 30 days')
		assert.match(await textOf(page.getByText('Huella', { exact: true }).locator('xpath=..')), /[0-9a-f]{8}/)
		await page.screenshot({ path: join(screenshots, 'errors-detail.png'), fullPage: true })

		// Resolving it changes the page and the database; reopening it brings it back.
		await page.getByLabel('Nota').fill('Arreglado en abc123')
		await page.getByRole('button', { name: 'Marcar resuelto' }).click()
		await page.getByText('Marcado como resuelto. Si vuelve a ocurrir, se reabrirá solo.').waitFor()
		await page.getByRole('button', { name: 'Reabrir' }).waitFor()
		assert.equal(await page.getByRole('button', { name: 'Marcar resuelto' }).count(), 0)
		assert.equal((await db.query('SELECT status FROM monitoring_issues WHERE id = $1', [id])).rows[0].status, 'resolved')

		await page.goto(origin + '/errors', { waitUntil: 'networkidle' })
		assert.equal(await page.locator('table tbody tr').filter({ hasText: 'TypeError' }).count(), 0, 'not among the open ones')
		await page.goto(origin + '/errors?status=resolved', { waitUntil: 'networkidle' })
		assert.equal(await page.locator('table tbody tr').count(), 1)
		assert.match(await textOf(page.locator('table tbody tr')), /TypeError[\s\S]*Resuelto/)

		await page.goto(`${origin}/errors/${id}`, { waitUntil: 'networkidle' })
		await hydrated()
		assert.equal(await page.getByLabel('Nota').inputValue(), 'Arreglado en abc123', 'the note is kept')
		await page.getByLabel('Nota').fill('')
		await page.getByRole('button', { name: 'Reabrir' }).click()
		await page.getByText('Reabierto.').waitFor()
		assert.equal((await db.query('SELECT status_note FROM monitoring_issues WHERE id = $1', [id])).rows[0].status_note, null)
		assert.equal((await db.query('SELECT status FROM monitoring_issues WHERE id = $1', [id])).rows[0].status, 'open')

		// The performance: nothing measured says how to turn it on; then each route with its percentiles.
		await page.goto(origin + '/performance', { waitUntil: 'networkidle' })
		await page.getByText('No hay medidas en estos días').waitFor()
		const measures = createErrorReporter({ endpoint: `${origin}/api/monitoring/ingest`, key, app: 'shop' })
		for (const [metric, route, value] of [
			['server', '/products/[id]', 120],
			['lcp', '/products/[id]', 1800],
			['inp', '/products/[id]', 350],
			['cls', '/products/[id]', 400],
			['server', '/', 35],
			['lcp', '/', 900],
			['server', 'GET /api/products/[id]', 18],
			['server', 'rpc cart.total', 1400],
		] as const)
			measures.measure(metric, route, value)
		await measures.close()
		await page.goto(origin + '/performance', { waitUntil: 'networkidle' })
		await hydrated()
		const product = page.getByRole('row').filter({ hasText: '/products/[id]' }).first()
		assert.match(await textOf(product), /1,\d+ s\s*\(bueno\)[\s\S]*3\d\d ms\s*\(mejorable\)[\s\S]*0,\d+\s*\(malo\)/)
		assert.match(await textOf(page.getByRole('row').filter({ hasText: 'rpc cart.total' })), /1,\d+ s/)
		await page.screenshot({ path: join(screenshots, 'performance.png'), fullPage: true })
		await page.setViewportSize({ width: 390, height: 844 })
		await page.screenshot({ path: join(screenshots, 'performance-mobile.png'), fullPage: true })
		await page.setViewportSize({ width: 1440, height: 1000 })
		await Promise.all([page.waitForURL(/days=30/), page.getByRole('link', { name: '30 días' }).click()])
		await page.getByRole('row').filter({ hasText: 'rpc cart.total' }).waitFor()

		// An unknown issue is a 404; a malformed id fails the params of the route (400) before the database.
		assert.equal((await page.goto(`${origin}/errors/999999`))?.status(), 404)
		assert.equal((await page.goto(`${origin}/errors/abc`))?.status(), 400)

		assert.deepEqual(
			errors.filter((message) => !/status of 40[04]/.test(message)),
			[],
		)
	} catch (error) {
		await page.screenshot({ path: join(screenshots, 'errors-failure.png'), fullPage: true }).catch(() => {})
		throw error
	}
})
