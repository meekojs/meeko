import assert from 'node:assert/strict'
import { appendFile, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { adapterEntry } from '../src/framework/build-outputs.ts'
import { buildProject } from '../src/framework/project.ts'
import { listening, run, stopServers } from './helpers/cluster-project.ts'
import { staticAppConfig, writeStaticApp } from './helpers/static-app.ts'
import { stopChild, tempProject } from './helpers/temp-project.ts'

interface Build {
	/** What an open tab compares when it navigates. */
	readonly code: string
	/** The ETag of a page with `cache: { etag: () => 'v1' }`. */
	readonly etag: string
}

async function payloadBuild(file: string): Promise<string> {
	const payload = JSON.parse(/<script id="meeko-payload" type="application\/json">(.*?)<\/script>/s.exec(await readFile(file, 'utf8'))![1]!) as { build?: string }
	assert.equal(typeof payload.build, 'string')
	return payload.build!
}

/** Builds the app of {@link writeApp} and asks its server for the cached page. */
async function buildApp(root: string): Promise<Build> {
	const { output } = await buildProject(root, { adapter: 'node' })
	const server = await listening(run({ root, output, remove: async () => {} }, [join(root, adapterEntry('node'))]))
	try {
		const response = await fetch(`${server.origin}/cached`)
		assert.equal(response.status, 200, server.output())
		return { code: await payloadBuild(join(output, 'prerender', 'index.html')), etag: response.headers.get('etag')! }
	} finally {
		await stopChild(server.child)
	}
}

async function writeApp(root: string): Promise<void> {
	await writeStaticApp(root, '{}')
	await mkdir(join(root, 'server', 'middleware'), { recursive: true })
	await writeFile(join(root, 'server', 'runtime.ts'), 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: false }));\n')
	await writeFile(join(root, 'server', 'middleware', 'log.ts'), 'import { defineServerMiddleware } from "@meekojs/meeko/server";\nimport { greeting } from "greeter";\n\nexport default defineServerMiddleware((_request, next) => (greeting ? next() : next()));\n')
	await writeFile(join(root, 'app', 'pages', 'cached.meeko'), '<template><p class="note">Cached</p></template>\n<style scoped>\n.note { color: teal; }\n</style>\n')
	await rm(join(root, 'app', 'error.meeko'))
	await writeFile(join(root, 'app', 'pages', 'cached.route.ts'), 'import { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ cache: { etag: () => "v1" } });\n')
	// The server imports it and its own import stays out of the bundle.
	await mkdir(join(root, 'node_modules', 'greeter', 'lib'), { recursive: true })
	await writeFile(join(root, 'node_modules', 'greeter', 'package.json'), '{"name":"greeter","version":"1.0.0","type":"module","exports":"./lib/index.js"}\n')
	await writeFile(join(root, 'node_modules', 'greeter', 'lib', 'index.js'), 'export { greeting } from "./text.js";\n')
	await writeFile(join(root, 'node_modules', 'greeter', 'lib', 'text.js'), 'export const greeting = "hello";\n')
	await writeFile(join(root, 'package-lock.json'), '{"lockfileVersion":3}\n')
}

test('an open tab takes two builds of the same code for one, and not those of another server, client or package; every build has its own ETag', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'build-id', stopServers)
	const replica = await tempProject(context, 'build-id-replica-in-a-longer-path')
	await Promise.all([writeApp(root), writeApp(replica)])
	const first = await buildApp(root)
	const builds = [first]
	for (const [which, folder] of [
		['a replica that builds on its own', replica],
		['the same folder again', root],
	] as const) {
		const build = await buildApp(folder)
		assert.equal(build.code, first.code, which)
		builds.push(build)
	}
	const codes = [first.code]
	for (const [change, file, text] of [
		['the server', 'server/middleware/log.ts', '\nconsole.info("server-only");\n'],
		['the client', 'app/pages/index.meeko', '\n<script lang="ts">\nonMounted(() => console.info("client-only"));\n</script>\n'],
		['a public file', 'public/hello.txt', 'bye\n'],
		['the installed dependencies', 'package-lock.json', '\n'],
		['a package patched in place', 'node_modules/greeter/lib/text.js', '// patched\n'],
	] as const) {
		await appendFile(join(root, file), text)
		const build = await buildApp(root)
		assert.ok(!codes.includes(build.code), `${change} changes the code`)
		codes.push(build.code)
		builds.push(build)
	}
	assert.equal(new Set(builds.map((build) => build.etag)).size, builds.length, 'no build validates the pages that the browser kept from another')
})

test('a static build with a sitemap declares the same code each time', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'build-id-static')
	await writeStaticApp(root, staticAppConfig)
	const code = async (): Promise<string> => payloadBuild(join((await buildProject(root, { adapter: 'static' })).output, 'index.html'))
	assert.equal(await code(), await code())
})

test('a build through a symbolic link gives the code and the client files of one in the real folder', { timeout: 240_000 }, async (context) => {
	const real = await tempProject(context, 'build-id-real')
	const replica = await tempProject(context, 'build-id-linked-replica')
	const link = join(await tempProject(context, 'build-id-link'), 'app-link')
	// A junction on Windows, which needs no permission; skipped where links cannot be created at all.
	try {
		await symlink(replica, link, 'junction')
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error
		return context.skip('this system does not allow symbolic links')
	}
	const build = async (root: string) => {
		const { output } = await buildProject(root, { adapter: 'static' })
		assert.ok(output.startsWith(join(root, '.meeko')), 'the output is named under the folder that was asked for')
		return { code: await payloadBuild(join(output, 'index.html')), files: (await readdir(join(output, 'assets'))).sort() }
	}
	for (const root of [real, replica]) {
		await writeStaticApp(root, staticAppConfig)
		await mkdir(join(root, 'app', 'components'), { recursive: true })
		await writeFile(join(root, 'app', 'components', 'Badge.meeko'), '<template><b>badge</b></template>\n')
		// Two routes that load the same component: they share a chunk named after them.
		for (const page of ['first', 'second']) {
			await writeFile(join(root, 'app', 'pages', `${page}.meeko`), `<template><p>${page} <Badge /></p></template>\n`)
			await writeFile(join(root, 'app', 'pages', `${page}.route.ts`), 'import { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ render: "prerender" });\n')
		}
	}
	const expected = await build(real)
	assert.ok(
		expected.files.some((file) => file.startsWith('shared-')),
		expected.files.join(),
	)
	assert.deepEqual(await build(link), expected)
})
