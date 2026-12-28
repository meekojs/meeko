import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rename, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { prepareFrameworkTypes } from '../src/framework/check-project.ts'
import { assetManifest, buildProject } from '../src/framework/project.ts'
import { createNodeAssetReader } from '../src/node.ts'
import { writeFrameworkApp } from './helpers/framework-app.ts'
import { removeDirectory } from './helpers/remove-directory.ts'
import { repositoryRoot, stopChild, tempProject } from './helpers/temp-project.ts'

test('asset keys match the URL pathname browsers request and only Vite build files are immutable', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'meeko-asset-keys-'))
	try {
		await mkdir(join(directory, 'assets'))
		await mkdir(join(directory, '.vite'))
		// File name -> the href an author writes for it.
		const links: Record<string, string> = {
			'a@2x.png': '/a@2x.png',
			'a+b.txt': '/a+b.txt',
			'a b.txt': '/a b.txt',
			'café ñ.txt': '/café ñ.txt',
			'100%.txt': '/100%25.txt',
			'q#x.txt': '/q%23x.txt',
			'assets/plain.png': '/assets/plain.png',
			'assets/entry-abc.js': '/assets/entry-abc.js',
		}
		for (const name of Object.keys(links)) await writeFile(join(directory, ...name.split('/')), `content of ${name}`)
		await writeFile(join(directory, '.vite', 'manifest.json'), '{}')
		const assets = await assetManifest(directory, { '.meeko/generated/entry-client.ts': { file: 'assets/entry-abc.js' } })
		assert.deepEqual(Object.keys(assets).sort(), [
			'/100%25.txt',
			'/a%20b.txt',
			'/a+b.txt',
			'/a@2x.png',
			'/assets/entry-abc.js',
			'/assets/plain.png',
			'/caf%C3%A9%20%C3%B1.txt',
			'/q%23x.txt',
		])
		const reader = createNodeAssetReader({ root: directory, assets })
		for (const [name, link] of Object.entries(links)) {
			const request = new Request(new URL(link, 'http://local.test'))
			const response = await reader.get(new URL(request.url).pathname, request)
			assert.equal(response?.status, 200, name)
			assert.equal(await response?.text(), `content of ${name}`)
		}
		assert.equal(assets['/assets/entry-abc.js']?.immutable, true)
		assert.equal(assets['/assets/plain.png']?.immutable, undefined, 'public/assets files are not content-hashed')
		assert.equal(assets['/a@2x.png']?.immutable, undefined)
	} finally {
		await removeDirectory(directory)
	}
})

async function files(directory: string): Promise<string[]> {
	const found: string[] = []
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name)
		if (entry.isDirectory()) found.push(...(await files(path)))
		else found.push(path)
	}
	return found
}

test('the built Node output serves prerendered pages and assets without the source tree', { timeout: 60_000 }, async (context) => {
	let child: ReturnType<typeof spawn> | undefined
	const root = await tempProject(context, 'node-output', () => stopChild(child, 'SIGTERM'))
	const repository = repositoryRoot
	await writeFrameworkApp(root)
	const homePage = join(root, 'app', 'pages', 'index.meeko')
	await writeFile(homePage, (await readFile(homePage, 'utf8')).replace('definePage({ render: "prerender" })', 'definePage({ render: "prerender", headers: { frameAncestors: "self" } })'))
	await mkdir(join(root, 'server'), { recursive: true })
	await writeFile(
		join(root, 'server', 'runtime.ts'),
		`import { defineServerRuntime, MemorySessionStore, SessionManager } from "@meekojs/meeko/server";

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
	await mkdir(join(root, 'server', 'middleware'), { recursive: true })
	await writeFile(
		join(root, 'server', 'middleware', '10-header.ts'),
		`import { defineServerMiddleware } from "@meekojs/meeko/server";

export default defineServerMiddleware(async (_request, next) => {
  const response = await next();
  const headers = new Headers(response.headers);
  headers.set("x-output-middleware", "active");
  return new Response(response.body, { status: response.status, headers });
});
`,
	)
	await mkdir(join(root, 'server', 'api', 'auth'), { recursive: true })
	await writeFile(
		join(root, 'server', 'api', 'auth', 'login.post.ts'),
		`import { defineApiRoute } from "@meekojs/meeko/server";

export default defineApiRoute({ contentType: "response", async handler({ context }) {
  const session = await context.session.create({ user: "ada" });
  return Response.json({ csrf: session.csrfToken });
} });
`,
	)
	await mkdir(join(root, 'public', 'assets'), { recursive: true })
	await writeFile(join(root, 'public', 'logo@2x.png'), 'logo')
	await writeFile(join(root, 'public', 'café menu.txt'), 'menu')
	await writeFile(join(root, 'public', 'assets', 'plain.txt'), 'unhashed')
	await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
	await symlink(repository, join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
	await symlink(join(repository, 'node_modules', 'vite'), join(root, 'node_modules', 'vite'), 'junction')
	await prepareFrameworkTypes(root)
	const result = await buildProject(root, { adapter: 'node' })
	assert.deepEqual(result, { adapter: 'node', output: join(root, '.meeko', 'output', 'node') })
	const output = await files(result.output)
	// public/ is copied once, into client/; the server bundle beside it has no second copy.
	assert.ok(output.includes(join(result.output, 'client', 'logo@2x.png')), 'public files are in client/')
	assert.ok(!output.some((file) => file === join(result.output, 'logo@2x.png') || file === join(result.output, 'assets', 'plain.txt')), 'the server output has no copy of public/')
	const bundle = await Promise.all(output.filter((file) => file.endsWith('.mjs')).map((file) => readFile(file, 'utf8')))
	assert.ok(bundle.length > 0)
	assert.ok(!bundle.some((code) => /@typescript\/typescript6|from "typescript"|discoverConfiguredRoutes/.test(code)), 'the Node output must not load build tooling')
	const prerenderIndex = JSON.parse(await readFile(join(result.output, 'prerender', 'manifest.json'), 'utf8')) as { version: number; pages: Record<string, { file: string; headers?: unknown }> }
	assert.deepEqual(Object.keys(prerenderIndex.pages), ['/'])
	assert.deepEqual(prerenderIndex.pages['/']!.headers, { frameAncestors: 'self' })
	// The output must not need the application sources it was built from.
	const moved = join(root, 'moved-sources')
	await mkdir(moved)
	for (const name of ['app', 'server', 'public', 'meeko.config.ts', '.meeko/generated']) {
		await rename(join(root, name), join(moved, name.replaceAll('/', '-')))
	}
	child = spawn(process.execPath, [join(result.output, 'index.mjs')], {
		cwd: root,
		env: { ...process.env, MEEKO_PORT: '0', MEEKO_HOST: '127.0.0.1' },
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
	const origin = await new Promise<string>((done, fail) => {
		const start = Date.now()
		const timer = setInterval(() => {
			// It listens on 127.0.0.1 and prints localhost, alone on the first line.
			const port = /^http:\/\/localhost:(\d+)\n/.exec(logs)?.[1]
			if (port) {
				clearInterval(timer)
				done(`http://127.0.0.1:${port}`)
			} else if (child?.exitCode !== null) {
				clearInterval(timer)
				fail(new Error(`Node output exited: ${logs}`))
			} else if (Date.now() - start > 20_000) {
				clearInterval(timer)
				fail(new Error(`Node output did not listen: ${logs}`))
			}
		}, 25)
	})
	// A failed prerender read is not cached: the next request reads the file again.
	const stored = join(result.output, 'prerender', 'index.html')
	await rename(stored, `${stored}.away`)
	assert.equal((await fetch(origin)).status, 500)
	await rename(`${stored}.away`, stored)
	const home = await fetch(origin)
	assert.equal(home.status, 200, logs)
	assert.equal(home.headers.get('x-output-middleware'), 'active')
	assert.equal(home.headers.get('cache-control'), 'public, max-age=0, must-revalidate')
	// The page's headers come from the build index, not from importing its route options: its framing
	// replaces the one of the base policy of `secureDefaults`, which the starter turns on.
	assert.equal(home.headers.get('x-frame-options'), 'SAMEORIGIN')
	const policy = home.headers.get('content-security-policy') ?? ''
	assert.match(policy, /^default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self'( 'sha256-[A-Za-z0-9+/]+={0,2}')+$/)
	assert.equal(home.headers.get('x-content-type-options'), 'nosniff')
	const etag = home.headers.get('etag')
	assert.ok(etag)
	const html = await home.text()
	assert.match(html, /Welcome to Meeko/)
	assert.doesNotMatch(html, /id="meeko-routes"/)
	assert.doesNotMatch(html, /meeko-csrf-token/)
	// The prerendered page preloads its own chunk, found in Vite's manifest by its module key, from the
	// script after the client entry; the head keeps only the entry's preloads.
	const { client } = JSON.parse(await readFile(join(root, '.meeko', 'build', 'app-data.json'), 'utf8')) as { client: { modulePreload?: { files: string[]; modules: Record<string, number[]> } } }
	const pageChunks = client.modulePreload?.modules['/app/pages/index.meeko']?.map((index) => client.modulePreload!.files[index]!)
	assert.ok(pageChunks?.length, JSON.stringify(client))
	const routePreload = /<script data-meeko-preload="([^"]*)">/.exec(html)?.[1]
	assert.ok(routePreload, html)
	const announced = JSON.parse(routePreload.replaceAll('&quot;', '"')) as string[]
	for (const href of pageChunks) {
		assert.ok(announced.includes(href), href)
		assert.ok(!html.includes(`<link rel="modulepreload" href="${href}"`), href)
	}
	const entry = html.match(/<script type="module" src="(\/assets\/[^"]+\.js)"><\/script>/)?.[1]
	assert.ok(entry, html)
	assert.match(html, /<link rel="stylesheet" href="\/assets\/[^"]+\.css">/)
	const script = await fetch(`${origin}${entry}`)
	assert.equal(script.status, 200)
	assert.equal(script.headers.get('cache-control'), 'public, max-age=31536000, immutable')
	assert.equal((await fetch(origin, { headers: { 'if-none-match': etag } })).status, 304)
	assert.equal((await fetch(`${origin}/.vite/manifest.json`)).status, 404)
	const logo = await fetch(`${origin}/logo@2x.png`)
	assert.equal(logo.status, 200)
	assert.equal(await logo.text(), 'logo')
	assert.equal(await (await fetch(`${origin}/café menu.txt`)).text(), 'menu')
	const plain = await fetch(`${origin}/assets/plain.txt`)
	assert.equal(plain.status, 200)
	assert.equal(plain.headers.get('cache-control'), 'public, max-age=0, must-revalidate', 'public/assets files are not content-hashed')
	await plain.body?.cancel()
	const login = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { origin } })
	assert.equal(login.status, 200, logs)
	const cookie = login.headers.get('set-cookie')!.split(';')[0]!
	const csrf = ((await login.json()) as { csrf: string }).csrf
	const personal = await fetch(origin, { headers: { cookie } })
	assert.equal(personal.headers.get('cache-control'), 'private, no-store')
	assert.equal(personal.headers.get('x-output-middleware'), 'active')
	assert.ok((await personal.text()).includes(`<meta name="meeko-csrf-token" content="${csrf}">`))
})

test('buildProject builds a clean project: it writes the .meeko tsconfigs that meeko check and meeko dev would', async (context) => {
	const root = await tempProject(context, 'build-clean')
	await writeFrameworkApp(root)
	await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
	await symlink(repositoryRoot, join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
	await symlink(join(repositoryRoot, 'node_modules', 'vite'), join(root, 'node_modules', 'vite'), 'junction')
	await assert.rejects(readdir(join(root, '.meeko')), { code: 'ENOENT' }, 'nothing prepared the project')
	const result = await buildProject(root, { adapter: 'node' })
	assert.equal(result.output, join(root, '.meeko', 'output', 'node'))
	for (const name of ['app', 'server', 'shared']) await readFile(join(root, '.meeko', `tsconfig.${name}.json`), 'utf8')
	await readFile(join(result.output, 'prerender', 'index.html'), 'utf8')
})
