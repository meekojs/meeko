import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { buildProject } from '../src/framework/project.ts'
import { inlineScriptHashes } from '../src/framework/script-hashes.ts'
import { previewStatic, staticAppDiagnostics } from '../src/framework/static-adapter.ts'
import { ROUTE_PRELOAD_SCRIPT } from '../src/server/runtime/module-preload.ts'
import { staticAppConfig, writeStaticApp } from './helpers/static-app.ts'
import { tempProject } from './helpers/temp-project.ts'

const sha256 = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`

async function files(directory: string): Promise<string[]> {
	return (await readdir(directory, { recursive: true, withFileTypes: true }))
		.filter((entry) => entry.isFile())
		.map((entry) =>
			join(entry.parentPath, entry.name)
				.slice(directory.length + 1)
				.replaceAll('\\', '/'),
		)
		.sort()
}

test('the static adapter rejects what needs a server and a URL it cannot know, before building', { timeout: 60_000 }, async (context) => {
	const root = await tempProject(context, 'static-reject')
	await writeStaticApp(root, staticAppConfig)
	await writeFile(join(root, 'app', 'pages', 'live.meeko'), '<template><p>live</p></template>\n')
	await mkdir(join(root, 'server', 'api'), { recursive: true })
	await writeFile(join(root, 'server', 'api', 'time.get.ts'), 'import { defineApiRoute } from "@meekojs/meeko/server";\n\nexport default defineApiRoute({ handler: () => ({ now: 1 }) });\n')
	await assert.rejects(buildProject(root), (error: Error) => {
		assert.match(error.message, /El adaptador static genera un sitio sin servidor/)
		assert.match(error.message, /páginas que no usan render: "prerender" ni "client": \/live \(app\/pages\/live\.meeko, "ssr"\)/)
		assert.match(error.message, /endpoints de API: GET \/api\/time \(server\/api\/time\.get\.ts\)/)
		return true
	})
	await writeFile(join(root, 'meeko.config.mjs'), 'export default { document: { seo: true }, sitemap: true, server: { adapter: "static" } };\n')
	await assert.rejects(buildProject(root, { adapter: 'node' }), /sitemap y document\.seo \(canonical y og:url\) necesitan la URL pública del sitio/)
})

test('the static adapter rejects a page with definePage({ headers }), which one set of headers for every path would lose', { timeout: 180_000 }, async (context) => {
	const root = await tempProject(context, 'static-page-headers')
	await writeStaticApp(root, staticAppConfig)
	await writeFile(join(root, 'app', 'pages', 'index.route.ts'), 'import { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ render: "prerender", headers: { frameAncestors: "none" } });\n')
	await assert.rejects(buildProject(root), /no puede aplicar definePage\(\{ headers \}\) de \/ \(app\/pages\/index\.meeko\)/)
})

test('meeko check reports with MEEK143 the pages that declare definePage({ headers }) with the static adapter, without running them', { timeout: 60_000 }, async (context) => {
	const root = await tempProject(context, 'static-page-headers-check')
	await writeStaticApp(root, staticAppConfig)
	const configFile = join(root, 'meeko.config.mjs')
	assert.deepEqual(await staticAppDiagnostics(root, configFile), [])
	// Options in a sidecar, in a constant of it and in a `<script server>` block; a page without headers stays out.
	await writeFile(join(root, 'app', 'pages', 'consent.meeko'), '<template><p>consent</p></template>\n')
	await writeFile(join(root, 'app', 'pages', 'consent.route.ts'), 'import { definePage } from "@meekojs/meeko/framework";\n\nconst headers = { frameAncestors: "none" } as const;\nexport const route = definePage({ render: "prerender", headers });\n')
	await writeFile(join(root, 'app', 'pages', 'docs', '[slug].route.ts'), 'import { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ render: "prerender", prerenderEntries: [{ slug: "a" }], headers: { frameAncestors: "none" } });\n')
	await writeFile(join(root, 'app', 'pages', 'block.meeko'), '<script server lang="ts">\nimport { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ render: "prerender", headers: { frameAncestors: "self" } });\n</script>\n<template><p>block</p></template>\n')
	const diagnostics = await staticAppDiagnostics(root, configFile)
	assert.deepEqual(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.filename.slice(root.length + 1).replaceAll('\\', '/')]).sort(), [
		['MEEK143', 'app/pages/block.meeko'],
		['MEEK143', 'app/pages/consent.route.ts'],
		['MEEK143', 'app/pages/docs/[slug].route.ts'],
	])
	for (const diagnostic of diagnostics) assert.match(diagnostic.message, /no puede aplicar definePage\(\{ headers \}\)/)
})

test('the static adapter writes a site for any static host, with 404.html, sitemap, robots and the CSP of its inline scripts', { timeout: 180_000 }, async (context) => {
	let server: Server | undefined
	const root = await tempProject(context, 'static-output', () => new Promise<void>((done) => (server ? server.close(() => done()) : done())))
	await writeStaticApp(root, staticAppConfig)
	const result = await buildProject(root)
	assert.deepEqual(result, { adapter: 'static', output: join(root, '.meeko', 'output', 'static') })
	const output = await files(result.output)
	for (const file of [
		'index.html',
		'index.meeko.json',
		'docs/a/index.html',
		'docs/a/index.meeko.json',
		'docs/b/index.html',
		'docs/b/index.meeko.json',
		'404.html',
		'sitemap.xml',
		'robots.txt',
		'_headers',
		'_meeko/headers.conf',
		'hello.txt',
	])
		assert.ok(output.includes(file), `${file} in ${output.join(', ')}`)
	assert.ok(output.some((file) => /^assets\/.+\.js$/.test(file)))
	assert.ok(!output.some((file) => file.startsWith('.vite/') || file === 'manifest.json' || file.startsWith('prerender/')), output.join(', '))
	const read = (file: string): Promise<string> => readFile(join(result.output, ...file.split('/')), 'utf8')
	const home = await read('index.html')
	assert.match(home, /<link rel="canonical" href="https:\/\/example\.com\/">/)
	const doc = await read('docs/a/index.html')
	assert.match(doc, /<title>Doc a · Test<\/title>/)
	assert.match(doc, /<meta property="og:url" content="https:\/\/example\.com\/docs\/a">/)
	assert.match(doc, /<meta property="og:title" content="Doc a · Test">/)
	assert.match(doc, /<meta property="og:description" content="About a">/)
	assert.equal(JSON.parse(await read('docs/a/index.meeko.json')).route, '/docs/[slug]')
	const notFound = await read('404.html')
	assert.match(notFound, /<p id="error"(?: data-meeko="\d+")?>(?:<!--[^>]*-->)?404/)
	assert.match(notFound, /"error":true/)
	assert.doesNotMatch(notFound, /canonical|og:url/)
	assert.equal(
		await read('sitemap.xml'),
		[
			'<?xml version="1.0" encoding="UTF-8"?>',
			'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
			'  <url><loc>https://example.com/</loc></url>',
			'  <url><loc>https://example.com/docs/a</loc></url>',
			'  <url><loc>https://example.com/docs/b</loc></url>',
			'</urlset>',
			'',
		].join('\n'),
	)
	assert.equal(await read('robots.txt'), 'User-agent: *\nDisallow: /private/\n\nSitemap: https://example.com/sitemap.xml\n')
	// The route preload script is the same in every page and in 404.html: one hash allows it everywhere.
	const csp = `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; script-src 'self' ${[sha256('window.boot = 1'), sha256(ROUTE_PRELOAD_SCRIPT)].sort().join(' ')}`
	assert.equal(await read('_headers'), `# Generado por meeko build --adapter static.\n/*\n  X-Powered-By: MeekoJS\n  Content-Security-Policy: ${csp}\n  X-Content-Type-Options: nosniff\n`)
	assert.match(await read('_meeko/headers.conf'), new RegExp(`add_header Content-Security-Policy "${csp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" always;\nadd_header X-Content-Type-Options "nosniff" always;\n$`))
	// The client of a static build reads each page's payload file.
	const bundles = await Promise.all(output.filter((file) => file.endsWith('.js')).map(read))
	assert.ok(bundles.some((code) => code.includes('index.meeko.json')))
	// The static entry has its own file: the entry that `meeko dev` and `meeko check` share keeps
	// negotiating Accept, so a static build during dev does not send navigation to payload files.
	const sharedEntry = await readFile(join(root, '.meeko', 'generated', 'entry-client.ts'), 'utf8')
	assert.match(sharedEntry, /serverData: true,/)
	assert.doesNotMatch(sharedEntry, /serverData: "static"/)
	assert.match(await readFile(join(root, '.meeko', 'build', 'entry-client-static.ts'), 'utf8'), /serverData: "static",/)

	// meeko preview answers like a static host, with the headers of the build.
	const previous = { port: process.env.MEEKO_PORT, host: process.env.MEEKO_HOST }
	process.env.MEEKO_PORT = '0'
	process.env.MEEKO_HOST = '127.0.0.1'
	try {
		server = await previewStatic(root)
	} finally {
		if (previous.port === undefined) delete process.env.MEEKO_PORT
		else process.env.MEEKO_PORT = previous.port
		if (previous.host === undefined) delete process.env.MEEKO_HOST
		else process.env.MEEKO_HOST = previous.host
	}
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	const page = await fetch(`${origin}/docs/a`)
	assert.equal(page.status, 200)
	assert.equal(page.headers.get('content-security-policy'), csp)
	assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
	assert.match(await page.text(), /<p id="doc"(?: data-meeko="\d+")?>(?:<!--[^>]*-->)?a</)
	const payload = await fetch(`${origin}/docs/a/index.meeko.json`)
	assert.equal(payload.headers.get('content-type'), 'application/json; charset=utf-8')
	assert.equal(((await payload.json()) as { route: string }).route, '/docs/[slug]')
	const missing = await fetch(`${origin}/docs/zz`)
	assert.equal(missing.status, 404)
	assert.match(await missing.text(), /<p id="error"(?: data-meeko="\d+")?>(?:<!--[^>]*-->)?404/)
	for (const hidden of ['/_headers', '/_meeko/headers.conf', '/..%2fpackage.json', '/%2e%2e/package.json']) {
		const response = await fetch(`${origin}${hidden}`)
		assert.equal(response.status, 404, hidden)
		await response.body?.cancel()
	}
	assert.equal(await (await fetch(`${origin}/hello.txt`)).text(), 'hello\n')
})

test('with sitemap and robots, the Node output serves both from its asset manifest and the prerender index has the script hashes', { timeout: 180_000 }, async (context) => {
	const root = await tempProject(context, 'node-sitemap')
	await writeStaticApp(root, '{ site: "https://example.com", sitemap: true, robots: true, document: { head: { script: [{ children: "window.boot = 1" }] } } }')
	await unlink(join(root, 'app', 'error.meeko'))
	await writeFile(join(root, 'app', 'pages', 'broken.meeko'), '<script server lang="ts">export const value = (() => { throw new Error("private failure") })()</script><template><p>Broken</p></template>')
	const result = await buildProject(root, { adapter: 'node' })
	const index = JSON.parse(await readFile(join(result.output, 'prerender', 'manifest.json'), 'utf8')) as { pages: Record<string, { scriptHashes?: string[] }> }
	assert.deepEqual(Object.keys(index.pages).sort(), ['/', '/docs/a', '/docs/b'])
	assert.deepEqual(index.pages['/']?.scriptHashes, [sha256('window.boot = 1'), sha256(ROUTE_PRELOAD_SCRIPT)].sort())
	const { createNodeApp } = (await import(`${pathToFileURL(join(result.output, 'index.mjs')).href}?test=${Date.now()}`)) as { createNodeApp(options: { prerendering: boolean }): Promise<{ fetch(request: Request): Promise<Response>; close(): Promise<void> }> }
	// Production needs a persistent session store; the asset reader is the same while prerendering.
	const app = await createNodeApp({ prerendering: true })
	try {
		const missing = await app.fetch(new Request('http://localhost/missing', { headers: { accept: 'text/html' } }))
		assert.equal(missing.status, 404)
		assert.match(await missing.text(), /Page not found/)

		const broken = await app.fetch(new Request('http://localhost/broken', { headers: { accept: 'text/html' } }))
		assert.equal(broken.status, 500)
		const errorHtml = await broken.text()
		assert.match(errorHtml, /Something went wrong/)
		assert.doesNotMatch(errorHtml, /private failure/)
		const sitemap = await app.fetch(new Request('http://localhost/sitemap.xml'))
		assert.equal(sitemap.status, 200)
		assert.equal(sitemap.headers.get('content-type'), 'application/xml; charset=utf-8')
		assert.match(await sitemap.text(), /<loc>https:\/\/example\.com\/docs\/b<\/loc>/)
		const robots = await app.fetch(new Request('http://localhost/robots.txt'))
		assert.equal(await robots.text(), 'User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n')
		// The client of a server build keeps negotiating Accept.
		const page = await app.fetch(new Request('http://localhost/docs/a', { headers: { accept: 'application/meeko+json' } }))
		assert.equal(page.headers.get('content-type'), 'application/meeko+json; charset=utf-8')
		await page.body?.cancel()
	} finally {
		await app.close()
	}
})

test('the static adapter builds a default 404 page without app/error.meeko', { timeout: 180_000 }, async (context) => {
	const root = await tempProject(context, 'static-default-error')
	await writeStaticApp(root, staticAppConfig)
	await unlink(join(root, 'app', 'error.meeko'))

	const result = await buildProject(root)
	const html = await readFile(join(result.output, '404.html'), 'utf8')
	assert.match(html, /<h1[^>]*>Page not found<\/h1>/)
	assert.match(html, /href="\/"[^>]*>Back to home<\/a>/)
	assert.match(html, /"error":true/)
})

test('server.inlineScripts: false writes every page without inline scripts, and those of the theme and the head as files', { timeout: 180_000 }, async (context) => {
	const root = await tempProject(context, 'static-inline-scripts')
	const config = (server: string): string => `{ theme: true, document: { head: { script: [{ children: "window.boot = 1", defer: true }, { type: "application/ld+json", children: "{}" }] } }, server: { adapter: "static", ${server} } }`
	await writeStaticApp(root, config('inlineScripts: false, headerFiles: ["_headers"], contentSecurityPolicy: { "script-src": ["\'self\'"] }'))
	const { output } = await buildProject(root)
	const pages = (await files(output)).filter((file) => file.endsWith('.html'))
	assert.deepEqual(pages, ['404.html', 'docs/a/index.html', 'docs/b/index.html', 'index.html'])
	for (const page of pages) {
		const html = await readFile(join(output, page), 'utf8')
		assert.deepEqual(inlineScriptHashes(html), { hashes: [], unhashable: [] }, page)
		const [, theme] = /<head>.*<script src="\/(assets\/theme-\w+\.js)"><\/script>.*<\/head>/s.exec(html) ?? []
		assert.match(await readFile(join(output, theme!), 'utf8'), /prefers-color-scheme/, page)
		const [, boot] = /<script src="\/(assets\/inline-\w+\.js)"><\/script>/.exec(html) ?? []
		assert.equal(await readFile(join(output, boot!), 'utf8'), 'window.boot = 1', page)
		assert.match(html, /<script type="application\/ld\+json">\{\}<\/script>/, 'a data block stays')
	}
	assert.match(await readFile(join(output, '_headers'), 'utf8'), /Content-Security-Policy: script-src 'self'\n/)

	await writeFile(join(root, 'app', 'pages', 'index.meeko'), '<script lang="ts">\nuseHead({ script: [{ children: "window.late = 1" }] });\n</script>\n<template><p>Inicio</p></template>\n')
	await assert.rejects(buildProject(root), /server\.inlineScripts: false no admite JavaScript en línea.*\n- index\.html: <script>window\.late = 1$/)
})
