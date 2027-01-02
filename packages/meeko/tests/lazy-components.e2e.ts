import type { Page } from 'playwright-core'

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import test from 'node:test'

import { startApp } from '../dist/testing.js'
import { buildProject } from '../src/framework/project.ts'
import { e2eEngines, launchEngine } from './helpers/e2e-engines.ts'
import { lazyHome, writeLazyComponentsApp, writeStaticLazyComponentsApp } from './helpers/lazy-components-app.ts'
import { createTempProject, repositoryRoot } from './helpers/temp-project.ts'

/** Console and uncaught errors of the page, and the paths of the scripts it requests. */
function watch(tab: Page): { errors: string[]; requested: string[] } {
	const errors: string[] = []
	const requested: string[] = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') errors.push(`${message.type()}: ${message.text()}`)
	})
	tab.on('request', (request) => requested.push(new URL(request.url()).pathname))
	return { errors, requested }
}

/** Opens `/bold`, whose home chooses in turn a badge, and checks that hydration keeps the nodes of the server. */
async function openBold(tab: Page, origin: string): Promise<void> {
	await tab.addInitScript(() => {
		document.addEventListener('DOMContentLoaded', () => Object.assign(window, { serverHome: document.querySelector('.home'), serverBadge: document.querySelector('#badge') }))
	})
	await tab.goto(`${origin}/bold`)
	await tab.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
	const kept = await tab.evaluate(() => {
		const { serverHome, serverBadge } = window as unknown as { serverHome: Element | null; serverBadge: Element | null }
		return serverHome !== null && serverHome === document.querySelector('.home') && serverBadge !== null && serverBadge === document.querySelector('#badge')
	})
	assert.ok(kept, 'hydration keeps the HTML of the server')
}

/** What the chosen component does once hydrated: its state, its events and the props of its parent. */
async function useBold(tab: Page): Promise<void> {
	await tab.locator('.count').click()
	await tab.locator('.pick').click()
	await tab.locator('#rename').click()
	assert.equal(await tab.locator('.count').innerText(), '1')
	assert.equal(await tab.locator('#picked').innerText(), 'bold')
	assert.equal(await tab.locator('.home h1').innerText(), 'bold renamed')
}

test('the built page hydrates the chosen component, and loads another only when the key or the page changes', { timeout: 420_000 }, async (context) => {
	const project = await createTempProject('lazy-components-e2e')
	try {
		await writeLazyComponentsApp(project.root, "{ server: { adapter: 'bun' } }")
		const { output } = await buildProject(project.root)
		const files = await readdir(join(output, 'client', 'assets'))
		const chunk = async (marker: string): Promise<string> => {
			for (const file of files) if (file.endsWith('.js') && (await readFile(join(output, 'client', 'assets', file), 'utf8')).includes(marker)) return `/assets/${file}`
			throw new Error(`No chunk holds ${marker}`)
		}
		const [classic, bold, plain, star, moon] = await Promise.all(['classic-home-marker', 'bold-home-marker', 'plain-home-marker', 'star-badge-marker', 'moon-badge-marker'].map(chunk))
		await using app = await startApp({ root: project.root, path: '/about' })
		for (const engine of e2eEngines) {
			await context.test(engine, async () => {
				const browser = await launchEngine(engine)
				try {
					const tab = await browser.newPage()
					const { errors, requested } = watch(tab)
					await openBold(tab, app.origin)
					await useBold(tab)
					assert.ok(requested.includes(bold!) && requested.includes(star!))
					for (const other of [classic!, plain!, moon!]) assert.ok(!requested.includes(other), `${other} is not requested`)

					await tab.locator('#plain').click()
					await tab.locator('.plain-home-marker').waitFor()
					assert.equal(await tab.locator('.home').count(), 1)
					assert.equal(await tab.locator('.home').evaluate((home) => getComputedStyle(home).color), 'rgb(7, 8, 9)')
					await tab.locator('.pick').click()
					assert.equal(await tab.locator('#picked').innerText(), 'plain')
					assert.ok(!requested.includes(classic!))

					await tab.locator('#to-about').click()
					await tab.locator('#about').waitFor()
					await tab.locator('#to-classic').click()
					await tab.locator('.classic-home-marker').waitFor()
					await tab.locator('.count').click()
					assert.equal(await tab.locator('.count').innerText(), '1')
					assert.deepEqual(errors, [], 'no hydration or console errors')
				} finally {
					await browser.close()
				}
			})
		}
	} finally {
		await project.remove()
	}
})

test('the static output chooses components of a layer in a prerendered page and in one with render: "client"', { timeout: 420_000 }, async (context) => {
	const project = await createTempProject('lazy-components-static-e2e')
	try {
		await writeStaticLazyComponentsApp(project.root)
		await buildProject(project.root)
		await using app = await startApp({ root: project.root })
		const html = await (await fetch(app.origin)).text()
		assert.match(html, /dark-home-marker.*star-badge-marker/s)
		assert.match(html, /"lazy":\["\/layers\/themes\/app\/themes\/Dark\.meeko","\/layers\/themes\/app\/badges\/Star\.meeko"\]/)
		for (const engine of e2eEngines) {
			await context.test(engine, async () => {
				const browser = await launchEngine(engine)
				try {
					for (const [first, link] of [
						['/', '#to-client'],
						['/client', '#to-home'],
					] as const) {
						const tab = await browser.newPage()
						const { errors } = watch(tab)
						const choose = async (): Promise<void> => {
							await tab.locator('.dark-home-marker .count').click()
							assert.equal(await tab.locator('.count').innerText(), '1')
							assert.equal(await tab.locator('#badge').innerText(), 'star-badge-marker')
							await tab.locator('#light').click()
							await tab.locator('.light-home-marker .count').click()
							assert.equal(await tab.locator('.home').evaluate((home) => getComputedStyle(home).color), 'rgb(4, 5, 6)')
						}
						await tab.goto(`${app.origin}${first}`)
						await tab.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
						await choose()
						await tab.locator(link).click()
						await choose()
						assert.deepEqual(errors, [], first)
						await tab.close()
					}
				} finally {
					await browser.close()
				}
			})
		}
	} finally {
		await project.remove()
	}
})

async function freePort(): Promise<number> {
	const server = createServer()
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const address = server.address()
	assert.ok(address && typeof address !== 'string')
	server.close()
	await once(server, 'close')
	return address.port
}

test('meeko dev hydrates the chosen component, updates it by HMR and renders its new version on the server', { timeout: 420_000 }, async (context) => {
	const project = await createTempProject('lazy-components-dev-e2e')
	await writeLazyComponentsApp(project.root)
	const port = await freePort()
	const origin = `http://127.0.0.1:${port}`
	const child = spawn(process.execPath, [join(repositoryRoot, 'dist', 'cli.js'), 'dev', project.root], {
		cwd: project.root,
		env: { ...process.env, PORT: String(port), MEEKO_HMR_PORT: String(await freePort()), MEEKO_LINK_WATCH: '0', MEEKO_EDITOR_BRIDGE: '0' },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	})
	let logs = ''
	for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => (logs += chunk.toString()))
	context.after(async () => {
		if (child.exitCode === null && child.signalCode === null) {
			const exited = once(child, 'exit')
			child.kill('SIGINT')
			await exited
		}
		await project.remove()
	})
	const started = Date.now()
	while (!logs.includes(`http://localhost:${port}\n`)) {
		assert.ok(child.exitCode === null && Date.now() - started < 60_000, `meeko dev did not listen: ${logs}`)
		await new Promise((done) => setTimeout(done, 50))
	}
	for (const engine of e2eEngines) {
		await context.test(engine, async () => {
			const browser = await launchEngine(engine)
			try {
				const tab = await browser.newPage()
				const { errors } = watch(tab)
				await openBold(tab, origin)
				await useBold(tab)
				await tab.locator('#plain').click()
				await tab.locator('.plain-home-marker').waitFor()
				await tab.locator('.count').click()
				await writeFile(join(project.root, 'app/homes/Plain.meeko'), lazyHome('plain', 'rgb(7, 8, 9)', '', `<i>edited ${engine}</i>`))
				await tab.getByText(`edited ${engine}`).waitFor()
				assert.equal(await tab.locator('.count').innerText(), '1', 'the edit keeps the state of the component')
				await writeFile(join(project.root, 'app/homes/Classic.meeko'), lazyHome('classic', 'rgb(1, 2, 3)', '', `<i>edited ${engine}</i>`))
				let html = ''
				for (let attempt = 0; attempt < 100 && !html.includes(`<i>edited ${engine}</i>`); attempt++) {
					html = await (await fetch(`${origin}/classic`)).text()
					await new Promise((done) => setTimeout(done, 50))
				}
				assert.ok(html.includes(`<i>edited ${engine}</i>`), 'the server renders the edited component')
				assert.deepEqual(errors, [], logs)
			} finally {
				await browser.close()
			}
		})
	}
})
