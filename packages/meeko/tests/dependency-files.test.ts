import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, symlink } from 'node:fs/promises'
import { SourceMap } from 'node:module'
import { join } from 'node:path'
import test, { after } from 'node:test'

import { prepareFrameworkTypes } from '../src/framework/check-project.ts'
import { buildProject } from '../src/framework/project.ts'
import { listening, run, stopServers } from './helpers/cluster-project.ts'
import { writeFrameworkApp } from './helpers/framework-app.ts'
import { linkRepositoryPackages, tempProject, writeProjectFiles } from './helpers/temp-project.ts'

after(stopServers)

const attempt = "import { readFileSync } from 'node:fs'\nconst attempt = (url) => { try { return readFileSync(url, 'utf8') } catch (error) { return error.code } }\n"
const answer = 'const answer = (worker) => new Promise((resolve, reject) => worker.once("message", resolve).once("error", reject))\n'

/** A dependency that reads files beside its modules in every way that matters to the build. */
const reader = {
	'package.json': JSON.stringify({ name: 'reader', version: '1.2.3', type: 'module', exports: { '.': './lib/index.js', './nested': './nested/index.js' } }),
	'.env': 'SECRET=hidden',
	'lib/index.js': `${attempt}${answer}import { Worker } from 'node:worker_threads'
// new URL('./commented.txt', import.meta.url)
const accents = 'ñandú €'; const plain = () => attempt(new URL('./data.trie', import.meta.url));
export const documented = "new URL('./commented.txt', import.meta.url)"
export const unused = () => readFileSync(new URL('./unused.txt', import.meta.url))
export const read = async () => ({
	accents,
	documented,
	plain: plain(),
	template: attempt(new URL(\`./template.txt\`, import.meta.url)),
	encoded: attempt(new URL("./with%20space%20%231.txt", import.meta.url,)),
	extension: attempt(new URL('./rate.50%25', import.meta.url)),
	parent: JSON.parse(attempt(new URL('../package.json', import.meta.url))).version,
	query: [attempt(new URL('./data.trie?v=1#top', import.meta.url)), new URL('./data.trie?v=1#top', import.meta.url).search],
	extensions: [new URL('./same.txt', import.meta.url), new URL('./same.json', import.meta.url)].map((url) => [url.pathname.split('.').at(-1), attempt(url)]),
	worker: await answer(new Worker(new URL('./worker.js', import.meta.url))),
	missing: attempt(new URL('./missing.txt', import.meta.url)),
	outside: attempt(new URL('../../outside.txt', import.meta.url)),
	hidden: attempt(new URL('../.env', import.meta.url)),
	link: attempt(new URL('./link.txt', import.meta.url)),
	directory: attempt(new URL('./views/', import.meta.url)) === 'reader view',
})
`,
	'lib/data.trie': 'reader data',
	'lib/template.txt': 'reader template',
	'lib/with space #1.txt': 'reader encoded',
	'lib/rate.50%': 'reader rate',
	'lib/same.txt': '"same"',
	'lib/same.json': '"same"',
	'lib/commented.txt': 'reader commented',
	'lib/unused.txt': 'reader unused',
	'lib/views/view.txt': 'reader view',
	'lib/worker.js': "import { parentPort } from 'node:worker_threads'\nparentPort.postMessage('from the worker')\n",
	// Another manifest with a name, inside the same installed package.
	'nested/package.json': JSON.stringify({ name: 'reader-nested', type: 'module' }),
	'nested/index.js': `${attempt}export const nested = () => attempt(new URL('../lib/template.txt', import.meta.url))\n`,
}

/** Another package with a file of the same name. */
const other = {
	'package.json': JSON.stringify({ name: 'other', type: 'module', exports: './index.js' }),
	'index.js': "import { readFileSync } from 'node:fs'\nexport const read = () => readFileSync(new URL('./data.trie', import.meta.url), 'utf8')\n",
	'data.trie': 'other data',
}

/** Scripts that would fail without what they have beside them: the package runs without each one if it is missing. */
const needy: Readonly<Record<string, string>> = {
	'imports.js': "import './hash.js'\n",
	'exports.js': "export * from './hash.js'\n",
	'dynamic.js': 'export const load = (name) => import(name)\n',
	'required.cjs': "require('./hash.js')\n",
	'resolved.cjs': "require.resolve('./hash.js')\n",
	'reads.js': "export const wasm = new URL('./w.wasm', import.meta.url)\n",
	'folder.js': 'export const folder = import.meta.dirname\n',
	'dirname.cjs': 'exports.folder = __dirname\n',
	'broken.js': 'const = \n',
}
const optional = {
	'package.json': JSON.stringify({ name: 'optional', type: 'module', exports: './index.js' }),
	'index.js': `import { existsSync } from 'node:fs'\nexport const copied = () => ({ ${Object.keys(needy)
		.map((file) => `'${file}': existsSync(new URL('./${file}', import.meta.url))`)
		.join(', ')} })\n`,
	'hash.js': 'export const hash = 1\n',
	'w.wasm': 'wasm',
	...needy,
}

/** A module whose references to itself are its location: they stay in the chunk that has it. */
const itself = {
	'package.json': JSON.stringify({ name: 'itself', type: 'module', exports: './index.js' }),
	'index.js': "import './beside.js'\nexport const here = () => [new URL('', import.meta.url), new URL('#x', import.meta.url), new URL('?x', import.meta.url), new URL('./index.js', import.meta.url), new URL('.', import.meta.url)].map(String)\nexport const base = () => import.meta.url\n",
	'beside.js': 'globalThis.beside = true\n',
}

/** A package of the workspace, in TypeScript and without a `type`: its scripts are CommonJS unless they have module syntax. */
const local = {
	'package.json': JSON.stringify({ name: 'local', exports: './index.ts' }),
	'index.ts': `import { readFileSync } from 'node:fs'
import { Worker } from 'node:worker_threads'

const answer = (worker: Worker): Promise<string> => new Promise((resolve, reject) => worker.once('message', resolve).once('error', reject))
export const read = async (): Promise<string[]> => [readFileSync(new URL('./data.trie', import.meta.url), 'utf8'), 'local marker', await answer(new Worker(new URL('./common.js', import.meta.url))), await answer(new Worker(new URL('./module.js', import.meta.url))), await answer(new Worker(new URL('./typed/worker.js', import.meta.url)))]
`,
	'data.trie': 'local data',
	'common.js': "require('node:worker_threads').parentPort.postMessage(`common ${typeof module}`)\n",
	'module.js': "import { parentPort } from 'node:worker_threads'\nparentPort.postMessage('module')\n",
	// The nearest manifest decides, although it has no name.
	'typed/package.json': JSON.stringify({ type: 'commonjs' }),
	'typed/worker.js': "require('node:worker_threads').parentPort.postMessage('typed')\n",
}

const inFolder = (folder: string, files: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries(Object.entries(files).map(([path, content]) => [`${folder}/${path}`, content]))

async function writeApp(root: string, files: Readonly<Record<string, string>>): Promise<void> {
	await writeFrameworkApp(root)
	await mkdir(join(root, 'node_modules'), { recursive: true })
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	await writeProjectFiles(root, { 'server/runtime.ts': 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: false }));\n', ...files })
	await prepareFrameworkTypes(root)
}

const route = (imports: string, answer: string): string => `import { defineApiRoute } from "@meekojs/meeko/server";\n${imports}\n\nexport default defineApiRoute({ contentType: "response", handler: async () => Response.json(${answer}) });\n`

/** Builds and returns what the build wrote to the console. */
async function build(root: string, adapter: 'bun' | 'cloudflare' | 'node' | 'static'): Promise<{ output: string; warnings: string }> {
	const { warn } = console
	let warnings = ''
	console.warn = (...values: unknown[]) => (warnings += `${values.join(' ')}\n`)
	try {
		return {
			output: (await buildProject(root, { adapter })).output,
			get warnings() {
				return warnings
			},
		}
	} finally {
		console.warn = warn
	}
}

/** The copied files, without the hash of their content. */
async function copiedFiles(output: string): Promise<string[]> {
	const directory = join(output, 'assets')
	return existsSync(directory) ? (await readdir(directory)).map((name) => name.replace(/-[\w-]{8}(?=\.)/, '')).sort() : []
}

test('the bun output has the files that its bundled dependencies read beside their modules', { skip: process.versions.bun ? false : 'needs Bun', timeout: 120_000 }, async (context) => {
	const root = await tempProject(context, 'dependency-files')
	const deployed = await tempProject(context, 'dependency-files-deployed')
	await writeApp(root, {
		...inFolder('node_modules/reader', reader),
		...inFolder('node_modules/other', other),
		...inFolder('node_modules/itself', itself),
		// Linked: the server that prerenders the pages bundles it too.
		...inFolder('packages/optional', optional),
		'node_modules/outside.txt': 'outside',
		'server/api/own.txt': 'own file',
		'server/api/files.get.ts': route('import { read } from "reader";\nimport { nested } from "reader/nested";\nimport { read as other } from "other";\n\nconst own = () => new URL("./own.txt", import.meta.url).pathname;', '{ ...(await read()), nested: nested(), other: other(), own: own().endsWith("/own.txt") }'),
		'server/api/optional.get.ts': route('import { copied } from "optional";', 'copied()'),
		'server/api/itself.get.ts': route('import { base, here } from "itself";', '{ base: base(), here: here() }'),
	})
	await symlink(join(root, 'packages', 'optional'), join(root, 'node_modules', 'optional'), 'junction')
	await symlink(join(root, 'node_modules', 'outside.txt'), join(root, 'node_modules', 'reader', 'lib', 'link.txt')).catch((error: NodeJS.ErrnoException) => {
		// Windows only creates links to files with a privilege; without one, the file is just missing.
		if (error.code !== 'EPERM') throw error
	})
	const { output, warnings } = await build(root, 'bun')

	// The output runs alone: neither the project nor its node_modules are there.
	const moved = join(deployed, 'app')
	await rename(output, moved)
	await rename(join(root, 'node_modules'), join(root, 'removed'))
	const { origin, output: logs } = await listening(run({ root: deployed, output: moved, remove: () => Promise.resolve() }, [join(moved, 'index.js')], { NODE_ENV: 'production' }, process.execPath))
	const get = async (path: string): Promise<unknown> => {
		const response = await fetch(`${origin}/api/${path}`)
		assert.equal(response.status, 200, logs())
		return response.json()
	}
	assert.deepEqual(await get('files'), {
		accents: 'ñandú €',
		documented: "new URL('./commented.txt', import.meta.url)",
		plain: 'reader data',
		template: 'reader template',
		encoded: 'reader encoded',
		extension: 'reader rate',
		parent: '1.2.3',
		query: ['reader data', '?v=1'],
		extensions: [
			['txt', '"same"'],
			['json', '"same"'],
		],
		worker: 'from the worker',
		missing: 'ENOENT',
		outside: 'ENOENT',
		hidden: 'ENOENT',
		link: 'ENOENT',
		directory: false,
		nested: 'reader template',
		other: 'other data',
		own: true,
	})
	assert.deepEqual(await get('optional'), Object.fromEntries(Object.keys(needy).map((file) => [file, false])))
	const { base, here } = (await get('itself')) as { base: string; here: string[] }
	assert.deepEqual(here, [base, `${base}#x`, `${base}?x`, new URL('./index.js', base).href, new URL('.', base).href])

	assert.deepEqual(await copiedFiles(moved), ['data.trie', 'data.trie', 'package.json', 'rate.50_', 'same.json', 'same.txt', 'template.txt', 'with_space__1.txt', 'worker.mjs'])
	const publicFiles = await readdir(join(moved, 'client'), { recursive: true })
	assert.deepEqual(
		publicFiles.filter((file) => /trie|template|worker|space/.test(file)),
		[],
	)
	// One warning for each file that exists and has no copy, and none for the rest.
	const expected = [...Object.keys(needy).map((file) => `optional ./${file}`), 'reader ../../outside.txt', 'reader ../.env', 'reader ./views/', ...(warnings.includes('link.txt') ? ['reader ./link.txt'] : [])]
	assert.deepEqual([...warnings.matchAll(/(\w+) usa new URL\("([^"]*)"/g)].map(([, name, literal]) => `${name} ${literal}`).sort(), expected.sort(), warnings)
})

test('the node output has the files of a linked package that it bundles, and its source map still points to the module', { timeout: 120_000 }, async (context) => {
	const root = await tempProject(context, 'dependency-files-linked')
	await writeApp(root, {
		...inFolder('packages/local', local),
		'meeko.config.ts': 'export default { modules: ["./modules/sourcemap"] }\n',
		'modules/sourcemap.ts': 'import { defineMeekoModule } from "@meekojs/meeko/framework";\n\nexport default defineMeekoModule({ meta: { name: "sourcemap" }, setup: (_options, meeko) => meeko.extendViteConfig((config) => ({ ...config, build: { ...config.build, sourcemap: true } })) });\n',
		'server/api/files.get.ts': route('import { read } from "local";', 'await read()'),
	})
	await symlink(join(root, 'packages', 'local'), join(root, 'node_modules', 'local'), 'junction')
	const { output } = await build(root, 'node')
	await rename(join(root, 'packages'), join(root, 'removed'))

	const { origin, output: logs } = await listening(run({ root, output, remove: () => Promise.resolve() }, [join(output, 'index.mjs')]))
	const response = await fetch(`${origin}/api/files`)
	assert.equal(response.status, 200, logs())
	assert.deepEqual(await response.json(), ['local data', 'local marker', 'common object', 'module', 'typed'])
	assert.deepEqual(await copiedFiles(output), ['common.cjs', 'data.trie', 'module.mjs', 'worker.cjs'])

	const bundled = (await readdir(output, { recursive: true })).filter((file) => file.endsWith('.mjs'))
	const sources = await Promise.all(bundled.map(async (file) => [join(output, file), await readFile(join(output, file), 'utf8')] as const))
	const [file, code] = sources.find(([, source]) => source.includes('local marker'))!
	const lines = code.slice(0, code.indexOf('"local marker"')).split('\n')
	const entry = new SourceMap(JSON.parse(await readFile(`${file}.map`, 'utf8'))).findEntry(lines.length - 1, lines.at(-1)!.length)
	assert.ok('originalSource' in entry && entry.originalSource.endsWith('packages/local/index.ts'), JSON.stringify(entry))
	assert.equal(local['index.ts'].split('\n')[entry.originalLine]!.slice(entry.originalColumn, entry.originalColumn + 14), "'local marker'")
})

test('a Worker has no file system: its build says which files are missing and copies none', { timeout: 120_000 }, async (context) => {
	const root = await tempProject(context, 'dependency-files-worker')
	await writeApp(root, {
		...inFolder('packages/other', other),
		'server/api/files.get.ts': route('import { read } from "other";', 'read()'),
	})
	// Linked: the Node server that prerenders the pages bundles it too, and says nothing.
	await symlink(join(root, 'packages', 'other'), join(root, 'node_modules', 'other'), 'junction')
	const { output, warnings } = await build(root, 'cloudflare')
	assert.equal(warnings.match(/other usa new URL\("\.\/data\.trie", import\.meta\.url\) en index\.js/g)?.length, 1, warnings)
	assert.match(await readFile(join(output, 'worker.js'), 'utf8'), /new URL\("\.\/data\.trie", import\.meta\.url\)/)
	assert.deepEqual(
		(await readdir(output, { recursive: true })).filter((file) => file.endsWith('.trie')),
		[],
	)
})

test('a static build, whose server only prerenders, says which files its pages do not have', { timeout: 120_000 }, async (context) => {
	const root = await tempProject(context, 'dependency-files-static')
	await writeApp(root, {
		...inFolder('packages/optional', optional),
		'app/pages/index.meeko': '<script server lang="ts">\nimport { definePage } from "@meekojs/meeko/framework";\nimport { copied } from "optional";\n\nif (Object.values(copied()).some(Boolean)) throw new Error("copied");\nexport const route = definePage({ render: "prerender" });\n</script>\n<template><p>page</p></template>\n',
	})
	await symlink(join(root, 'packages', 'optional'), join(root, 'node_modules', 'optional'), 'junction')
	const { warnings } = await build(root, 'static')
	assert.deepEqual([...warnings.matchAll(/optional usa new URL\("\.\/([^"]*)"/g)].map(([, name]) => name).sort(), Object.keys(needy).sort(), warnings)
})
