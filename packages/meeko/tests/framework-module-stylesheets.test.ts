import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { realpathSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

import { resolveMeekoModules } from '../src/framework/module-loader'
import { buildProject } from '../src/framework/project'
import { directStylesheetUrl, frameworkStylesheets, globalStylesheetSnapshotFile } from '../src/framework/styles'
import { linkRepositoryPackages, repositoryRoot, stopChild, tempProject } from './helpers/temp-project'

async function put(root: string, file: string, source: string): Promise<void> {
	await mkdir(dirname(join(root, file)), { recursive: true })
	await writeFile(join(root, file), source)
}

async function until(check: () => boolean | Promise<boolean>, message: () => string, timeout = 30_000): Promise<void> {
	const start = Date.now()
	while (!(await check())) {
		if (Date.now() - start > timeout) throw new Error(message())
		await new Promise((done) => setTimeout(done, 25))
	}
}

async function freePort(): Promise<number> {
	const server = createServer().listen(0, '127.0.0.1')
	await once(server, 'listening')
	const address = server.address()
	assert.ok(address && typeof address !== 'string')
	server.close()
	await once(server, 'close')
	return address.port
}

test('directStylesheetUrl names each development stylesheet by its absolute path, so none is part of another', () => {
	assert.equal(directStylesheetUrl('/srv/app/app/styles/main.css'), '/@fs/srv/app/app/styles/main.css?direct')
	assert.equal(directStylesheetUrl('C:\\Work\\app\\app\\styles\\main.css'), '/@fs/C:/Work/app/app/styles/main.css?direct')
	assert.equal(directStylesheetUrl('/srv/a b/#1?/main.css'), '/@fs/srv/a%20b/%231%3F/main.css?direct')
	// Vite's client takes the first link whose URL contains the path of an update: the application's
	// stylesheet must not be part of the URL of a module's sheet that ends like it.
	const application = directStylesheetUrl('/srv/app/app/styles/main.css').replace(/\?direct$/, '')
	const theme = directStylesheetUrl('/srv/app/node_modules/theme/src/app/styles/main.css').replace(/\?direct$/, '')
	assert.ok(!theme.includes(application) && !application.includes(theme))
})

test('addStylesheet validates CSS files, preserves order, deduplicates and owns linked directories', async (context) => {
	const root = await tempProject(context, 'registered-styles')
	await put(root, 'first.css', '.first {}')
	await put(root, 'second.css', '.second {}')
	await put(root, 'wrong.ts', 'export {};')
	const styles = (...files: string[]): string => `import { defineMeekoModule } from '@meekojs/meeko/framework'
export default defineMeekoModule({ meta: { name: 'styles' }, setup(_options, meeko) { for (const file of [${files.join(', ')}]) meeko.addStylesheet(file) } })`
	await linkRepositoryPackages(root)
	await put(root, 'module.mjs', styles("'./first.css'", "new URL('./first.css', import.meta.url)", "'./second.css'"))
	const result = await resolveMeekoModules(root, { modules: ['./module.mjs'] })
	assert.deepEqual(result.stylesheets, [join(root, 'first.css'), join(root, 'second.css')])
	assert.ok(result.ownedDirectories.includes(root))
	await put(root, 'app/styles/main.css', '.app {}')
	const application = join(root, 'app/styles/main.css')
	assert.deepEqual(frameworkStylesheets(root, [application, ...result.stylesheets, application]), [...result.stylesheets, application])
	for (const file of ['missing.css', 'wrong.ts']) {
		await put(root, `invalid-${file}.mjs`, styles(JSON.stringify(file)))
		await assert.rejects(resolveMeekoModules(root, { modules: [`./invalid-${file}.mjs`] }), /stylesheet|\.css/)
	}
})

async function fixture(root: string, provider: string): Promise<void> {
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	await linkRepositoryPackages(provider, ['@meekojs/meeko', 'vite'])
	await put(root, 'package.json', '{"private":true,"type":"module"}')
	await put(provider, 'package.json', '{"private":true,"type":"module"}')
	await put(
		provider,
		'index.mjs',
		`import { defineMeekoModule } from "@meekojs/meeko/framework";
export default defineMeekoModule({ meta: { name: "style-provider" }, setup(_options, meeko) {
  meeko.addStylesheet(new URL("./styles/main.css", import.meta.url));
} });`,
	)
	await put(
		provider,
		'styles/main.css',
		`@import "./tokens.css";
.module-probe { padding-left: 11px; background-image: url("./marker.svg"); --cascade: module; }
.dependency-probe { border-top-width: from-border-file; border-top-style: solid; }`,
	)
	await put(provider, 'styles/tokens.css', '.module-probe { background-color: rgb(10, 20, 30); }')
	// A value that the consumer's PostCSS plugin reads from a file and reports as a dependency of the sheet.
	await put(provider, 'styles/border.txt', '3px')
	await put(provider, 'styles/marker.svg', `<svg xmlns="http://www.w3.org/2000/svg"><!--${'x'.repeat(5000)}--><rect width="1" height="1"/></svg>`)
	await put(root, 'meeko.config.mjs', `export default { modules: [${JSON.stringify(pathToFileURL(join(provider, 'index.mjs')).href)}] };`)
	await put(
		root,
		'postcss.config.mjs',
		`import { readFileSync } from "node:fs";
const border = ${JSON.stringify(join(provider, 'styles', 'border.txt'))};
export default { plugins: [{ postcssPlugin: "consumer-css", Declaration(node, { result }) {
  if (node.prop === "padding-left" && node.value === "11px") node.value = "17px";
  if (node.value === "from-border-file") {
    node.value = readFileSync(border, "utf8").trim();
    result.messages.push({ type: "dependency", plugin: "consumer-css", file: border, parent: result.opts.from });
  }
} }] };`,
	)
	await put(root, 'app/styles/main.css', '.module-probe { --cascade: app; }')
	await put(root, 'app/pages/index.meeko', '<script server lang="ts">export const route = { render: "prerender" };</script><template><div class="module-probe dependency-probe">Styled module</div></template>')
}

test('module styles use consumer PostCSS, import assets and enter SSR/static hashed CSS before app overrides', { timeout: 180_000 }, async (context) => {
	const root = await tempProject(context, 'module-style-build')
	const provider = await tempProject(context, 'module-style-provider')
	await fixture(root, provider)
	for (const adapter of ['node', 'static'] as const) {
		const result = await buildProject(root, { adapter })
		const directory = adapter === 'node' ? join(result.output, 'client', 'assets') : join(result.output, 'assets')
		const files = await readdir(directory)
		const styles = files.filter((file) => file.endsWith('.css'))
		const css = (await Promise.all(styles.map((file) => readFile(join(directory, file), 'utf8')))).join('\n')
		assert.match(css, /padding-left:\s*17px/)
		assert.match(css, /border-top-width:\s*3px/)
		assert.doesNotMatch(css, /from-border-file|@import|\/@fs\//)
		assert.ok(css.search(/--cascade:\s*module/) < css.search(/--cascade:\s*app/), css)
		assert.ok(
			files.some((file) => /^marker-.*\.svg$/.test(file)),
			files.join(', '),
		)
		if (adapter === 'static') {
			const html = await readFile(join(result.output, 'index.html'), 'utf8')
			// Without app/error.meeko the default error page has its own stylesheet, which the pages do not load:
			// it is the one of the chunk that only that page reaches, and holds nothing of the module or the app.
			const unlinked = styles.filter((file) => !html.includes(file))
			assert.equal(unlinked.length, 1, unlinked.join(', '))
			assert.doesNotMatch(await readFile(join(directory, unlinked[0]!), 'utf8'), /module-probe|dependency-probe/)
		}
	}
})

test('linked module CSS has SSR links, CSS-only HMR and a processed editor snapshot', { timeout: 120_000 }, async (context) => {
	let child: ChildProcess | undefined
	let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
	const root = await tempProject(context, 'module-style-dev', async () => {
		await browser?.close()
		await stopChild(child)
	})
	const provider = await tempProject(context, 'module-style-dev-provider')
	await fixture(root, provider)
	const port = await freePort()
	const hmrPort = await freePort()
	const origin = `http://127.0.0.1:${port}`
	child = spawn(process.execPath, [join(repositoryRoot, 'dist', 'cli.js'), 'dev', root], {
		cwd: root,
		env: { ...process.env, PORT: String(port), MEEKO_HMR_PORT: String(hmrPort), MEEKO_EDITOR_BRIDGE: '0' },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	})
	let logs = ''
	child.stdout?.on('data', (chunk: Buffer) => {
		logs += chunk.toString()
	})
	child.stderr?.on('data', (chunk: Buffer) => {
		logs += chunk.toString()
	})
	await until(
		() => logs.includes(`http://localhost:${port}\n`) || child!.exitCode !== null,
		() => logs,
	)
	assert.equal(child.exitCode, null, logs)
	const html = await (await fetch(origin)).text()
	assert.match(html, /data-vite-dev-id="[^"]*styles\/main\.css"/)
	// Module sheets first and the app's last, each by its absolute path: no URL is part of another (see directStylesheetUrl).
	const linked = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)" data-vite-dev-id=/g)].map((match) => match[1]!)
	assert.equal(linked.length, 2, html)
	assert.ok(
		linked.every((href) => /^\/@fs\/[^/]/.test(href) && href.endsWith('?direct')),
		html,
	)
	assert.equal(linked[1], directStylesheetUrl(realpathSync.native(join(root, 'app/styles/main.css'))), html)
	browser = await chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' as const }), headless: true })
	const page = await browser.newPage()
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	// Kept for the diagnostic of an intermittent failure (2 in about 100 runs, at different waits, with no
	// confirmed cause): what reached the page, without reading any body until a wait fails.
	const started = Date.now()
	const events: string[] = []
	const note = (event: string) => events.push(`${Date.now() - started} ${event.replaceAll(origin, '')}`)
	page.on('response', (response) => {
		if (/\.(?:css|ts)(?:\?|$)/.test(response.url())) note(`response ${response.status()} ${response.url()}`)
	})
	page.on('requestfailed', (request) => note(`failed ${request.url()} ${request.failure()?.errorText}`))
	page.on('framenavigated', (frame) => note(`navigated ${frame.url()}`))
	page.on('console', (message) => note(`console ${message.type()} ${message.text()}`))
	page.on('websocket', (socket) => {
		note(`websocket ${socket.url()}`)
		socket.on('framereceived', (frame) => note(`frame ${String(frame.payload)}`))
		socket.on('close', () => note('websocket closed'))
	})
	/** The state of the page, the server and the disk, as a text for the report of the test. */
	const stylesheetState = async (): Promise<string> => {
		const inPage = page.evaluate(async () => {
			const probe = document.querySelector('.module-probe')
			const style = probe && getComputedStyle(probe)
			const sheets = await Promise.all(
				[...document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel=stylesheet], style')].map(async (sheet) => {
					const href = sheet.getAttribute('href')
					const served = href ? await fetch(href, { cache: 'no-store' }).then((response) => response.text(), String) : undefined
					return { tag: sheet.tagName, href, id: sheet.getAttribute('data-vite-dev-id'), rules: sheet.sheet?.cssRules.length, contents: (served ?? sheet.textContent ?? '').slice(0, 500) }
				}),
			)
			return { probe: Boolean(probe), cascade: style?.getPropertyValue('--cascade'), padding: style?.paddingLeft, background: style?.backgroundColor, sameDocument: (window as unknown as { moduleStyleState?: number }).moduleStyleState === 123, sheets }
		})
		const unanswered = new Promise<string>((done) => setTimeout(() => done('the page does not answer'), 5000).unref())
		const state = await Promise.race([inPage, unanswered]).catch(String)
		const disk = await readFile(join(root, 'app/styles/main.css'), 'utf8').catch(String)
		const snapshot = await readFile(join(root, globalStylesheetSnapshotFile), 'utf8').catch(String)
		return `stylesheet state: ${JSON.stringify({ state, disk, snapshot: snapshot.slice(0, 800), errors, events, logs: logs.slice(-2000) }, null, 1)}`
	}
	/** `page.waitForFunction`, which reports that state if it times out. */
	const styled = (check: () => unknown) =>
		page.waitForFunction(check).catch(async (error: unknown) => {
			context.diagnostic(await stylesheetState())
			throw error
		})
	await page.goto(origin)
	await styled(() => getComputedStyle(document.querySelector('.module-probe')!).paddingLeft === '17px')
	const probe = page.locator('.module-probe')
	assert.equal(await probe.evaluate((element) => getComputedStyle(element).getPropertyValue('--cascade').trim()), 'app')
	assert.equal(await probe.evaluate((element) => getComputedStyle(element).borderTopWidth), '3px')
	const links = await page.locator('link[data-vite-dev-id$="styles/main.css"]').count()
	assert.equal(links, 2, 'module and app CSS are linked once each')
	assert.equal(await page.locator('style[data-vite-dev-id$="styles/main.css"]').count(), 0, 'Vite reuses SSR links')
	await page.evaluate(() => {
		;(window as unknown as { moduleStyleState: number }).moduleStyleState = 123
	})
	await put(provider, 'styles/tokens.css', '.module-probe { background-color: rgb(50, 60, 70); }')
	await styled(() => getComputedStyle(document.querySelector('.module-probe')!).backgroundColor === 'rgb(50, 60, 70)')
	assert.equal(await page.evaluate(() => (window as unknown as { moduleStyleState?: number }).moduleStyleState), 123, 'CSS updates without a document reload')
	const snapshot = () => readFile(join(root, globalStylesheetSnapshotFile), 'utf8').catch(() => '')
	await until(
		async () => (await snapshot()).includes('50, 60, 70'),
		() => logs,
	)
	assert.match(await snapshot(), /padding-left: 17px/)
	assert.match(await snapshot(), /border-top-width: 3px/)
	// A file that a PostCSS plugin reports as a dependency is part of the sheet's graph, like an import.
	await put(provider, 'styles/border.txt', '5px')
	await styled(() => getComputedStyle(document.querySelector('.module-probe')!).borderTopWidth === '5px')
	await until(
		async () => (await snapshot()).includes('border-top-width: 5px'),
		() => logs,
	)
	assert.equal(await page.evaluate(() => (window as unknown as { moduleStyleState?: number }).moduleStyleState), 123, 'a PostCSS dependency updates without a document reload')
	// Optional app CSS may disappear and return; module CSS and the snapshot stay available.
	await rm(join(root, 'app/styles/main.css'))
	await styled(() => {
		const element = document.querySelector('.module-probe')
		return element && getComputedStyle(element).getPropertyValue('--cascade').trim() === 'module'
	})
	await until(
		async () => !/--cascade:\s*app/.test(await snapshot()) && (await snapshot()).includes('.module-probe'),
		() => logs,
	)
	await put(root, 'app/styles/main.css', '.module-probe { --cascade: restored; }')
	await styled(() => {
		const element = document.querySelector('.module-probe')
		return element && getComputedStyle(element).getPropertyValue('--cascade').trim() === 'restored'
	})
	assert.deepEqual(errors, [], logs)
})
