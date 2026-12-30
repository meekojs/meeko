import assert from 'node:assert/strict'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { buildProject } from '../src/framework/project.ts'
import { staticAppConfig, writeStaticApp } from './helpers/static-app.ts'
import { tempProject } from './helpers/temp-project.ts'

/** Builds the small app of the static adapter in `root` and reads the build that its home page declares. */
async function buildId(root: string, adapter: 'node' | 'static' = 'node'): Promise<string> {
	const { output } = await buildProject(root, { adapter })
	const html = await readFile(adapter === 'static' ? join(output, 'index.html') : join(output, 'prerender', 'index.html'), 'utf8')
	const payload = JSON.parse(/<script id="meeko-payload" type="application\/json">(.*?)<\/script>/s.exec(html)![1]!) as { build?: string }
	assert.equal(typeof payload.build, 'string')
	return payload.build!
}

async function writeApp(root: string): Promise<void> {
	await writeStaticApp(root, '{}')
	await mkdir(join(root, 'server', 'middleware'), { recursive: true })
	await writeFile(join(root, 'server', 'runtime.ts'), 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: false }));\n')
	await writeFile(join(root, 'server', 'middleware', 'log.ts'), 'import { defineServerMiddleware } from "@meekojs/meeko/server";\n\nexport default defineServerMiddleware((_request, next) => next());\n')
	await writeFile(join(root, 'package-lock.json'), '{"lockfileVersion":3}\n')
}

test('two builds of the same code, in different folders, are the same build, and a change of its server, its client or its dependencies is another', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'build-id')
	const replica = await tempProject(context, 'build-id-replica-in-a-longer-path')
	await Promise.all([writeApp(root), writeApp(replica)])
	const first = await buildId(root)
	assert.equal(await buildId(replica), first, 'a replica that builds on its own')
	assert.equal(await buildId(root), first, 'the same folder again')
	const ids = [first]
	for (const [change, file, text] of [
		['the server', 'server/middleware/log.ts', '\nconsole.info("server-only");\n'],
		['the client', 'app/pages/index.meeko', '\n<script lang="ts">\nonMounted(() => console.info("client-only"));\n</script>\n'],
		['a public file', 'public/hello.txt', 'bye\n'],
		['the installed dependencies', 'package-lock.json', '\n'],
	] as const) {
		await appendFile(join(root, file), text)
		const id = await buildId(root)
		assert.ok(!ids.includes(id), `${change} changes the build`)
		ids.push(id)
	}
})

test('a static build with a sitemap declares the same build each time', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'build-id-static')
	await writeStaticApp(root, staticAppConfig)
	assert.equal(await buildId(root, 'static'), await buildId(root, 'static'))
})
