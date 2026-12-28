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

/** A dependency that reads files beside its modules in every way that matters to the build. */
const reader = {
	'package.json': JSON.stringify({ name: 'reader', version: '1.2.3', type: 'module', exports: './lib/index.js' }),
	'.env': 'SECRET=hidden',
	'lib/index.js': `import { readFileSync } from 'node:fs'
import { Worker } from 'node:worker_threads'

const attempt = (url) => {
	try { return readFileSync(url, 'utf8') } catch (error) { return error.code }
}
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
	parent: JSON.parse(attempt(new URL('../package.json', import.meta.url))).version,
	query: [attempt(new URL('./data.trie?v=1#top', import.meta.url)), new URL('./data.trie?v=1#top', import.meta.url).search],
	module: attempt(new URL('./needs.js', import.meta.url)),
	worker: await new Promise((resolve, reject) => new Worker(new URL('./worker.js', import.meta.url)).once('message', resolve).once('error', reject)),
	missing: attempt(new URL('./missing.txt', import.meta.url)),
	outside: attempt(new URL('../../outside.txt', import.meta.url)),
	hidden: attempt(new URL('../.env', import.meta.url)),
	link: attempt(new URL('./link.txt', import.meta.url)),
	directory: attempt(new URL('./views/', import.meta.url)) === 'reader view',
	here: new URL('.', import.meta.url).href.endsWith('/'),
})
`,
	'lib/data.trie': 'reader data',
	'lib/template.txt': 'reader template',
	'lib/with space #1.txt': 'reader encoded',
	'lib/commented.txt': 'reader commented',
	'lib/unused.txt': 'reader unused',
	'lib/views/view.txt': 'reader view',
	'lib/needs.js': "import './data.js'\n",
	'lib/worker.js': "import { parentPort } from 'node:worker_threads'\nparentPort.postMessage('from the worker')\n",
}

/** Another package with a file of the same name. */
const other = {
	'package.json': JSON.stringify({ name: 'other', type: 'module', exports: './index.js' }),
	'index.js': "import { readFileSync } from 'node:fs'\nexport const read = () => readFileSync(new URL('./data.trie', import.meta.url), 'utf8')\n",
	'data.trie': 'other data',
}

/** A package of the workspace, in TypeScript. */
const local = {
	'package.json': JSON.stringify({ name: 'local', type: 'module', exports: './index.ts' }),
	'index.ts': "import { readFileSync } from 'node:fs'\n\nexport const read = (): string[] => [readFileSync(new URL('./data.trie', import.meta.url), 'utf8'), 'local marker']\n",
	'data.trie': 'local data',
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
async function build(root: string, adapter: 'bun' | 'cloudflare' | 'node'): Promise<{ output: string; warnings: string }> {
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
		'node_modules/outside.txt': 'outside',
		'server/api/own.txt': 'own file',
		'server/api/files.get.ts': route('import { read } from "reader";\nimport { read as other } from "other";\n\nconst own = () => new URL("./own.txt", import.meta.url).pathname;', '{ ...(await read()), other: other(), own: own().endsWith("/own.txt") }'),
	})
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
	const response = await fetch(`${origin}/api/files`)
	assert.equal(response.status, 200, logs())
	assert.deepEqual(await response.json(), {
		accents: 'ñandú €',
		documented: "new URL('./commented.txt', import.meta.url)",
		plain: 'reader data',
		template: 'reader template',
		encoded: 'reader encoded',
		parent: '1.2.3',
		query: ['reader data', '?v=1'],
		module: "import './data.js'\n",
		worker: 'from the worker',
		missing: 'ENOENT',
		outside: 'ENOENT',
		hidden: 'ENOENT',
		link: 'ENOENT',
		directory: false,
		here: true,
		other: 'other data',
		own: true,
	})
	assert.deepEqual(await copiedFiles(moved), ['data.trie', 'data.trie', 'needs.js', 'package.json', 'template.txt', 'with space _1.txt', 'worker.js'])
	const publicFiles = await readdir(join(moved, 'client'), { recursive: true })
	assert.deepEqual(
		publicFiles.filter((file) => /trie|template|needs|worker|space/.test(file)),
		[],
	)
	assert.doesNotMatch(warnings, /FILE_NAME_CONFLICT/)
	for (const literal of ['../../outside.txt', '../.env', './views/', './needs.js']) assert.ok(warnings.includes(literal), `${literal}: ${warnings}`)
	for (const literal of ['./missing.txt', './unused.txt', './worker.js', './data.trie', './own.txt', '"."']) assert.ok(!warnings.includes(literal), `${literal}: ${warnings}`)
})

test('the node output has the files of a linked package that it bundles, and its source map still points to the module', { timeout: 120_000 }, async (context) => {
	const root = await tempProject(context, 'dependency-files-linked')
	await writeApp(root, {
		...inFolder('packages/local', local),
		'meeko.config.ts': 'export default { modules: ["./modules/sourcemap"] }\n',
		'modules/sourcemap.ts': 'import { defineMeekoModule } from "@meekojs/meeko/framework";\n\nexport default defineMeekoModule({ meta: { name: "sourcemap" }, setup: (_options, meeko) => meeko.extendViteConfig((config) => ({ ...config, build: { ...config.build, sourcemap: true } })) });\n',
		'server/api/files.get.ts': route('import { read } from "local";', 'read()'),
	})
	await symlink(join(root, 'packages', 'local'), join(root, 'node_modules', 'local'), 'junction')
	const { output } = await build(root, 'node')
	await rename(join(root, 'packages'), join(root, 'removed'))

	const { origin, output: logs } = await listening(run({ root, output, remove: () => Promise.resolve() }, [join(output, 'index.mjs')]))
	const response = await fetch(`${origin}/api/files`)
	assert.equal(response.status, 200, logs())
	assert.deepEqual(await response.json(), ['local data', 'local marker'])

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
		...inFolder('node_modules/other', other),
		'server/api/files.get.ts': route('import { read } from "other";', 'read()'),
	})
	const { output, warnings } = await build(root, 'cloudflare')
	assert.match(warnings, /other usa new URL\("\.\/data\.trie", import\.meta\.url\)/)
	assert.match(await readFile(join(output, 'worker.js'), 'utf8'), /new URL\("\.\/data\.trie", import\.meta\.url\)/)
	assert.deepEqual(
		(await readdir(output, { recursive: true })).filter((file) => file.endsWith('.trie')),
		[],
	)
})
