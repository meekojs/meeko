import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { compile } from '../../meeko/dist/compiler.js'
import { createRoot } from '../../meeko/dist/index.js'
import { readComponent, relink } from './helpers/ui-source.mjs'

// The compiler condenses the whitespace of a template, except inside <pre>: there each character renders. The
// lines of <UIDiff> are spans inside its <pre>, so its template must keep them glued, one line feed per line.
test('UIDiff paints each line of its <pre> without the whitespace of the template', async (context) => {
	const parent = fileURLToPath(new URL('../.meeko/', import.meta.url))
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(parent + 'diff-whitespace-')
	context.after(() => rm(directory, { recursive: true, force: true }))
	const runtime = (path) => JSON.stringify(new URL(`../../meeko/dist/${path}`, import.meta.url).href)
	const write = async (file, source) => {
		const code = compile(source, `${directory}/${file}.meeko`)
			.code.replaceAll('from "@meekojs/meeko/internal"', `from ${runtime('internal.js')}`)
			.replaceAll('from "@meekojs/meeko"', `from ${runtime('index.js')}`)
			.replace(/from ["'](\.[^"']*)["']/g, (_, specifier) => relink(specifier, file))
		await writeFile(`${directory}/${file}.ts`, code)
	}
	await write('Diff', await readComponent('Diff'))
	await write('Page', `<script lang="ts">import * as UIDiff from "./Diff.meeko"</script><template><UIDiff label="Cambios" diff="-antes\n+después" /></template>`)
	const page = await import(pathToFileURL(`${directory}/Page.ts`).href)
	const html = createRoot(() => page.renderToString({}))
		.replace(/<!--.*?-->/g, '')
		.replace(/ data-meeko="[^"]*"/g, '')
	const pre = /<pre\b[^>]*>([\s\S]*)<\/pre>/.exec(html)?.[1] ?? ''
	const text = pre.replace(/<[^>]+>/g, '')
	assert.ok(text.includes('-antes\n') && text.includes('+después\n'), `each line ends with its line feed: ${JSON.stringify(text)}`)
	assert.doesNotMatch(text, /\n[\t ]|^[\t\n ]/, `no indentation of the template inside the <pre>: ${JSON.stringify(text)}`)
})
