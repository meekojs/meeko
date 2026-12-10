import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { moduleLoaderSource } from '../src/framework/app-manifest.ts'
import { buildProject } from '../src/framework/project.ts'
import { writeStaticApp } from './helpers/static-app.ts'
import { tempProject } from './helpers/temp-project.ts'

type Load = (key: string) => Promise<unknown>
type Importer = (key: string) => Promise<unknown>

let loaders = 0

/** Evaluates the generated loader with `importer` in place of the `import()` of each key. */
async function generatedLoader(cache: boolean, importer: Importer): Promise<{ readonly load: Load; readonly calls: string[] }> {
	const calls: string[] = []
	const name = `__meekoLoaderTest${loaders++}`
	;(globalThis as Record<string, unknown>)[name] = (key: string) => {
		calls.push(key)
		return importer(key)
	}
	const entries = ['/a', '/b'].map((key) => `${JSON.stringify(key)}: () => globalThis.${name}(${JSON.stringify(key)})`).join(',\n')
	const { load } = (await import(`data:text/javascript,${encodeURIComponent(moduleLoaderSource(entries, cache))}`)) as { load: Load }
	return { load, calls }
}

const namespace: Importer = async (key) => ({ key })

test('the cached loader imports a module on its first access and shares that attempt with concurrent and later calls', async () => {
	const { load, calls } = await generatedLoader(true, namespace)
	assert.deepEqual(calls, [], 'nothing is imported before it is asked for')

	const [first, concurrent] = await Promise.all([load('/a'), load('/a')])
	const later = await load('/a')

	assert.deepEqual(calls, ['/a'])
	assert.deepEqual(first, { key: '/a' })
	assert.ok(first === concurrent && first === later, 'every call gets the same module')
})

test('the cached loader forgets a failed import, so the next call imports again', async () => {
	let attempts = 0
	const { load, calls } = await generatedLoader(true, async (key) => {
		if (++attempts === 1) throw new Error('disk hiccup')
		return { key }
	})

	const failures = await Promise.allSettled([load('/a'), load('/a')])
	const retried = await load('/a')

	assert.deepEqual(
		failures.map((failure) => failure.status === 'rejected' && (failure.reason as Error).message),
		['disk hiccup', 'disk hiccup'],
		'both concurrent calls see the failure of the attempt they share',
	)
	assert.deepEqual(retried, { key: '/a' })
	assert.deepEqual(calls, ['/a', '/a'])
})

for (const cache of [true, false]) {
	test(`the ${cache ? 'cached' : 'uncached'} loader rejects a key that the build does not hold without importing anything`, async () => {
		const { load, calls } = await generatedLoader(cache, namespace)

		await assert.rejects(load('/missing'), /Meeko module missing from the build: \/missing/)
		await assert.rejects(load('constructor'), /Meeko module missing from the build: constructor/)

		assert.deepEqual(calls, [])
	})
}

test('the uncached loader imports on every call, as hot module replacement needs in development', async () => {
	const { load, calls } = await generatedLoader(false, namespace)

	await load('/a')
	await load('/a')

	assert.deepEqual(calls, ['/a', '/a'])
})

test('the Node build bakes the cached loader: two loads of a route module are one import', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'server-app-loader')
	await writeStaticApp(root, '{}')

	const { output } = await buildProject(root)
	const { load, manifest } = (await import(pathToFileURL(join(output, 'index.mjs')).href)) as { load: Load; manifest: { routes: { file: string }[] } }
	const page = manifest.routes[0]!.file

	assert.equal(load(page), load(page))
	assert.equal(typeof (await load(page)), 'object')
})
