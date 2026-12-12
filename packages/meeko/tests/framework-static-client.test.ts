import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { readPayload } from '../src/app/runtime/client-payload.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { buildProject } from '../src/framework/project.ts'
import { inlineScriptHashes } from '../src/framework/script-hashes.ts'
import { previewStatic, staticAppDiagnostics, staticFallbackRules } from '../src/framework/static-adapter.ts'
import { documentShell } from '../src/server/runtime/inline-sources.ts'
import { staticClientAppConfig, writeStaticClientApp } from './helpers/static-app.ts'
import { tempProject } from './helpers/temp-project.ts'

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

/** The JSON of the payload a Meeko document embeds. */
function payloadOf(html: string): Record<string, unknown> {
	const text = [...html.matchAll(/<script id="meeko-payload" type="application\/json">([^<]*)<\/script>/g)].at(-1)?.[1]
	assert.ok(text, 'the document has a payload')
	return JSON.parse(text) as Record<string, unknown>
}

test('staticFallbackRules follows the router: a shell for each dynamic client route and a 404 for the dynamic routes before one', () => {
	const routes = createRouteManifest([
		{ id: '/', file: 'index.meeko', layouts: [], render: 'client' },
		{ id: '/users/new', file: 'new.meeko', layouts: [], render: 'client' },
		{ id: '/users/[id]', file: 'user.meeko', layouts: [], render: 'client' },
		{ id: '/docs/[slug]', file: 'doc.meeko', layouts: [], render: 'prerender' },
		{ id: '/files/[...path]', file: 'files.meeko', layouts: [], render: 'client' },
		// After the last client route nothing can take its URLs: a host answers 404.html already.
		{ id: '/[a]/[...b]', file: 'late.meeko', layouts: [], render: 'prerender' },
	])
	assert.deepEqual(staticFallbackRules(routes), [{ route: '/docs/[slug]' }, { route: '/users/[id]', shell: 'users/[id]/index.html' }, { route: '/files/[...path]', shell: 'files/[...path]/index.html' }])
	assert.deepEqual(staticFallbackRules(createRouteManifest([{ id: '/[...rest]', file: 'rest.meeko', layouts: [], render: 'client' }])), [{ route: '/[...rest]', shell: '[...rest]/index.html' }])
	assert.deepEqual(staticFallbackRules(createRouteManifest([{ id: '/docs/[slug]', file: 'doc.meeko', layouts: [], render: 'prerender' }])), [])
})

test('a client shell payload is only valid with render: "client"', () => {
	const base = { v: 2, route: '/users/[id]', props: { params: {}, search: {} }, state: {} }
	const shell = readPayload(JSON.stringify({ ...base, render: 'client', shell: true }))
	assert.equal(shell.shell, true)
	assert.equal(readPayload(JSON.stringify({ ...base, render: 'client' })).shell, false)
	assert.throws(() => readPayload(JSON.stringify({ ...base, render: 'ssr', shell: true })), /Invalid Meeko client shell/)
	assert.throws(() => readPayload(JSON.stringify({ ...base, render: 'client', shell: 1 })), /Invalid Meeko client shell/)
})

test('the static adapter rejects with MEEK143 what a client app would need a server for, in meeko build and in the diagnostics of meeko check', { timeout: 60_000 }, async (context) => {
	const root = await tempProject(context, 'static-client-reject')
	await writeStaticClientApp(root, staticClientAppConfig)
	// A client-only app has nothing to report.
	assert.deepEqual(await staticAppDiagnostics(root, join(root, 'meeko.config.mjs')), [])
	const write = async (file: string, contents: string): Promise<void> => {
		await mkdir(join(root, ...file.split('/').slice(0, -1)), { recursive: true })
		await writeFile(join(root, ...file.split('/')), contents)
	}
	await write('app/pages/live.meeko', '<template><p>live</p></template>\n')
	await write('app/pages/feed.meeko', '<script server lang="ts">\nimport { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ render: "stream" });\n</script>\n<template><p>feed</p></template>\n')
	await write('server/api/time.get.ts', 'import { defineApiRoute } from "@meekojs/meeko/server";\n\nexport default defineApiRoute({ handler: () => ({ now: 1 }) });\n')
	await write('server/rpc/notes/list.ts', 'import { defineRpc } from "@meekojs/meeko/server";\n\nexport default defineRpc({ handler: () => [] });\n')
	await write('server/socket/chat.ts', 'import { defineSocketChannel } from "@meekojs/meeko/server";\n\nexport default defineSocketChannel({ clientToServer: {}, serverToClient: {} });\n')
	await write('server/tasks/purge.ts', 'import { defineTask } from "@meekojs/meeko/server";\n\nexport default defineTask({ every: "1h", run() {} });\n')
	await write('server/middleware/log.ts', 'export default async (request: Request, next: (request: Request) => Promise<Response>) => next(request);\n')
	const diagnostics = await staticAppDiagnostics(root, join(root, 'meeko.config.mjs'))
	assert.ok(
		diagnostics.every((diagnostic) => diagnostic.code === 'MEEK143' && diagnostic.severity === undefined),
		JSON.stringify(diagnostics),
	)
	const byFile = new Map(diagnostics.map((diagnostic) => [diagnostic.filename.slice(root.length + 1).replaceAll('\\', '/'), diagnostic.message]))
	assert.match(byFile.get('app/pages/live.meeko') ?? '', /páginas que no usan render: "prerender" ni "client": \/live \(app\/pages\/live\.meeko, "ssr"\)/)
	assert.match(byFile.get('app/pages/feed.meeko') ?? '', /\/feed \(app\/pages\/feed\.meeko, "stream"\)/)
	assert.match(byFile.get('server/api/time.get.ts') ?? '', /endpoints de API: GET \/api\/time/)
	assert.match(byFile.get('server/rpc/notes/list.ts') ?? '', /procedimientos RPC: /)
	assert.match(byFile.get('server/socket/chat.ts') ?? '', /canales Socket: chat/)
	assert.match(byFile.get('server/middleware/log.ts') ?? '', /middleware de servidor: server\/middleware\/log\.ts/)
	assert.match(byFile.get('server/tasks/purge.ts') ?? '', /tareas periódicas: purge/)
	assert.equal(diagnostics.length, 7)
	await assert.rejects(buildProject(root), (error: Error & { code?: string }) => {
		assert.equal(error.code, 'MEEK143')
		assert.match(error.message, /^MEEK143: El adaptador static genera un sitio sin servidor, pero la aplicación necesita uno:\n/)
		for (const line of [
			/- páginas que no usan render: "prerender" ni "client": .*\/feed .*\/live /,
			/- endpoints de API: GET \/api\/time \(server\/api\/time\.get\.ts\)/,
			/- procedimientos RPC: /,
			/- canales Socket: chat \(server\/socket\/chat\.ts\)/,
			/- middleware de servidor: server\/middleware\/log\.ts/,
			/render: "client", quita lo que se ejecuta en el servidor, o elige otro adaptador\.$/,
		])
			assert.match(error.message, line)
		// The client pages are not among them.
		assert.doesNotMatch(error.message, /\/users|\/files|"client"\)/)
		return true
	})
})

test('the static adapter writes a shell for each client page, the rewrites of the dynamic ones and a CSP that covers them', { timeout: 240_000 }, async (context) => {
	let server: Server | undefined
	const root = await tempProject(context, 'static-client-output', () => new Promise<void>((done) => (server ? server.close(() => done()) : done())))
	await writeStaticClientApp(root, staticClientAppConfig)
	const result = await buildProject(root)
	assert.equal(result.adapter, 'static')
	const output = await files(result.output)
	for (const file of ['index.html', 'users/[id]/index.html', 'files/[...path]/index.html', 'docs/a/index.html', 'docs/a/index.meeko.json', '404.html', '_headers', '_redirects', '_meeko/headers.conf', '_meeko/fallback.conf']) {
		assert.ok(output.includes(file), `${file} in ${output.join(', ')}`)
	}
	// A client page has no payload file: its loader runs in the browser.
	assert.ok(!output.some((file) => file !== 'docs/a/index.meeko.json' && file.endsWith('.meeko.json')), output.join(', '))
	const read = (file: string): Promise<string> => readFile(join(result.output, ...file.split('/')), 'utf8')

	// Each shell has the layouts around an empty outlet and a payload without parameters.
	const home = await read('index.html')
	assert.match(home, /<nav id="nav"><a[^>]*id="nav-home"/)
	assert.match(home, /<main id="main">(?:<!--[^>]*-->)*<\/main>/)
	assert.deepEqual(payloadOf(home), { ...payloadOf(home), route: '/', render: 'client', shell: true, url: '/', props: { params: {}, search: {} } })
	const user = await read('users/[id]/index.html')
	assert.match(user, /<main id="main">(?:<!--[^>]*-->)*<\/main>/)
	assert.doesNotMatch(user, /id="user"/)
	assert.deepEqual(payloadOf(user), { ...payloadOf(user), route: '/users/[id]', render: 'client', shell: true, props: { params: {}, search: {} } })
	assert.equal(payloadOf(await read('files/[...path]/index.html')).route, '/files/[...path]')
	// The title of a client page comes from its head in the browser: the shell has the document's.
	assert.doesNotMatch(user, /<title>/)

	// _redirects has only 200 rewrites (Cloudflare Pages supports no other rewrite status); nginx keeps the 404 of the prerendered /docs/[slug], which comes first.
	assert.equal(
		await read('_redirects'),
		[
			'# Generado por meeko build --adapter static: las URL de las rutas dinámicas render: "client" sirven su shell.',
			'/users/:id  /users/%5Bid%5D/index.html  200',
			'/files/*  /files/%5B...path%5D/index.html  200',
			'',
		].join('\n'),
	)
	assert.equal(
		await read('_meeko/fallback.conf'),
		[
			'# Generado por meeko build --adapter static; inclúyelo en la location con nombre a la que salta try_files (véase la documentación).',
			'if ($uri ~ "^/docs/[^/]+/?$") { return 404; }',
			'rewrite "^/users/[^/]+/?$" "/users/[id]/index.html" break;',
			'rewrite "^/files(?:/[^/]+)+/?$" "/files/[...path]/index.html" break;',
			'',
		].join('\n'),
	)

	// The CSP allows what Meeko writes around every shell, with the same hashes in both header files.
	const headers = await read('_headers')
	const csp = /Content-Security-Policy: (.+)\n/.exec(headers)?.[1]
	assert.ok(csp, headers)
	for (const file of ['index.html', 'users/[id]/index.html', 'files/[...path]/index.html']) {
		const hashes = inlineScriptHashes(documentShell(await read(file))).hashes
		assert.ok(hashes.length > 0, file)
		for (const hash of hashes) assert.ok(csp.includes(hash), `${hash} of ${file} in ${csp}`)
	}
	assert.ok((await read('_meeko/headers.conf')).includes(`add_header Content-Security-Policy "${csp}" always;`))

	// meeko preview applies the same rewrites as a static host.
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
	const get = async (path: string): Promise<{ status: number; route: unknown; csp: string | null }> => {
		const response = await fetch(`${origin}${path}`)
		const text = await response.text()
		return { status: response.status, route: response.status === 200 ? payloadOf(text).route : payloadOf(text).error, csp: response.headers.get('content-security-policy') }
	}
	assert.deepEqual(await get('/users/42'), { status: 200, route: '/users/[id]', csp })
	assert.deepEqual(await get('/users/42/'), { status: 200, route: '/users/[id]', csp })
	assert.deepEqual(await get('/files/a/b/c.txt'), { status: 200, route: '/files/[...path]', csp })
	assert.deepEqual(await get('/'), { status: 200, route: '/', csp })
	assert.deepEqual(await get('/docs/a'), { status: 200, route: '/docs/[slug]', csp })
	assert.deepEqual(await get('/docs/zz'), { status: 404, route: true, csp })
	assert.deepEqual(await get('/users/1/extra'), { status: 404, route: true, csp })
	for (const hidden of ['/_redirects', '/_meeko/fallback.conf']) {
		const response = await fetch(`${origin}${hidden}`)
		assert.equal(response.status, 404, hidden)
		await response.body?.cancel()
	}
})
