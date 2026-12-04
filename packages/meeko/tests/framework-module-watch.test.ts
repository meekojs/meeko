import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

import { loadMeekoConfig } from '../src/framework/config'
import { isModuleWatchSource } from '../src/framework/dev-watch'
import { resolveMeekoModules } from '../src/framework/module-loader'
import { linkRepositoryPackages, repositoryRoot, stopChild, tempProject } from './helpers/temp-project'

async function put(root: string, path: string, source: string): Promise<void> {
	const file = join(root, path)
	await mkdir(dirname(file), { recursive: true })
	await writeFile(file, source)
}

async function freePort(): Promise<number> {
	const server = createNetServer()
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const address = server.address()
	assert.ok(address && typeof address !== 'string')
	server.close()
	await once(server, 'close')
	return address.port
}

/** Polls `read` every 100 ms until `accept` takes its value, for up to `timeout` milliseconds. */
async function eventually<T>(read: () => Promise<T>, accept: (value: T) => boolean, timeout = 20_000): Promise<T> {
	const start = Date.now()
	let value = await read()
	while (!accept(value) && Date.now() - start < timeout) {
		await new Promise((done) => setTimeout(done, 100))
		value = await read()
	}
	return value
}

/**
 * A module that, like @meekojs/i18n with its catalogs, reads keys.json in its setup, declares its
 * keys with `addTypeTemplate` and watches the file; its Vite plugin reads the file in `load`.
 */
const keysModule = `import { defineMeekoModule } from "@meekojs/meeko/framework";
import { readFileSync } from "node:fs";
import { join } from "node:path";
export default defineMeekoModule({
  meta: { name: "keys" },
  setup(_options, meeko) {
    const file = join(meeko.rootDir, "keys.json");
    const keys = JSON.parse(readFileSync(file, "utf8"));
    meeko.addTypeTemplate("keys.d.ts", "export {};\\ndeclare global { interface ProbeKeys { " + keys.map((key) => JSON.stringify(key) + ": true;").join(" ") + " } }\\n");
    meeko.addWatchFile("keys.json");
    meeko.addVitePlugin({
      name: "probe-keys",
      resolveId: (id) => (id === "virtual:probe-keys" ? "\\0probe-keys" : undefined),
      load: (id) => (id === "\\0probe-keys" ? "export default " + JSON.stringify(JSON.parse(readFileSync(file, "utf8")).join(",")) + ";" : undefined),
    });
  },
});
`

test('addWatchFile resolves from the project, keeps each path once and refuses a folder that holds the project', async (context) => {
	const root = await tempProject(context, 'module-watch-files')
	await linkRepositoryPackages(root)
	await put(root, 'package.json', JSON.stringify({ name: 'module-watch-files', private: true, type: 'module' }))
	// Each entry of `paths` is one call; "<root>" names meeko.rootDir and "<url>" a file: URL of keys.json.
	await put(root, 'modules/watch/index.ts', 'import { defineMeekoModule } from "@meekojs/meeko/framework";\nexport default defineMeekoModule({ meta: { name: "watch", configKey: "watch" }, setup(options, meeko) { for (const path of options.paths) meeko.addWatchFile(path === "<root>" ? meeko.rootDir : path === "<url>" ? new URL("keys.json", "file://" + meeko.rootDir + "/") : path); } });\n')
	const resolveWith = async (paths: readonly unknown[]) => {
		await put(root, 'meeko.config.ts', `import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ modules: ["./modules/watch"], watch: { paths: ${JSON.stringify(paths)} } } as never);\n`)
		return resolveMeekoModules(root, await loadMeekoConfig(root))
	}
	// A file that does not exist yet is watched too: a module may read it once it is created.
	assert.deepEqual((await resolveWith(['keys.json', ['locales', 'keys.json'], '<url>'])).watchFiles, [join(root, 'keys.json'), join(root, 'locales')])
	for (const target of ['.', '<root>', '..']) {
		await assert.rejects(resolveWith([target]), /El módulo de Meeko watch falló en setup: Módulo de Meeko watch: addWatchFile no puede vigilar .+, que contiene el proyecto/, target)
	}
})

test('a change inside a watched file or folder is a module source, and nothing else is', () => {
	const root = resolve('project')
	const watched = [join(root, 'keys.json'), join(root, 'locales')]
	for (const file of ['keys.json', 'locales/es.json', 'locales/en/common.json']) assert.ok(isModuleWatchSource(join(root, file), watched), file)
	for (const file of ['keys.json.bak', 'locales-old/es.json', 'app/pages/index.meeko', '.']) assert.ok(!isModuleWatchSource(join(root, file), watched), file)
	assert.ok(!isModuleWatchSource(join(root, 'keys.json'), []))
})

test('meeko dev runs the modules again when a file of addWatchFile changes: their types and the page follow it', { timeout: 120_000 }, async (context) => {
	let child: ChildProcess | undefined
	const root = await tempProject(context, 'module-watch-dev', () => stopChild(child))
	await linkRepositoryPackages(root)
	await put(root, 'package.json', JSON.stringify({ name: 'module-watch-dev', private: true, type: 'module' }))
	await put(root, 'modules/keys/index.ts', keysModule)
	await put(root, 'meeko.config.ts', 'import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ modules: ["./modules/keys"] });\n')
	await put(root, 'keys.json', '["first"]')
	await put(root, 'app/pages/index.meeko', '<script lang="ts">\nimport keys from "virtual:probe-keys";\n</script>\n<template><p id="keys">{keys}</p></template>\n')
	const types = join(root, '.meeko', 'types', 'modules', 'keys', 'keys.d.ts')
	const port = await freePort()
	const hmrPort = await freePort()
	const running = spawn(process.execPath, [join(repositoryRoot, 'dist', 'cli.js'), 'dev', root], {
		cwd: root,
		env: { ...process.env, PORT: String(port), MEEKO_HMR_PORT: String(hmrPort), PORTLESS: '0', MEEKO_EDITOR_BRIDGE: '0' },
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
	})
	child = running
	let logs = ''
	running.stdout?.on('data', (chunk: Buffer) => (logs += chunk.toString()))
	running.stderr?.on('data', (chunk: Buffer) => (logs += chunk.toString()))
	await eventually(
		async () => logs,
		(text) => text.includes(`http://localhost:${port}\n`) || running.exitCode !== null,
		30_000,
	)
	assert.ok(logs.includes(`http://localhost:${port}\n`), logs)
	const page = async (): Promise<string> => {
		const response = await fetch(`http://127.0.0.1:${port}/`, { headers: { accept: 'text/html' } })
		return await response.text()
	}
	const keysOf = async (): Promise<string> => /<p id="keys"[^>]*>([^<]*)<\/p>/.exec(await page())?.[1] ?? ''
	const typesOf = (): Promise<string> => readFile(types, 'utf8').catch(() => '')
	assert.equal(await keysOf(), 'first', `${logs}\n${await page()}`)
	assert.match(await typesOf(), /"first": true; \}/)
	// The file changes; meeko.config.ts and the module stay the same.
	await put(root, 'keys.json', '["first", "second"]')
	assert.match(await eventually(typesOf, (text) => text.includes('"second"')), /"first": true; "second": true; \}/, logs)
	assert.equal(await eventually(keysOf, (keys) => keys === 'first,second'), 'first,second', logs)
	// A setup that fails while the file is being written keeps the server up; the next save runs them again.
	await put(root, 'keys.json', '["first", ')
	await eventually(
		async () => logs,
		(text) => text.includes('El módulo de Meeko keys falló en setup'),
	)
	assert.match(logs, /El módulo de Meeko keys falló en setup/)
	await put(root, 'keys.json', '["third"]')
	assert.match(await eventually(typesOf, (text) => text.includes('"third"')), /\{ "third": true; \}/, logs)
	assert.equal(await eventually(keysOf, (keys) => keys === 'third'), 'third', logs)
	assert.equal(running.exitCode, null, logs)
})
