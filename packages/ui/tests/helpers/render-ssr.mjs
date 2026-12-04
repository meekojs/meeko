import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { routeKey } from '../../../meeko/dist/app/runtime/navigation.js'
import { compile } from '../../../meeko/dist/compiler.js'
import { createRoot, provide } from '../../../meeko/dist/index.js'
import { readComponent, relink } from './ui-source.mjs'

/**
 * Compiles a real component of the package, and the page of a test that uses it, with the same runtime instance, and
 * renders the page to a string: the SSR of the component without an application. `name` is the component as
 * `readComponent` finds it (`Accordion`, `ItemGroup`) and its tag in `template` is `<Component>`; `also` names more
 * components of the page, each with the tag of its own name (`<Item>`). The comments of the output are removed.
 *
 * @param {import('node:test').TestContext} context
 * @param {string} name
 * @param {string} template
 * @param {{ also?: string[], script?: string }} [options] More components for the page, and code for its `<script>`.
 */
export async function renderComponent(context, name, template, { also = [], script = '' } = {}) {
	const parent = fileURLToPath(new URL('../../.meeko/', import.meta.url))
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(parent + 'render-ssr-')
	context.after(() => rm(directory, { recursive: true, force: true }))
	const runtime = (path) => JSON.stringify(new URL(`../../../meeko/dist/${path}`, import.meta.url).href)
	const write = async (file, source) => {
		const code = compile(source, `${directory}/${file}.meeko`)
			.code.replaceAll('from "@meekojs/meeko/internal"', `from ${runtime('internal.js')}`)
			.replaceAll('from "@meekojs/meeko"', `from ${runtime('index.js')}`)
			.replace(/from ["'](\.[^"']*)["']/g, (_, specifier) => relink(specifier, file))
		await writeFile(`${directory}/${file}.ts`, code)
	}
	const copies = new Set()
	// The component, the internal ones it renders and the siblings it imports, each once.
	const addCopy = async (copy) => {
		if (copies.has(copy)) return
		copies.add(copy)
		const source = await readComponent(copy)
		await write(basename(copy), source)
		for (const [, internal] of source.matchAll(/from ["']\.\.\/internal\/(\w+)\.meeko["']/g)) await addCopy(internal)
		for (const [, sibling] of source.matchAll(/from ["']\.\.\/(\w+)\/Index\.meeko["']/g)) await addCopy(sibling)
	}
	for (const copy of [name, ...also]) await addCopy(copy)
	const imports = [name, ...also].map((copy) => `import * as ${copy === name ? 'Component' : copy} from "./${basename(copy)}.meeko"`).join('\n')
	await write('Page', `<script lang="ts">import { signal } from "@meekojs/meeko"\n${imports}\n${script}</script><template>${template}</template>`)
	const page = await import(pathToFileURL(`${directory}/Page.ts`).href)
	return createRoot(() => {
		provide(routeKey, {})
		return page.renderToString({}).replace(/<!--.*?-->/g, '')
	})
}
