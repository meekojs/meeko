import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ServerApp } from '../src/framework-server.ts'

import { clientRoutesSource, discoverAppManifest } from '../src/framework/app-manifest.ts'
import { loadMeekoConfig } from '../src/framework/config.ts'
import { buildProject } from '../src/framework/project.ts'
import { createServerApp } from '../src/server/runtime/app.ts'
import { mergeDocumentConfigs } from '../src/shared/head.ts'
import { writeStaticApp } from './helpers/static-app.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

type Context = Parameters<typeof tempProject>[0]

const client = { entry: '/entry.js', css: [], preload: [] }
const page = (text: string): string => `<template><p>${text}</p></template>\n`

/** A project with a home page, `files` and the configuration `config`. */
async function project(context: Context, config: string, files: Record<string, string> = {}): Promise<string> {
	const root = await tempProject(context, 'powered-by')
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	const sources = { 'package.json': '{"name":"powered-by","private":true,"type":"module"}\n', 'meeko.config.mjs': `export default ${config};\n`, 'app/pages/index.meeko': page('home'), ...files }
	for (const [path, source] of Object.entries(sources)) {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), source)
	}
	return root
}

/** The contents of the `generator` meta tags of a document. */
const generators = (html: string): string[] => [...html.matchAll(/<meta name="generator" content="([^"]*)">/gi)].map((match) => match[1]!)

const moduleWithGenerator = {
	'modules/hello/index.ts': 'import { defineMeekoModule } from "@meekojs/meeko/framework";\nexport default defineMeekoModule({ meta: { name: "hello" }, setup(_options, meeko) { meeko.addHead({ meta: [{ name: "generator", content: "Module" }] }); } });\n',
}

for (const { name, config, files, poweredBy, expected } of [
	{ name: 'is on by default', config: '{}', poweredBy: true, expected: ['MeekoJS'] },
	{ name: 'true is the default', config: '{ poweredBy: true }', poweredBy: true, expected: ['MeekoJS'] },
	{ name: 'false removes both signals', config: '{ poweredBy: false }', poweredBy: false, expected: [] },
	{ name: 'false keeps the generator of the application', config: '{ poweredBy: false, document: { head: { meta: [{ name: "generator", content: "Own" }] } } }', poweredBy: false, expected: ['Own'] },
	{ name: 'the generator of document.head replaces it, also with a key', config: '{ document: { head: { meta: [{ name: "Generator", content: "Own", key: "own" }] } } }', poweredBy: true, expected: ['Own'] },
	{ name: 'the generator of a module replaces it', config: '{ modules: ["./modules/hello"] }', files: moduleWithGenerator, poweredBy: true, expected: ['Module'] },
]) {
	test(`poweredBy: ${name}`, { timeout: 60_000 }, async (context) => {
		const root = await project(context, config, files)
		const { manifest } = await discoverAppManifest(root, client)
		const contents = (manifest.document?.head?.meta ?? []).filter((meta) => meta.name?.toLowerCase() === 'generator').map((meta) => meta.content)
		assert.equal(manifest.poweredBy, poweredBy)
		assert.deepEqual(contents, expected)
		// The browser resolves the same head, or a navigation would remove the tag.
		const browser = /export const documentConfig = (.*);\n/.exec(await clientRoutesSource(root))?.[1]
		assert.deepEqual(browser === 'undefined' ? undefined : JSON.parse(browser!), manifest.document)
	})
}

test('poweredBy only admits a boolean', { timeout: 30_000 }, async (context) => {
	await assert.rejects(loadMeekoConfig(await project(context, '{ poweredBy: "MeekoJS 2" }')), /poweredBy debe ser un booleano/)
})

/** An application that answers `/` with `answer`, and `/file.txt` with a static file. */
async function answering(context: Context, poweredBy: boolean | undefined, answer: () => Response, headers?: Record<string, string>): Promise<ServerApp> {
	const manifest = { version: 1 as const, routes: [], errorPage: { file: '/error.meeko', layouts: [] }, server: { api: [], rpc: [] }, routeMiddleware: [], serverMiddleware: [], serverHandlers: [{ route: '/', file: '/handler.ts' }], client, poweredBy, headers }
	const app = await createServerApp({ manifest, production: false, load: async () => ({ default: answer }), assets: { get: async (path) => (path === '/file.txt' ? new Response('x') : undefined) } })
	context.after(() => app.close())
	return app
}

for (const { name, poweredBy, answer, headers, expected } of [
	{ name: 'is added to a response', poweredBy: true, answer: () => new Response('x'), expected: 'MeekoJS' },
	{ name: 'is added to a response with immutable headers', poweredBy: true, answer: () => Response.redirect('https://example.com/', 302), expected: 'MeekoJS' },
	{ name: 'does not replace the header of a handler', poweredBy: true, answer: () => new Response('x', { headers: { 'x-powered-by': 'Own' } }), expected: 'Own' },
	{ name: 'does not replace the one of server.headers', poweredBy: true, answer: () => new Response('x'), headers: { 'x-powered-by': 'Configured' }, expected: 'Configured' },
	{ name: 'is absent with false', poweredBy: false, answer: () => new Response('x'), expected: null },
	{ name: 'is absent in a manifest without the field', poweredBy: undefined, answer: () => new Response('x'), expected: null },
]) {
	test(`the X-Powered-By header ${name}`, async (context) => {
		const app = await answering(context, poweredBy, answer, headers)
		const response = await app.fetch(new Request('http://localhost/'))
		assert.equal(response.headers.get('x-powered-by'), expected)
		assert.equal(response.status, answer().status)
	})
}

test('a static file has no X-Powered-By header', async (context) => {
	const app = await answering(context, true, () => new Response('x'))
	assert.equal((await app.fetch(new Request('http://localhost/file.txt'))).headers.get('x-powered-by'), null)
})

test('the document configuration of a host keeps its idPrefix and the one of the build', () => {
	const baked = { head: { meta: [{ name: 'generator', content: 'MeekoJS' }] } }
	assert.equal(mergeDocumentConfigs(baked, { idPrefix: 'host' })?.idPrefix, 'host')
	assert.equal(mergeDocumentConfigs({ ...baked, idPrefix: 'built' }, { lang: 'es' })?.idPrefix, 'built')
})

test('a Node build identifies SSR, prerendered, error, API and layer responses once, without a version', { timeout: 180_000 }, async (context) => {
	const route = (render: string): string => `import { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ render: "${render}" });\n`
	const root = await project(context, '{ layers: ["./layers/base"] }', {
		'app/layouts/default.meeko': '<template><main><MeekoOutlet /></main></template>\n',
		'app/pages/about.meeko': page('about'),
		'app/pages/about.route.ts': route('prerender'),
		'app/pages/live.meeko': page('live'),
		'app/pages/live.route.ts': route('stream'),
		'app/pages/own.meeko': `<script lang="ts">\nimport { useHead } from "@meekojs/meeko/framework";\nuseHead({ meta: [{ name: "generator", content: "Own" }] });\n</script>\n${page('own')}`,
		'layers/base/app/pages/shared.meeko': page('shared'),
		'shared/time.ts': 'export const time = { "~standard": { version: 1, vendor: "test", validate: (value: unknown) => ({ value: value as { now: number } }), types: undefined as unknown as { input: { now: number }; output: { now: number } } } };\n',
		'server/api/time.get.ts': 'import { defineApiRoute } from "@meekojs/meeko/server";\nimport { time } from "../../shared/time";\n\nexport default defineApiRoute({ auth: "public", response: time, handler: () => ({ now: 1 }) });\n',
	})
	const { output } = await buildProject(root, { adapter: 'node' })
	const index = JSON.parse(await readFile(join(output, 'prerender', 'manifest.json'), 'utf8')) as { pages: Record<string, { file: string }> }
	assert.deepEqual(generators(await readFile(join(output, 'prerender', index.pages['/about']!.file), 'utf8')), ['MeekoJS'])
	const { createNodeApp } = (await import(pathToFileURL(join(output, 'index.mjs')).href)) as { createNodeApp(options: { prerendering: boolean }): Promise<ServerApp> }
	const app = await createNodeApp({ prerendering: true })
	context.after(() => app.close())
	// `/own` comes before other pages: what it declares stays in its own response.
	for (const [path, expected] of [
		['/', ['MeekoJS']],
		['/own', ['Own']],
		['/', ['MeekoJS']],
		['/about', ['MeekoJS']],
		['/live', ['MeekoJS']],
		['/shared', ['MeekoJS']],
		['/missing', ['MeekoJS']],
		['/api/time', []],
	] as const) {
		const response = await app.fetch(new Request(`http://localhost${path}`, { headers: { accept: path.startsWith('/api/') ? 'application/json' : 'text/html' } }))
		assert.equal(response.headers.get('x-powered-by'), 'MeekoJS', path)
		assert.deepEqual(generators(await response.text()), expected, path)
	}
})

test('a static build with poweredBy: false has neither signal', { timeout: 180_000 }, async (context) => {
	const root = await tempProject(context, 'powered-by-static')
	await writeStaticApp(root, '{ poweredBy: false, server: { adapter: "static", headerFiles: ["_headers"] } }')
	const { output } = await buildProject(root)
	assert.doesNotMatch(await readFile(join(output, '_headers'), 'utf8'), /powered-by/i)
	for (const file of ['index.html', '404.html']) assert.deepEqual(generators(await readFile(join(output, file), 'utf8')), [], file)
})
