import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'

// `@meekojs/meeko/auth` must run wherever `./server` runs (Node, Bun, Deno, workerd) using only
// Web APIs and Web Crypto. Unlike `./server`, it does not even need node:async_hooks.
const tooling = /(?:^|\/)node_modules\/(?:\.(?:pnpm|bun)\/[^/]+\/node_modules\/)?(?:typescript|@typescript\/typescript6|postcss|ws|esbuild|vite|rolldown)\//

async function entry(subpath: string): Promise<string> {
	const manifest = JSON.parse(await readFile(resolve('package.json'), 'utf8')) as { exports: Record<string, { default: string }> }
	const target = manifest.exports[subpath]?.default
	assert.ok(target, `package.json does not export ${subpath}`)
	return resolve(target)
}

for (const platform of ['neutral', 'browser'] as const) {
	test(`the ./auth entry bundles for a ${platform} platform without any node: import or build tooling`, async () => {
		const result = await build({
			entryPoints: [await entry('./auth')],
			bundle: true,
			format: 'esm',
			platform,
			write: false,
			metafile: true,
			outdir: 'out',
			// Kept external only to be listed below: the assertion is that nothing is.
			external: ['node:*'],
			logLevel: 'silent',
		})
		const output = Object.values(result.metafile.outputs)[0]
		assert.ok(output)
		const external = [...new Set(output.imports.filter((item) => item.external).map((item) => item.path))]
		assert.deepEqual(external, [])
		const inputs = Object.keys(result.metafile.inputs).map((input) => input.replaceAll('\\', '/'))
		assert.ok(!inputs.some((input) => tooling.test(input)), inputs.join('\n'))
		// The server runtime (rendering, the dispatcher, adapters) stays out: only small helpers come in.
		assert.ok(!inputs.some((input) => /\/dist\/(?:node|bun|deno|cloudflare|build|compiler|vite|password)\.js$/.test(input)), inputs.join('\n'))
	})
}
