import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { startApp } from '../dist/testing.js'
import { nodeCommand } from './helpers/node-command.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

async function temporaryDirectory(context: TestContext, files: Readonly<Record<string, string>>): Promise<string> {
	const directory = await mkdtemp(join(tmpdir(), 'meeko-testing-'))
	context.after(() => removeDirectory(directory))
	for (const [name, source] of Object.entries(files)) {
		await mkdir(dirname(join(directory, name)), { recursive: true })
		await writeFile(join(directory, name), source)
	}
	return directory
}

/** A server that writes its pid and answers with `GREETING`: what `meeko preview` finds in a build output. */
const server = [
	'import { writeFileSync } from "node:fs"',
	'import { createServer } from "node:http"',
	'const listen = () => {',
	'  writeFileSync("server.pid", String(process.pid))',
	'  console.log("listening")',
	'  return createServer((request, response) => response.end(process.env.GREETING)).listen(Number(process.env.MEEKO_PORT), process.env.MEEKO_HOST)',
	'}',
]

const alive = (pid: number): boolean => {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

test('startApp serves the built output until it is stopped, as many times as asked', async (context) => {
	const root = await temporaryDirectory(context, { '.meeko/output/node/index.mjs': [...server, 'export async function start() { return { server: listen() } }'].join('\n') })
	const app = await startApp({ root, env: { GREETING: 'hola' } })
	context.after(() => app.stop())
	assert.equal(await (await fetch(app.origin)).text(), 'hola')
	assert.match(app.logs(), /listening/)
	await Promise.all([app.stop(), app.stop()])
	await assert.rejects(fetch(app.origin))
})

test('stopping an application whose adapter runs in a child process leaves no orphan', async (context) => {
	const root = await temporaryDirectory(context, {
		'meeko.config.mjs': 'export default { server: { adapter: "bun" } }\n',
		'.meeko/output/bun/index.js': [...server, 'listen()'].join('\n'),
	})
	const app = await startApp({ root })
	context.after(() => app.stop())
	const pid = Number(await readFile(join(root, 'server.pid'), 'utf8'))
	assert.equal(alive(pid), true)
	await app.stop()
	assert.equal(alive(pid), false, `the Bun server ${pid} survived`)
})

const failures = [
	{ name: 'a server that ends before answering', source: 'export async function start() { console.error("no database"); process.exit(3) }', reason: /terminó sin responder \(código 3\)/ },
	{ name: 'a server that never answers', source: 'export async function start() { console.error("no database"); setInterval(() => {}, 1000); return { workers: 1 } }', reason: /no respondió en 3000 ms/ },
]

for (const { name, source, reason } of failures) {
	test(`startApp reports the logs of ${name}`, async (context) => {
		const root = await temporaryDirectory(context, { '.meeko/output/node/index.mjs': source })
		await assert.rejects(startApp({ root, timeout: 3000 }), (error: Error) => reason.test(error.message) && error.message.includes('no database'))
	})
}

test('without playwright-core, launchBrowser says how to install it', async (context) => {
	const directory = await temporaryDirectory(context, { 'package.json': '{ "type": "module" }' })
	const dist = fileURLToPath(new URL('../dist/', import.meta.url))
	await cp(join(dist, 'testing.js'), join(directory, 'testing.js'))
	await cp(join(dist, 'testing'), join(directory, 'testing'), { recursive: true })
	const script = `const { launchBrowser } = await import(${JSON.stringify(pathToFileURL(join(directory, 'testing.js')).href)}); await launchBrowser()`
	const result = spawnSync(nodeCommand, ['--input-type=module', '-e', script], { cwd: directory, encoding: 'utf8', timeout: 30_000, windowsHide: true })
	assert.equal(result.status, 1)
	assert.match(result.stderr, /necesita playwright-core, que no está instalado.*npm install --save-dev playwright-core/s)
})
