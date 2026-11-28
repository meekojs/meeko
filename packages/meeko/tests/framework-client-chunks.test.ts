import type { Rolldown } from 'vite'

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { clientCodeSplitting } from '../src/framework/client-chunks.ts'
import { tempProject } from './helpers/temp-project.ts'

/**
 * A client graph like Meeko's: the entry imports the `resolveComponent` loader, which imports each
 * component by name, and loads each page with `import()`. Page one uses A and B, which share a
 * helper; page two uses C.
 */
const fixture: Readonly<Record<string, string>> = {
	'entry.js': [
		'import { loaders } from "./.meeko/generated/components.ts";',
		'import { boot } from "./lib/boot.js";',
		'globalThis.app = { boot, loaders, pages: { one: () => import("./pages/one.js"), two: () => import("./pages/two.js") } };',
	].join('\n'),
	'.meeko/generated/components.ts': 'export const loaders = { A: () => import("../../components/A.js"), B: () => import("../../components/B.js"), C: () => import("../../components/C.js") };',
	'lib/boot.js': 'export const boot = () => "boot";',
	'pages/one.js': 'import { a } from "../components/A.js";\nimport { b } from "../components/B.js";\nexport default () => a() + b();',
	'pages/two.js': 'import { c } from "../components/C.js";\nexport default () => c();',
	'components/helper.js': 'export const helper = (value) => `<${value}>`;',
	'components/A.js': 'import { helper } from "./helper.js";\nexport const a = () => helper("component a");',
	'components/B.js': 'import { helper } from "./helper.js";\nexport const b = () => helper("component b");',
	'components/C.js': 'export const c = () => "component c";',
}

async function buildFixture(root: string): Promise<Rolldown.OutputChunk[]> {
	for (const [file, source] of Object.entries(fixture)) {
		await mkdir(dirname(join(root, file)), { recursive: true })
		await writeFile(join(root, file), source)
	}
	const vite = await import('vite')
	const result = await vite.build({
		root,
		configFile: false,
		logLevel: 'silent',
		build: {
			write: false,
			rollupOptions: { input: join(root, 'entry.js'), output: { codeSplitting: clientCodeSplitting(root) } },
		},
	})
	const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[]
	return outputs.flatMap((output) => output.output.filter((item): item is Rolldown.OutputChunk => item.type === 'chunk'))
}

const holding = (chunks: readonly Rolldown.OutputChunk[], file: string): Rolldown.OutputChunk => {
	const found = chunks.filter((chunk) => Object.keys(chunk.modules).some((id) => id.replaceAll('\\', '/').endsWith(`/${file}`)))
	assert.equal(found.length, 1, `${file} is in exactly one chunk`)
	return found[0]!
}

test('the client build joins the modules that the same routes load, even when resolveComponent imports each one', { timeout: 60_000 }, async (context) => {
	const root = await tempProject(context, 'client-chunks')
	const chunks = await buildFixture(root)
	const entry = holding(chunks, 'entry.js')
	// A, B and the helper only they use are needed by page one alone: one chunk, not three.
	const one = holding(chunks, 'components/A.js')
	assert.equal(holding(chunks, 'components/B.js'), one)
	assert.equal(holding(chunks, 'components/helper.js'), one)
	assert.notEqual(holding(chunks, 'components/C.js'), one)
	// Each page keeps its own lazy chunk, and the entry carries no code of a single route.
	assert.notEqual(holding(chunks, 'pages/one.js'), one)
	assert.notEqual(holding(chunks, 'pages/one.js'), holding(chunks, 'pages/two.js'))
	for (const file of ['components/A.js', 'components/B.js', 'components/C.js', 'components/helper.js', 'pages/one.js', 'pages/two.js']) assert.notEqual(holding(chunks, file), entry, `${file} is not in the entry`)
	assert.equal(holding(chunks, 'lib/boot.js'), entry)
	assert.ok(holding(chunks, 'pages/one.js').imports.includes(one.fileName), 'page one imports the chunk of its components')
	assert.ok(!holding(chunks, 'pages/two.js').imports.includes(one.fileName), 'page two does not load the components of page one')
	// The names depend on the project-relative ids only: another folder gives the same files.
	const again = await buildFixture(await tempProject(context, 'client-chunks-again'))
	assert.deepEqual(again.map((chunk) => chunk.fileName).sort(), chunks.map((chunk) => chunk.fileName).sort())
})
