import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { createServer } from 'node:net'
import { join } from 'node:path'
import test from 'node:test'

import { droppedSecureCookieMessage } from '../src/framework/dev-secure-cookies.ts'
import { writeFrameworkApp } from './helpers/framework-app.ts'
import { linkRepositoryPackages, repositoryRoot, stopChild, tempProject } from './helpers/temp-project.ts'

const secure = '__Host-meeko.sid=secret-value; Path=/; HttpOnly; Secure; SameSite=Lax'

for (const { name, host = '192.168.1.20:4173', headers = {}, cookie = secure, warns = false } of [
	{ name: 'an address of the local network', warns: true },
	{ name: 'a name of the local network behind an http proxy', host: 'box.local', headers: { 'x-forwarded-proto': 'http' }, warns: true },
	{ name: 'localhost', host: 'localhost:4173' },
	{ name: 'a subdomain of localhost', host: 'app.localhost:4173' },
	{ name: 'the loopback address', host: '[::1]:4173' },
	{ name: 'a browser that treats the address as secure', headers: { 'sec-fetch-site': 'same-origin' } },
	{ name: 'a tunnel that terminates TLS', host: 'box.tailnet.ts.net', headers: { 'x-forwarded-proto': 'https' } },
	{ name: 'a form sent from an https page', host: 'box.tailnet.ts.net', headers: { origin: 'https://box.tailnet.ts.net' } },
	{ name: 'a cookie without Secure', cookie: 'meeko.sid=secure; Path=/; HttpOnly' },
	{ name: 'the removal of a cookie', cookie: '__Host-meeko.sid=; Path=/; Max-Age=0; Secure' },
]) {
	test(`a Secure cookie ${warns ? 'warns' : 'does not warn'} with ${name}`, () => {
		const request = new Request('http://app.test/login', { headers: { host, ...headers } })
		const message = droppedSecureCookieMessage(
			request,
			new Response(null, {
				headers: [
					['set-cookie', 'theme=dark; Path=/'],
					['set-cookie', cookie],
				],
			}),
		)
		assert.equal(message !== undefined, warns, message)
		assert.doesNotMatch(message ?? '', /secret-value/)
	})
}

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

/** Signs in with any `Host` header, which `fetch` does not let set. */
function signIn(port: number, host: string): Promise<{ status: number; cookie: string }> {
	return new Promise((done, fail) => {
		const outgoing = httpRequest({ host: '127.0.0.1', port, path: '/api/login', method: 'POST', headers: { host, origin: `http://${host}` } }, (response) => {
			response.resume()
			response.on('end', () => done({ status: response.statusCode ?? 0, cookie: response.headers['set-cookie']?.join('\n') ?? '' }))
		})
		outgoing.on('error', fail)
		outgoing.end()
	})
}

test('meeko dev says once, without its value, that the browser drops the session cookie of a sign-in by http outside localhost', { timeout: 60_000 }, async (context) => {
	let child: ChildProcess | undefined
	const root = await tempProject(context, 'dev-secure-cookies', () => stopChild(child))
	await writeFrameworkApp(root)
	await mkdir(join(root, 'server', 'api'), { recursive: true })
	await writeFile(join(root, 'server', 'runtime.ts'), 'import { defineServerRuntime, MemorySessionStore, SessionManager } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: new SessionManager({ store: new MemorySessionStore() }) }));\n')
	await writeFile(join(root, 'server', 'api', 'login.post.ts'), 'import { defineApiRoute } from "@meekojs/meeko/server";\n\nexport default defineApiRoute({ auth: "public", contentType: "response", handler: async ({ context }) => { await context.session.create({ user: "ada" }); return new Response(null, { status: 204 }); } });\n')
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	const port = await freePort()
	child = spawn(process.execPath, [join(repositoryRoot, 'dist', 'cli.js'), 'dev', root], {
		cwd: root,
		env: { ...process.env, PORT: String(port), MEEKO_HMR_PORT: String(await freePort()), MEEKO_LINK_WATCH: '0', MEEKO_EDITOR_BRIDGE: '0' },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	})
	let output = ''
	for (const stream of [child.stdout, child.stderr]) stream?.on('data', (chunk: Buffer) => (output += chunk.toString()))
	const start = Date.now()
	while (!output.includes(`http://localhost:${port}\n`)) {
		if (child.exitCode !== null || Date.now() - start > 30_000) throw new Error(`meeko dev did not listen: ${output}`)
		await new Promise((done) => setTimeout(done, 25))
	}

	const local = await signIn(port, `localhost:${port}`)
	assert.equal(local.status, 204, output)
	assert.match(local.cookie, /; Secure/)
	assert.doesNotMatch(output, /Secure/)
	const remote = [await signIn(port, `192.168.1.20:${port}`), await signIn(port, `192.168.1.20:${port}`)]
	assert.deepEqual(
		remote.map(({ status }) => status),
		[204, 204],
		output,
	)
	while (!output.includes('192.168.1.20')) {
		assert.ok(Date.now() - start < 45_000, output)
		await new Promise((done) => setTimeout(done, 25))
	}
	await stopChild(child)
	assert.equal(output.match(/lleva Secure/g)?.length, 1, output)
	for (const { cookie } of remote) assert.ok(!output.includes(/=([^;]+)/.exec(cookie)![1]!), 'the value stays out of the terminal')
})
