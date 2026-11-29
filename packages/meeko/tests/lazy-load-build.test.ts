import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { buildProject } from '../src/framework/project.ts'
import { staticAppConfig, writeStaticApp } from './helpers/static-app.ts'
import { tempProject } from './helpers/temp-project.ts'

/** A component with `load:lazy`: its template text marks the chunk that holds it. */
const panel = (marker: string): string => `<script lang="ts">
const props = defineProps<{ title: string }>();
</script>
<template><aside class="${marker}"><h2>{props.title}</h2></aside></template>
`

test('the client build puts a load:lazy component in its own chunk, which only the page imports with import(), and SSR leaves its region empty', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'lazy-load-build')
	await writeStaticApp(root, staticAppConfig)
	await mkdir(join(root, 'app', 'components'), { recursive: true })
	await writeFile(join(root, 'app', 'components', 'LazyPanel.meeko'), panel('lazy-panel-marker'))
	await writeFile(join(root, 'app', 'components', 'EagerPanel.meeko'), panel('eager-panel-marker'))
	await writeFile(join(root, 'app', 'components', 'ImportedPanel.meeko'), panel('imported-panel-marker'))
	// LazyPanel is autoimported, ImportedPanel comes from an import of the script; EagerPanel is a plain tag.
	await writeFile(
		join(root, 'app', 'pages', 'index.meeko'),
		`<script lang="ts">
import * as ImportedPanel from "../components/ImportedPanel.meeko";
</script>
<template><p id="home">home-page-marker</p><section><LazyPanel load:lazy="visible" title="Lazy" /></section><ImportedPanel load:lazy="idle" title="Imported" /><EagerPanel title="Eager" /></template>
`,
	)
	const result = await buildProject(root)
	const html = await readFile(join(result.output, 'index.html'), 'utf8')
	assert.match(html, /home-page-marker/)
	assert.match(html, /eager-panel-marker/)
	assert.doesNotMatch(html, /lazy-panel-marker|imported-panel-marker/, 'SSR never renders a load:lazy component')
	assert.match(html, /<section><!--meeko:if:\d+--><!--\/meeko:if:\d+--><\/section>/)
	const assets = (await readdir(join(result.output, 'assets'))).filter((file) => file.endsWith('.js'))
	const code = new Map(await Promise.all(assets.map(async (file) => [file, await readFile(join(result.output, 'assets', file), 'utf8')] as const)))
	const holding = (marker: string): string => {
		const found = [...code].filter(([, text]) => text.includes(marker)).map(([file]) => file)
		assert.equal(found.length, 1, `${marker} is in one chunk: ${found.join(', ')}`)
		return found[0]!
	}
	const page = holding('home-page-marker')
	// A plain tag goes with the modules that the page loads with it.
	const eager = holding('eager-panel-marker')
	assert.ok(eager === page || new RegExp(`from\\s*"[^"]*${eager.replace(/[.]/g, '\\.')}"`).test(code.get(page)!), `${eager} is a static import of ${page}`)
	for (const marker of ['lazy-panel-marker', 'imported-panel-marker']) {
		const chunk = holding(marker)
		assert.ok(chunk !== page && chunk !== eager, `${marker} has its own chunk: ${chunk}`)
		// Only the page reaches it, with import(): no registry of resolveComponent lists it.
		const importers = [...code].filter(([file, text]) => file !== chunk && text.includes(chunk)).map(([file]) => file)
		assert.deepEqual(importers, [page], `${marker} is imported by ${importers.join(', ')}`)
		assert.match(code.get(page)!, new RegExp(`import\\([^)]*${chunk.replace(/[.]/g, '\\.')}`), `${marker} loads with import()`)
	}
})
