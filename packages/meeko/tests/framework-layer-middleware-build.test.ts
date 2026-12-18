import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { initFrameworkProject } from '../src/framework/init.ts'
import { buildProject } from '../src/framework/project.ts'
import { linkRepositoryPackages, stopChild, tempProject } from './helpers/temp-project.ts'

async function put(root: string, path: string, source: string): Promise<void> {
	const file = join(root, path)
	await mkdir(dirname(file), { recursive: true })
	await writeFile(file, source)
}

const page = (name: string): string => `<template><p>${name}</p></template>\n`

async function files(directory: string): Promise<string[]> {
	const found: string[] = []
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name)
		if (entry.isDirectory()) found.push(...(await files(path)))
		else found.push(path)
	}
	return found
}

test('the middleware and the API of a layer are checked, built and served: autoimports, the browser bundle, the server guard and the route', { timeout: 300_000 }, async (context) => {
	let child: ReturnType<typeof spawn> | undefined
	const root = await tempProject(context, 'layer-middleware-build', () => stopChild(child, 'SIGTERM'))
	await initFrameworkProject(root)
	// The `imports` of init-framework would shadow the aliases of a project with layers (they only see the project's folders).
	const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { imports?: unknown }
	delete manifest.imports
	await writeFile(join(root, 'package.json'), `${JSON.stringify(manifest, null, '\t')}\n`)
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	await put(root, 'meeko.config.ts', 'import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ layers: ["./layers/shared"], modules: [], imports: { serverDirs: [] } });\n')
	// Production needs a persistent session store: a memory store that says it is one.
	await put(
		root,
		'server/runtime.ts',
		`import { MemorySessionStore, SessionManager } from "@meekojs/meeko/server";

export default defineServerRuntime(({ production }) => {
  const memory = new MemorySessionStore();
  return { sessions: new SessionManager({ secure: false, production, store: {
    persistent: true,
    get: (id) => memory.get(id),
    set: (record) => memory.set(record),
    delete: (id) => memory.delete(id),
    replace: (oldId, record) => memory.replace(oldId, record),
    revokeFamily: (familyId) => memory.revokeFamily(familyId),
    close: () => memory.close(),
  } }) };
});
`,
	)
	// The layer: a global route middleware (it reaches the browser), a named server guard and a server middleware.
	await put(root, 'layers/shared/app/pages/shared.meeko', page('shared'))
	await put(root, 'layers/shared/app/middleware/10-banner.ts', 'export default defineRouteMiddleware(() => {\n  (globalThis as { layerBanner?: string }).layerBanner = "layer-client-marker-91b2";\n});\n')
	await put(root, 'layers/shared/server/guard.ts', 'export const guardMarker = "layer-guard-marker-5c1d";\n')
	await put(
		root,
		'layers/shared/app/middleware/guard.server.ts',
		`import { redirect } from "@meekojs/meeko/framework";
import { guardMarker } from "#server/guard";

export default defineServerRouteMiddleware(({ session, url }) => {
  if (!session.current) redirect(\`/login?next=\${encodeURIComponent(url.pathname)}&from=\${guardMarker}\`);
}, { global: false });
`,
	)
	await put(root, 'layers/shared/server/middleware/10-header.ts', 'export default defineServerMiddleware(async (request, next) => {\n  const response = await next();\n  response.headers.set("x-layer-server", "layer-server-marker-2e8a");\n  return response;\n});\n')
	// An API route of the layer, which the build used to leave out (#556).
	await put(root, 'layers/shared/server/api/products/list.get.ts', 'export default defineApiRoute({ contentType: "response", handler: () => Response.json(["layer-api-marker-7f3c"]) });\n')
	// The project's pages ask the layer for its guard.
	await put(root, 'app/pages/(dashboard)/+group.ts', 'export default defineGroup({ middleware: ["guard"] });\n')
	await put(root, 'app/pages/(dashboard)/panel.meeko', page('panel'))
	await put(root, 'app/pages/login.meeko', page('login'))
	// meeko check: the autoimports, #server/ in the layer's *.server.ts and the types of the name.
	await checkFrameworkProject(root)
	const result = await buildProject(root, { adapter: 'node' })
	const output = await files(result.output)
	const bundle = async (select: (file: string) => boolean): Promise<string> => (await Promise.all(output.filter((file) => /\.m?js$/.test(file) && select(file)).map((file) => readFile(file, 'utf8')))).join('\n')
	const browser = await bundle((file) => file.includes(join('client', 'assets')))
	assert.match(browser, /layer-client-marker-91b2/, 'the global middleware of the layer reaches the browser')
	assert.doesNotMatch(browser, /layer-guard-marker-5c1d|layer-server-marker-2e8a|guard\.server|defineServerRouteMiddleware/, 'the server files of the layer stay out of the browser bundle')
	const serverCode = await bundle((file) => !file.startsWith(join(result.output, 'client')))
	assert.match(serverCode, /layer-guard-marker-5c1d/)
	assert.match(serverCode, /layer-server-marker-2e8a/)
	assert.match(serverCode, /layer-api-marker-7f3c/)
	child = spawn(process.execPath, [join(result.output, 'index.mjs')], {
		cwd: root,
		env: { ...process.env, PORT: '0', MEEKO_HOST: '127.0.0.1' },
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
	const running = child
	const origin = await new Promise<string>((done, fail) => {
		const start = Date.now()
		const timer = setInterval(() => {
			// It listens on 127.0.0.1 and prints localhost.
			const port = /http:\/\/localhost:(\d+)\n/.exec(logs)?.[1]
			if (port) {
				clearInterval(timer)
				done(`http://127.0.0.1:${port}`)
			} else if (running.exitCode !== null) {
				clearInterval(timer)
				fail(new Error(`Server exited: ${logs}`))
			} else if (Date.now() - start > 30_000) {
				clearInterval(timer)
				fail(new Error(`Server did not listen: ${logs}`))
			}
		}, 25)
	})
	// The layer's guard protects the project's page, in SSR and in the data request of a navigation.
	for (const accept of ['text/html', 'application/meeko+json']) {
		const response = await fetch(`${origin}/panel`, { headers: { accept }, redirect: 'manual' })
		assert.equal(response.status, 302, `${accept}\n${logs}`)
		assert.equal(response.headers.get('location'), '/login?next=%2Fpanel&from=layer-guard-marker-5c1d')
		assert.equal(response.headers.get('x-layer-server'), 'layer-server-marker-2e8a', 'the server middleware of the layer wraps every response')
	}
	const shared = await fetch(`${origin}/shared`, { headers: { accept: 'text/html' } })
	assert.equal(shared.status, 200, logs)
	assert.equal(shared.headers.get('x-layer-server'), 'layer-server-marker-2e8a')
	const products = await fetch(`${origin}/api/products/list`)
	assert.equal(products.status, 200, logs)
	assert.deepEqual(await products.json(), ['layer-api-marker-7f3c'])
})
