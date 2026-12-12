import ts from '@typescript/typescript6'
import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type * as client_tsTypes from '../src/app/runtime/client.ts'
import type { ErrorPageRecord, RouteRecord } from '../src/app/runtime/router.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'
import type { DocumentConfig } from '../src/shared/head.ts'
import type { ResolvedThemeConfig } from '../src/shared/theme.ts'

import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'
import { readThemeOptionSync } from '../src/framework/config.ts'
import { buildProject } from '../src/framework/project.ts'
import { inlineScriptHashes, inlineStyleHashes } from '../src/framework/script-hashes.ts'
import { contentSecurityPolicy } from '../src/server/runtime/csp.ts'
import { themeEndpoint, themeReturnPath } from '../src/server/runtime/theme-endpoint.ts'
import { resolveThemeConfig, THEME_ENDPOINT, themeStyle } from '../src/shared/theme.ts'
import { stripMarkers } from './helpers/markers.ts'
import { staticAppConfig, writeStaticApp } from './helpers/static-app.ts'
import { createTempProject, tempProject } from './helpers/temp-project.ts'
import { themeToggleSource } from './helpers/theme-toggle.ts'
import { languageProject } from './language-server-workspace.ts'

const fileUrl = (path: string): string => pathToFileURL(resolve(path)).href
const sha256 = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`
const resolved = (value: unknown = true): ResolvedThemeConfig => resolveThemeConfig(value)!

test('the style of <head> hides every icon but the one of data-theme-choice, also for system and without the attribute', () => {
	const style = themeStyle(resolved())
	assert.equal(
		style,
		[
			':root[data-theme-choice="light"] [data-meeko-theme-icon]:not([data-meeko-theme-icon~="light"]){display:none}',
			':root[data-theme-choice="dark"] [data-meeko-theme-icon]:not([data-meeko-theme-icon~="dark"]){display:none}',
			'@media (prefers-color-scheme:light){:root:is([data-theme-choice="system"],:not([data-theme-choice])) [data-meeko-theme-icon]:not([data-meeko-theme-icon~="system"],[data-meeko-theme-icon~="system-light"]){display:none}}',
			'@media (prefers-color-scheme:dark){:root:is([data-theme-choice="system"],:not([data-theme-choice])) [data-meeko-theme-icon]:not([data-meeko-theme-icon~="system"],[data-meeko-theme-icon~="system-dark"]){display:none}}',
			':root[data-meeko-theme-changing],:root[data-meeko-theme-changing]::before,:root[data-meeko-theme-changing]::after,:root[data-meeko-theme-changing] *,:root[data-meeko-theme-changing] *::before,:root[data-meeko-theme-changing] *::after{transition:none!important}',
		].join('\n'),
	)
	// Only icon visibility and transition suppression, and nothing that could close the element.
	assert.deepEqual([...new Set(style.match(/\{[^{}]*\}/g))], ['{display:none}', '{transition:none!important}'])
	assert.doesNotMatch(style, /<\//)
	// Without system, the default theme also stands for a document without the attribute.
	assert.match(themeStyle(resolved({ themes: ['paper', 'ink'], system: false })), /^:root:is\(\[data-theme-choice="paper"\],:not\(\[data-theme-choice\]\)\)/)
	assert.throws(() => resolveThemeConfig({ attribute: 'data-theme-choice' }), /attribute no puede ser data-theme-choice/)
})

test("contentSecurityPolicy allows inline styles by their hashes, but never overrides 'unsafe-inline'", () => {
	const style = "'sha256-Ab+/0='"
	assert.equal(contentSecurityPolicy({ 'default-src': ["'self'"] }, [], [style]), `default-src 'self'; style-src 'self' ${style}`)
	assert.equal(contentSecurityPolicy({ 'style-src': ["'self'"] }, [], [style, style]), `style-src 'self' ${style}`)
	// <style> elements follow style-src-elem when there is one.
	assert.equal(contentSecurityPolicy({ 'style-src': ["'self'"], 'style-src-elem': ["'self'"] }, [], [style]), `style-src 'self'; style-src-elem 'self' ${style}`)
	// A hash would turn off 'unsafe-inline' and block style="…" attributes: the policy stays as it is.
	assert.equal(contentSecurityPolicy({ 'style-src': ["'self'", "'unsafe-inline'"] }, [], [style]), "style-src 'self' 'unsafe-inline'")
	assert.equal(contentSecurityPolicy({ 'default-src': ["'self'", "'UNSAFE-INLINE'"] }, [], [style]), "default-src 'self' 'UNSAFE-INLINE'")
	assert.equal(contentSecurityPolicy({ 'script-src': ["'self'"] }, [], [style]), "script-src 'self'", 'no style directive: styles are allowed already')
	assert.throws(() => contentSecurityPolicy({ 'default-src': ["'self'"] }, [], ['sha256-x']), /invalid style hash/)
	// inlineStyleHashes reads every <style> as the browser does, never a style attribute.
	const html = '<!doctype html><html><head><style>a{color:red}</style><style nonce="x">b{}</style></head><body><p style="color:blue"></p><template><style>c{}</style></template></body></html>'
	assert.deepEqual(inlineStyleHashes(html), [sha256('a{color:red}'), sha256('b{}'), sha256('c{}')].sort())
	assert.deepEqual(inlineScriptHashes(html).hashes, [])
})

test('POST /_meeko/theme validates the theme and the Origin, writes the cookie and returns only to this origin', async () => {
	const config = resolved({ themes: ['light', 'dark', 'sepia'] })
	const origin = 'https://example.test'
	const post = (body: string, headers: Record<string, string> = {}, url = `${origin}${THEME_ENDPOINT}`) =>
		themeEndpoint(
			config,
			new Request(url, {
				method: 'POST',
				body,
				headers: { origin, 'content-type': 'application/x-www-form-urlencoded', ...headers },
			}),
		)
	const done = await post('theme=sepia&return=%2Fdocs%3Ftab%3Da')
	assert.equal(done.status, 303)
	assert.equal(done.headers.get('location'), '/docs?tab=a')
	assert.equal(done.headers.get('set-cookie'), 'meeko-theme=sepia; Path=/; Max-Age=31536000; SameSite=Lax; Secure')
	assert.equal(done.headers.get('cache-control'), 'no-store')
	assert.equal((await themeEndpoint(config, new Request('http://localhost/_meeko/theme', { method: 'POST', body: 'theme=system', headers: { origin: 'http://localhost', 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' } }))).headers.get('set-cookie'), 'meeko-theme=system; Path=/; Max-Age=31536000; SameSite=Lax')
	// Never an open redirect: anything that is not a path of this origin goes back to /.
	for (const target of [
		'https://evil.example/',
		'//evil.example/x',
		'/\\evil.example',
		'/\tx',
		'javascript:alert(1)',
		'docs',
		'',
		// Dot segments that leave `//` at the start: a protocol-relative Location once resolved.
		'/.//evil.example',
		'/..//evil.example',
		'/a/..//evil.example/x',
		'/%2e//evil.example',
		'/%2E%2e//evil.example',
	]) {
		assert.equal(themeReturnPath(target, origin), '/', JSON.stringify(target))
		assert.equal((await post(`theme=dark&return=${encodeURIComponent(target)}`)).headers.get('location'), '/', JSON.stringify(target))
	}
	assert.equal(themeReturnPath('/a/../b?x=1#top', origin), '/b?x=1#top')
	// Only a theme of the configuration, never a value written to the cookie as it came.
	for (const body of ['theme=purple', 'theme=%22%3E%3Cscript%3E', 'return=%2F', 'theme=light%3B%20Domain%3Devil']) {
		const rejected = await post(body)
		assert.equal(rejected.status, 400, body)
		assert.equal(rejected.headers.get('set-cookie'), null, body)
	}
	assert.equal((await themeEndpoint(resolved({ system: false }), new Request(`${origin}${THEME_ENDPOINT}`, { method: 'POST', body: 'theme=system', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' } }))).status, 400)
	// CSRF: another site, a null or missing Origin cannot change the theme nor use the redirect.
	for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, { origin: '' }]) {
		const forbidden = await post('theme=dark&return=%2F', headers)
		assert.equal(forbidden.status, 403, JSON.stringify(headers))
		assert.equal(forbidden.headers.get('set-cookie'), null)
	}
	assert.equal((await post('theme=dark', { 'content-type': 'application/json' })).status, 415)
	assert.equal((await post(`theme=dark&return=/${'x'.repeat(4096)}`)).status, 413)
	const get = await themeEndpoint(config, new Request(`${origin}${THEME_ENDPOINT}`))
	assert.equal(get.status, 405)
	assert.equal(get.headers.get('allow'), 'POST')
})

/** The runtime as the compiled components import it, by file URL: one instance for pages, server and browser. */
const runtime = async () => ({
	...((await import(fileUrl('src/server/runtime/framework-render.ts'))) as typeof framework_render_tsTypes),
	...((await import(fileUrl('src/app/runtime/client.ts'))) as typeof client_tsTypes),
})

const sources: Record<string, string> = {
	'app.meeko': `<script lang="ts">
import type { Component } from "@meekojs/meeko";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
</script>
<template><div class="shell"><component is="props.outlet"></component></div></template>`,
	'toggle.meeko': themeToggleSource,
	// The 404 page of the static adapter: rendered once for /404.html, served for any missing URL.
	'error.meeko': `<script lang="ts">
import { useRoute } from "@meekojs/meeko/framework";
import * as ThemeToggle from "./toggle.meeko";
const route = useRoute();
</script>
<template><p id="where">{route.url.value}</p><ThemeToggle /></template>`,
}

async function loadModules(): Promise<{ modules: Record<string, ClientComponent>; cleanup: () => Promise<void> }> {
	const project = await createTempProject('theme-toggle-test')
	const directory = project.root
	await writeFile(join(directory, 'package.json'), '{"private":true,"type":"module"}\n')
	const runtimePath = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
	for (const [file, source] of Object.entries(sources)) {
		const code = compile(source, join(directory, file))
			.code.replaceAll(`from "@meekojs/meeko/internal"`, `from ${runtimePath('src/internal.ts')}`)
			.replaceAll('from "./toggle.meeko"', 'from "./toggle.ts"')
			.replaceAll(`from "@meekojs/meeko/framework"`, `from ${runtimePath('src/framework.ts')}`)
			.replaceAll(`from "@meekojs/meeko"`, `from ${runtimePath('src/index.ts')}`)
		await writeFile(join(directory, file.replace(/\.meeko$/, '.ts')), code)
	}
	const modules: Record<string, ClientComponent> = {}
	for (const file of Object.keys(sources)) {
		modules[file] = (await import(pathToFileURL(join(directory, file.replace(/\.meeko$/, '.ts'))).href)) as ClientComponent
	}
	return { modules, cleanup: () => project.remove() }
}

const routes: readonly RouteRecord[] = createRouteManifest([{ id: '/', file: 'toggle.meeko', layouts: ['app.meeko'] }])

async function serve(modules: Record<string, ClientComponent>, config: DocumentConfig, nonce?: string) {
	const { createFrameworkHandler } = await runtime()
	return createFrameworkHandler({
		routes,
		loadPage: async (file) => modules[file]!,
		clientEntry: '/entry.js',
		onError: () => {},
		document: { config, ...(nonce ? { nonce: () => nonce } : {}) },
	})
}

const page = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers: { accept: 'text/html', ...headers } })

/** The body HTML without the hydration markers. */
const bare = (html: string): string => stripMarkers(html)

test('SSR paints every icon and the CSS shows the choice: data-theme-choice with the cookie, the default without it', { timeout: 30_000 }, async () => {
	const { modules, cleanup } = await loadModules()
	try {
		const server = await serve(modules, { theme: resolved() }, 'n1')
		const html = await (await server(page('https://example.test/', { cookie: 'meeko-theme=dark' }))).text()
		assert.match(html, /<html data-theme="dark" data-theme-choice="dark">/)
		// The style of <head> carries the nonce of the request, like the theme script.
		assert.ok(html.includes(`<style nonce="n1">${themeStyle(resolved())}</style>`), html)
		const icons = /<span data-meeko-theme-icon="light"[^>]*>light<\/span><span data-meeko-theme-icon="dark"[^>]*>dark<\/span><span data-meeko-theme-icon="system"[^>]*>system<\/span>/
		// Every icon, each in its span: the server never picks one.
		assert.match(bare(html), icons)
		assert.match(bare(html), /aria-label="Tema: dark"/)

		// No cookie and no hint: the server does not know the choice, so it says nothing it could get wrong.
		const unknown = bare(await (await server(page('https://example.test/'))).text())
		assert.match(unknown, /<html>/)
		assert.match(unknown, /aria-label="Cambiar tema"/)
		assert.match(unknown, icons)
		// Without theme in the configuration useThemeToggle() fails with MEEK111.
		const failures: unknown[] = []
		const { createFrameworkHandler } = await runtime()
		const off = createFrameworkHandler({ routes, loadPage: async (file) => modules[file]!, onError: (error) => failures.push(error) })
		assert.equal((await off(page('https://example.test/'))).status, 500)
		assert.match(String(failures[0]), /MEEK111: useThemeToggle\(\) necesita theme/)
	} finally {
		await cleanup()
	}
})

test('useThemeToggle() gives a custom toggle the state, the ordered choices, system and whether the render knows the choice', { timeout: 30_000 }, async () => {
	const project = await createTempProject('theme-toggle-public')
	try {
		const directory = project.root
		await writeFile(join(directory, 'package.json'), '{"private":true,"type":"module"}\n')
		const source = `<script lang="ts">
import { useThemeToggle } from "@meekojs/meeko/framework";
const toggle = useThemeToggle();
</script>
<template><output>{JSON.stringify({ choice: toggle.theme.theme.value, resolved: toggle.theme.resolved.value, choices: toggle.choices, system: toggle.system ?? null, known: toggle.known.value, interactive: toggle.interactive.value, frozen: Object.isFrozen(toggle) && Object.isFrozen(toggle.choices) })}</output></template>`
		const runtimePath = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
		const code = compile(source, join(directory, 'state.meeko'))
			.code.replaceAll(`from "@meekojs/meeko/internal"`, `from ${runtimePath('src/internal.ts')}`)
			.replaceAll(`from "@meekojs/meeko/framework"`, `from ${runtimePath('src/framework.ts')}`)
			.replaceAll(`from "@meekojs/meeko"`, `from ${runtimePath('src/index.ts')}`)
		await writeFile(join(directory, 'state.ts'), code)
		const module = (await import(pathToFileURL(join(directory, 'state.ts')).href)) as ClientComponent
		const { createFrameworkHandler } = await runtime()
		const render = async (config: ResolvedThemeConfig, cookie?: string): Promise<unknown> => {
			const handler = createFrameworkHandler({
				routes: createRouteManifest([{ id: '/', file: 'state.meeko', layouts: [] }]),
				loadPage: async () => module,
				onError: (error) => {
					throw error
				},
				document: { config: { theme: config } },
			})
			const html = await (await handler(page('https://example.test/', cookie ? { cookie } : {}))).text()
			return JSON.parse(
				bare(html)
					.match(/<output[^>]*>(.*?)<\/output>/)![1]!
					.replaceAll('&quot;', '"'),
			)
		}
		assert.deepEqual(await render(resolved(), 'meeko-theme=dark'), {
			choice: 'dark',
			resolved: 'dark',
			choices: ['light', 'dark', 'system'],
			system: { light: 'light', dark: 'dark' },
			known: true,
			interactive: false,
			frozen: true,
		})
		// Without the cookie the server does not know the choice; without system there is no "system".
		assert.deepEqual(await render(resolved({ themes: ['light', 'dark', 'sepia'], system: false })), {
			choice: 'light',
			resolved: 'light',
			choices: ['light', 'dark', 'sepia'],
			system: null,
			known: false,
			interactive: false,
			frozen: true,
		})
	} finally {
		await project.remove()
	}
})

test('the page handler serves POST /_meeko/theme only with theme, and the next document has the new theme', { timeout: 30_000 }, async () => {
	const { modules, cleanup } = await loadModules()
	try {
		const server = await serve(modules, { theme: resolved() })
		const response = await server(
			new Request(`https://example.test${THEME_ENDPOINT}`, {
				method: 'POST',
				body: 'theme=light&return=%2F%3Fx%3D1',
				headers: { origin: 'https://example.test', 'content-type': 'application/x-www-form-urlencoded' },
			}),
		)
		assert.equal(response.status, 303)
		assert.equal(response.headers.get('location'), '/?x=1')
		assert.ok(response.headers.get('x-request-id'))
		const cookie = response.headers.get('set-cookie')!.split(';')[0]!
		assert.match(await (await server(page('https://example.test/?x=1', { cookie }))).text(), /<html data-theme="light" data-theme-choice="light">/)
		assert.equal((await server(new Request(`https://example.test${THEME_ENDPOINT}`, { method: 'POST', body: 'theme=dark', headers: { origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' } }))).status, 403)
		// Without theme there is no endpoint: a POST is a page request, which only GET and HEAD reach.
		const off = await serve(modules, {})
		assert.equal((await off(new Request(`https://example.test${THEME_ENDPOINT}`, { method: 'POST', body: 'theme=dark', headers: { origin: 'https://example.test', 'content-type': 'application/x-www-form-urlencoded' } }))).status, 405)
	} finally {
		await cleanup()
	}
})

/** Apps and windows that a test opened; `closeAll` releases them even after a failed assertion. */
const opened: (() => void)[] = []
function closeAll(): void {
	for (const close of opened.splice(0).reverse()) {
		try {
			close()
		} catch {
			/* Already released by the test. */
		}
	}
}

async function boot(modules: Record<string, ClientComponent>, options: { cookie?: string; serverCookie?: string; dark?: boolean }) {
	const { mountClientApp } = await runtime()
	const config: DocumentConfig = { theme: resolved() }
	const server = await serve(modules, config)
	const browser = new HappyWindow({ url: 'https://example.test/', settings: { device: { prefersColorScheme: options.dark ? 'dark' : 'light' } } })
	if (options.cookie) browser.document.cookie = options.cookie
	const serverCookie = options.serverCookie ?? options.cookie
	browser.document.write(await (await server(page('https://example.test/', serverCookie ? { cookie: serverCookie } : {}))).text())
	const mutations: string[] = []
	const observer = new browser.MutationObserver((records) => {
		for (const record of records) mutations.push(record.type === 'attributes' ? `${(record.target as unknown as Element).localName}@${record.attributeName}` : record.type)
	})
	observer.observe(browser.document.getElementById('app')!, { subtree: true, childList: true, characterData: true, attributes: true })
	const errors: unknown[] = []
	const app = await mountClientApp({
		routes,
		document: config,
		root: browser.document.getElementById('app') as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		serverData: true,
		fetch: ((input: RequestInfo | URL, init?: RequestInit) => server(new Request(input, init))) as typeof fetch,
		onError: (error) => {
			errors.push(error)
		},
		browser: browser as unknown as Window,
	})
	const hydration = mutations.splice(0)
	opened.push(
		() => browser.happyDOM.abort(),
		() => app.dispose(),
		() => observer.disconnect(),
	)
	const document = browser.document
	const root = document.documentElement
	const toggle = document.querySelector('form.toggle')!
	return { browser, document, root, toggle, hydration, errors }
}

test('hydration changes nothing visible, and with JavaScript the form changes the theme at once', { timeout: 30_000 }, async () => {
	const { modules, cleanup } = await loadModules()
	try {
		// With the cookie the server knew everything: hydration writes nothing.
		const known = await boot(modules, { cookie: 'meeko-theme=dark' })
		assert.deepEqual(known.hydration, [])
		assert.equal(known.root.getAttribute('data-theme-choice'), 'dark')
		// The submit is intercepted: no navigation, the theme of the next choice right away.
		;(known.toggle.querySelector('button') as unknown as HTMLButtonElement).click()
		assert.equal(known.root.getAttribute('data-theme-choice'), 'system')
		assert.equal(known.root.getAttribute('data-theme'), 'light')
		assert.match(known.document.cookie, /meeko-theme=system/)
		assert.equal(known.toggle.querySelector('button')!.getAttribute('aria-label'), 'Tema: system')
		assert.equal(known.toggle.querySelector('input[name=theme]')!.getAttribute('value'), 'light')
		assert.equal(known.browser.location.href, 'https://example.test/')
		assert.deepEqual(known.errors, [])
		closeAll()

		// A prerendered page or a request without the cookie: the server rendered the default (system),
		// the browser kept dark. The icons stay; only attributes that nothing paints catch up.
		const stored = await boot(modules, { cookie: 'meeko-theme=dark', serverCookie: '' })
		assert.deepEqual([...new Set(stored.hydration)].sort(), ['button@aria-label', 'input@value'])
		assert.equal(stored.toggle.querySelector('button')!.getAttribute('aria-label'), 'Tema: dark')
		assert.equal(stored.root.getAttribute('data-theme-choice'), 'dark')
		assert.deepEqual(stored.errors, [])
	} finally {
		closeAll()
		await cleanup()
	}
})

test('a page rendered for one URL hydrates under another: the static 404.html at any URL and a prerendered page with a query', { timeout: 30_000 }, async () => {
	const { modules, cleanup } = await loadModules()
	try {
		const { createFrameworkHandler, mountClientApp } = await runtime()
		const config: DocumentConfig = { theme: resolved() }
		const errorPage: ErrorPageRecord = { file: 'error.meeko', layouts: ['app.meeko'] }
		const server = createFrameworkHandler({ routes, errorPage, loadPage: async (file) => modules[file]!, clientEntry: '/entry.js', onError: () => {}, document: { config } })
		/** The document that the server rendered for `rendered`, hydrated in a browser at `visited`. */
		const visit = async (rendered: string, visited: string) => {
			const response = await server(page(rendered))
			const browser = new HappyWindow({ url: visited })
			browser.document.write(await response.text())
			opened.push(() => browser.happyDOM.abort())
			const errors: unknown[] = []
			const app = await mountClientApp({
				routes,
				errorPage,
				document: config,
				root: browser.document.getElementById('app') as unknown as Element,
				payload: browser.document.getElementById('meeko-payload')!.textContent!,
				loadPage: async (file) => modules[file]!,
				serverData: true,
				fetch: ((input: RequestInfo | URL, init?: RequestInit) => server(new Request(input, init))) as typeof fetch,
				onError: (error) => {
					errors.push(error)
				},
				browser: browser as unknown as Window,
			})
			opened.push(() => app.dispose())
			const returns = [...browser.document.querySelectorAll('input[name=return]')].map((input) => input.getAttribute('value'))
			return { status: response.status, browser, document: browser.document, returns, errors }
		}

		// The static adapter renders app/error.meeko for /404.html; the host serves it for any missing
		// file. Hydration starts from the URL the server rendered and then takes the browser's.
		const missing = await visit('https://example.test/404.html', 'https://example.test/cualquier-cosa?x=1#top')
		assert.equal(missing.status, 404)
		assert.deepEqual(missing.errors, [])
		assert.equal(missing.document.getElementById('where')!.textContent, '/cualquier-cosa?x=1#top')
		// Without JavaScript the theme form would return to the page the visitor is on.
		assert.deepEqual(missing.returns, ['/cualquier-cosa?x=1#top'])
		closeAll()

		// A static host ignores the query string: the prerendered page of / answers /?utm=mail.
		const query = await visit('https://example.test/', 'https://example.test/?utm=mail')
		assert.equal(query.status, 200)
		assert.deepEqual(query.errors, [])
		assert.deepEqual(query.returns, ['/?utm=mail'])
		// The URL of the payload is a path of this origin, without a fragment.
		const payload = JSON.parse(query.document.getElementById('meeko-payload')!.textContent!) as Record<string, unknown>
		assert.equal(payload.url, '/')
		for (const url of ['https://evil.example/', 'evil', '/#x', 7]) {
			await assert.rejects(
				mountClientApp({
					routes,
					root: query.document.getElementById('app') as unknown as Element,
					payload: { ...payload, url },
					loadPage: async (file) => modules[file]!,
					browser: query.browser as unknown as Window,
				}),
				/Invalid Meeko payload URL/,
				JSON.stringify(url),
			)
		}
	} finally {
		closeAll()
		await cleanup()
	}
})

test('a cookie that the server wrote without JavaScript reaches localStorage on the next load', { timeout: 30_000 }, async () => {
	const { modules, cleanup } = await loadModules()
	try {
		const { mountClientApp } = await runtime()
		const config: DocumentConfig = { theme: resolved() }
		const server = await serve(modules, config)
		const browser = new HappyWindow({ url: 'https://example.test/' })
		browser.localStorage.setItem('meeko-theme', 'light')
		browser.document.cookie = 'meeko-theme=dark'
		browser.document.write(await (await server(page('https://example.test/', { cookie: 'meeko-theme=dark' }))).text())
		const app = await mountClientApp({
			routes,
			document: config,
			root: browser.document.getElementById('app') as unknown as Element,
			payload: browser.document.getElementById('meeko-payload')!.textContent!,
			loadPage: async (file) => modules[file]!,
			serverData: true,
			fetch: ((input: RequestInfo | URL, init?: RequestInit) => server(new Request(input, init))) as typeof fetch,
			browser: browser as unknown as Window,
		})
		opened.push(
			() => browser.happyDOM.abort(),
			() => app.dispose(),
		)
		assert.equal(browser.localStorage.getItem('meeko-theme'), 'dark')
	} finally {
		closeAll()
		await cleanup()
	}
})

test('the editor types useTheme() with the themes of meeko.config.ts before meeko check generates them', { timeout: 60_000 }, async () => {
	// As in a project of `meeko init`, the tsconfig does not include .meeko/types/routes.d.ts, which
	// does not exist before the first meeko check or meeko dev.
	const pageWith = (choice: string): string => `<script lang="ts">\nconst theme = useTheme();\ntheme.set("${choice}");\n</script>\n<template><p>x</p></template>`
	const workspace = await languageProject('lsp-theme-config-', {
		'meeko.config.ts': 'export default {};\n',
		'app/pages/index.meeko': pageWith('light'),
	})
	try {
		// [configuration, choices it accepts, choices it rejects]
		const cases: Array<[string, string[], string[]]> = [
			['export default defineMeekoConfig({ theme: { themes: ["light", "dark", "sepia"] } });\n', ['sepia', 'system'], ['purple']],
			['export default { theme: true };\n', ['dark', 'system'], ['sepia']],
			// A theme that only running the configuration tells stays string.
			['const theme = true;\nexport default { theme };\n', ['purple'], []],
		]
		for (const [config, accepted, rejected] of cases) {
			await writeFile(workspace.file('meeko.config.ts'), config)
			workspace.project.filesChanged([workspace.file('meeko.config.ts')])
			for (const choice of [...accepted, ...rejected]) {
				const opened = await workspace.open('app/pages/index.meeko', pageWith(choice))
				const errors = workspace.project.service.getSemanticDiagnostics(opened.component.virtualFilename)
				assert.equal(errors.length > 0, rejected.includes(choice), `${config}${choice}: ${errors.map((item) => ts.flattenDiagnosticMessageText(item.messageText, ' ')).join()}`)
			}
		}
	} finally {
		await workspace.dispose()
	}
})

test('readThemeOptionSync reads a literal theme of meeko.config.* without running it', async () => {
	const project = await createTempProject('theme-option')
	try {
		const cases: Array<[string, unknown]> = [
			['export default { theme: true };\n', true],
			['export default defineMeekoConfig({ theme: { themes: ["paper", "ink"], system: false, default: "ink" } as const });\n', { themes: ['paper', 'ink'], system: false, default: 'ink' }],
			['export default { theme: false };\n', false],
			['export default { site: "https://example.com" };\n', undefined],
			['const themes = ["a"];\nexport default { theme: { themes } };\n', undefined],
			['export default { theme: { themes: [...base, "b"] } };\n', undefined],
		]
		for (const [config, expected] of cases) {
			await writeFile(join(project.root, 'meeko.config.ts'), config)
			assert.deepEqual(readThemeOptionSync(project.root), expected, config)
		}
	} finally {
		await project.remove()
	}
})

test("the static adapter allows the theme style by its hash in a CSP without 'unsafe-inline'", { timeout: 180_000 }, async (context) => {
	const root = await tempProject(context, 'theme-toggle-static')
	const strict = staticAppConfig.replace('sitemap: true,', 'sitemap: true,\n  theme: true,').replace(`"style-src": ["'self'", "'unsafe-inline'"]`, `"style-src": ["'self'"]`)
	assert.notEqual(strict, staticAppConfig)
	await writeStaticApp(root, strict)
	await writeFile(join(root, 'app', 'pages', 'index.meeko'), themeToggleSource)
	const result = await buildProject(root)
	const html = await readFile(join(result.output, 'index.html'), 'utf8')
	const style = themeStyle(resolved())
	assert.ok(html.includes(`<style>${style}</style>`), html)
	// A prerendered page is the same for everyone: no data-theme-choice, the script writes it.
	assert.match(html, /^<!doctype html><html lang="es"><head>/)
	const headers = await readFile(join(result.output, '_headers'), 'utf8')
	assert.match(headers, new RegExp(`style-src 'self'[^\\n]*${sha256(style).replace(/[+/]/g, '\\$&')}`))
	const index = JSON.parse(await readFile(join(root, '.meeko', 'build', 'prerender', 'manifest.json'), 'utf8')) as { pages: Record<string, { styleHashes?: string[] }> }
	assert.ok(index.pages['/']?.styleHashes?.includes(sha256(style)), JSON.stringify(index.pages['/']))
})
