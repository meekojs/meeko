import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { compile } from '../../meeko/dist/compiler.js'
import { createRoot, provide } from '../../meeko/dist/index.js'
import { uiDefaultsKey } from '../dist/app/utils/defaults.js'

/** Compiles the real <UILayoutDefault> and a page that uses it, and renders it in SSR. */
async function render(context, template, defaults) {
	const parent = fileURLToPath(new URL('../.meeko/', import.meta.url))
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(parent + 'layout-default-')
	context.after(() => rm(directory, { recursive: true, force: true }))
	const runtime = (path) => JSON.stringify(new URL(`../../meeko/dist/${path}`, import.meta.url).href)
	const write = async (file, source) => {
		const code = compile(source, `${directory}/${file}.meeko`)
			.code.replaceAll('from "@meekojs/meeko/internal"', `from ${runtime('internal.js')}`)
			.replaceAll('from "@meekojs/meeko"', `from ${runtime('index.js')}`)
			.replace(/from ["']\.\/(\w+)\.meeko["']/g, 'from "./$1.ts"')
			.replace(/from ["'](?:\.\.\/)+(utils|theme(?:\/components)?)\/([\w-]+)["']/g, (_, folder, utility) => `from ${JSON.stringify(new URL(`../dist/app/${folder}/${utility}.js`, import.meta.url).href)}`)
		await writeFile(`${directory}/${file}.ts`, code)
	}
	await write('LayoutDefault', await readFile(new URL('../src/app/components/Layout/Default.meeko', import.meta.url), 'utf8'))
	await write('Page', `<script lang="ts">import * as UILayoutDefault from "./LayoutDefault.meeko"</script><template>${template}</template>`)
	const page = await import(pathToFileURL(`${directory}/Page.ts`).href)
	return createRoot(() => {
		if (defaults) provide(uiDefaultsKey, defaults)
		return page
			.renderToString({})
			.replace(/<!--.*?-->/g, '')
			.replace(/ data-meeko="[^"]*"/g, '')
	})
}

/** The opening tag of the first element whose markup matches `pattern`. */
function tag(html, pattern) {
	const found = [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).find((value) => pattern.test(value))
	assert.ok(found, `no tag matches ${pattern}`)
	return found
}
const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const classes = (markup) => attribute(markup, 'class')?.split(' ') ?? []

test('UILayoutDefault: one focusable main with its skip link, between the header and the footer', async (context) => {
	const html = await render(context, '<UILayoutDefault><snippet name="header"><header>Brand</header></snippet><p>Body</p><snippet name="footer"><footer>End</footer></snippet></UILayoutDefault>')
	assert.equal([...html.matchAll(/<main\b/g)].length, 1)
	const main = tag(html, /<main\b/)
	assert.equal(attribute(main, 'id'), 'contenido')
	assert.equal(attribute(main, 'tabindex'), '-1')
	assert.equal(attribute(tag(html, /<a\b/), 'href'), '#contenido')
	assert.match(html, /<a[^>]*>\s*Saltar al contenido\s*<\/a>/)
	// The order of the document: skip link, header, main and footer.
	const order = ['Saltar al contenido', '<header>Brand</header>', '<p>Body</p>', '<footer>End</footer>'].map((text) => html.indexOf(text))
	assert.ok(order.every((at) => at >= 0) && order.every((at, index) => index === 0 || at > order[index - 1]), `the zones keep their order: ${order}`)
	// The content brings the landmarks: the zones are <div>, so a <header> never nests in another one.
	assert.equal([...html.matchAll(/<header\b/g)].length, 1)
	assert.equal([...html.matchAll(/<footer\b/g)].length, 1)
	assert.ok(classes(main).includes('flex-1'), 'main takes the rest of the column')
	assert.ok(classes(tag(html, /min-h-dvh/)).includes('flex-col'))
})

test('UILayoutDefault: without the header and footer snippets there are no wrappers', async (context) => {
	const html = await render(context, '<UILayoutDefault><p>Body</p></UILayoutDefault>')
	assert.equal([...html.matchAll(/<div\b/g)].length, 1, 'only the root')
	assert.ok(html.includes('<p>Body</p>'))
})

test('UILayoutDefault: mainId, mainLang, skipLabel and the other attributes', async (context) => {
	const html = await render(context, '<UILayoutDefault mainId="main" mainLang="en" skipLabel="Ir al texto" lang="es" data-shell="app"><p>Body</p></UILayoutDefault>')
	const main = tag(html, /<main\b/)
	assert.equal(attribute(main, 'id'), 'main')
	assert.equal(attribute(main, 'lang'), 'en')
	assert.equal(attribute(tag(html, /<a\b/), 'href'), '#main')
	assert.match(html, /<a[^>]*>\s*Ir al texto\s*<\/a>/)
	const root = tag(html, /min-h-dvh/)
	assert.equal(attribute(root, 'lang'), 'es')
	assert.equal(attribute(root, 'data-shell'), 'app')
})

test('UILayoutDefault: class, ui and ui.defaults reach their slots, the instance last', async (context) => {
	const defaults = { layoutDefault: { class: 'app-shell', ui: { main: 'app-main', header: 'app-header' } } }
	const html = await render(context, '<UILayoutDefault class="mine" bind:ui="{ main: \'my-main\', footer: \'my-footer\' }"><snippet name="header">H</snippet><p>Body</p><snippet name="footer">F</snippet></UILayoutDefault>', defaults)
	const root = classes(tag(html, /min-h-dvh/))
	assert.ok(root.includes('app-shell') && root.includes('mine'))
	assert.ok(root.indexOf('app-shell') < root.indexOf('mine'), 'the class of the instance comes after the one of ui.defaults')
	const main = classes(tag(html, /<main\b/))
	assert.ok(main.includes('app-main') && main.includes('my-main'))
	assert.ok(classes(tag(html, /app-header/)).includes('shrink-0'))
	assert.ok(classes(tag(html, /my-footer/)).includes('shrink-0'))
})
