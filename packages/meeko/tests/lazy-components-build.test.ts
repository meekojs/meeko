import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'

import { adapterEntry } from '../src/framework/build-outputs.ts'
import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { buildProject } from '../src/framework/project.ts'
import { missingRuntime, runtimeCommand } from './conformance/harness.ts'
import { listening, run, stopServers } from './helpers/cluster-project.ts'
import { writeLazyComponentsApp } from './helpers/lazy-components-app.ts'
import { createTempProject } from './helpers/temp-project.ts'

describe('defineLazyComponents in the bun output', { skip: missingRuntime('bun'), timeout: 240_000 }, () => {
	let project: Awaited<ReturnType<typeof createTempProject>>
	let origin: string
	/** The URL of the only chunk of the browser that holds `marker`. */
	let chunkOf: (marker: string) => string

	before(async () => {
		project = await createTempProject('lazy-components-build')
		await writeLazyComponentsApp(project.root, "{ server: { adapter: 'bun' } }")
		const { output } = await buildProject(project.root)
		const assets = join(output, 'client', 'assets')
		const code = new Map<string, string>()
		for (const file of await readdir(assets)) if (file.endsWith('.js')) code.set(`/assets/${file}`, await readFile(join(assets, file), 'utf8'))
		chunkOf = (marker) => {
			const found = [...code].filter(([, text]) => text.includes(marker)).map(([url]) => url)
			assert.equal(found.length, 1, `${marker} is in one chunk: ${found.join(', ')}`)
			return found[0]!
		}
		;({ origin } = await listening(run({ root: project.root, output: project.root, remove: async () => {} }, [join(project.root, adapterEntry('bun'))], {}, runtimeCommand('bun'))))
	})

	test('its keys, and the props and events of the component it chooses, pass meeko check', async () => {
		await checkFrameworkProject(project.root)
	})

	after(async () => {
		await stopServers()
		await project?.remove()
	})

	const markers = ['classic-home-marker', 'bold-home-marker', 'plain-home-marker', 'star-badge-marker', 'moon-badge-marker']

	for (const [design, chosen, color] of [
		['classic', ['classic-home-marker'], '#010203'],
		['bold', ['bold-home-marker', 'star-badge-marker'], '#040506'],
	] as const) {
		test(`/${design} paints its components with their styles and announces their code alone`, async () => {
			const response = await fetch(`${origin}/${design}`)
			const html = await response.text()
			assert.equal(response.status, 200, html)
			assert.ok(html.slice(0, html.indexOf('</head>')).includes(color), 'its styles are in the head')
			const body = html.slice(html.indexOf('<div id="app">'), html.indexOf('<script id="meeko-payload"'))
			for (const marker of markers) {
				const used = (chosen as readonly string[]).includes(marker)
				assert.equal(body.includes(marker), used, `${marker} in the HTML`)
				assert.equal(html.includes(chunkOf(marker)), used, `the chunk of ${marker} in the preloads`)
			}
		})
	}

	test('a page that renders none announces none', async () => {
		const html = await (await fetch(`${origin}/about`)).text()
		assert.match(html, /id="about"/)
		for (const marker of markers) assert.ok(!html.includes(chunkOf(marker)), marker)
	})

	test('a key that is not in the registry is an error of the page, not an empty one', async () => {
		assert.equal((await fetch(`${origin}/unknown`)).status, 500)
	})
})
