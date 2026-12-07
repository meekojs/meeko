import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { routeKey } from '../../meeko/dist/app/runtime/navigation.js'
import { compile } from '../../meeko/dist/compiler.js'
import { createRoot, provide } from '../../meeko/dist/index.js'
import { uiDefaultsKey } from '../dist/app/utils/defaults.js'
import { validateDefaults } from '../dist/defaults.js'
import { readComponent, relink } from './helpers/ui-source.mjs'

/** Compiles UINavigationTabs, with its badge and its link, and a page that uses it, and renders it in SSR with `ui.defaults`. */
async function render(context, template, defaults) {
	const parent = fileURLToPath(new URL('../.meeko/', import.meta.url))
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(parent + 'navigation-tabs-')
	context.after(() => rm(directory, { recursive: true, force: true }))
	const runtime = (path) => JSON.stringify(new URL(`../../meeko/dist/${path}`, import.meta.url).href)
	const write = async (file, source) => {
		const code = compile(source, `${directory}/${file}.meeko`)
			.code.replaceAll('from "@meekojs/meeko/internal"', `from ${runtime('internal.js')}`)
			.replaceAll('from "@meekojs/meeko"', `from ${runtime('index.js')}`)
			.replace(/from ["'](\.[^"']*)["']/g, (_, specifier) => relink(specifier, file))
		await writeFile(`${directory}/${file}.ts`, code)
	}
	await write('ItemLink', await readComponent('ItemLink'))
	// onMounted is an auto-import of the app; this compilation has no app, so it imports it.
	const autoImports = (source) => source.replace(/(<script[^>]*>)/, '$1\nimport { onMounted } from "@meekojs/meeko"')
	await write('Badge', await readComponent('Badge'))
	await write('NavigationTabs', autoImports(await readComponent('NavigationTabs')))
	await write('Page', `<script lang="ts">import * as UINavigationTabs from "./NavigationTabs.meeko"</script><template>${template}</template>`)
	const page = await import(pathToFileURL(`${directory}/Page.ts`).href)
	return createRoot(() => {
		provide(routeKey, {})
		if (defaults) provide(uiDefaultsKey, defaults)
		return page.renderToString({}).replace(/<!--.*?-->/g, '')
	})
}

/** The classes of each badge of the row, in order: the spans of its links that carry a background. */
const badges = (html) => [...html.matchAll(/<a\b[^>]*>[^<]*<span\b[^>]*class="([^"]*)"/g)].map(([, value]) => value.split(' '))

const template = `<UINavigationTabs label="Filtro" bind:items="[{ label: 'Todas', href: '#todas', badge: '3' }, { label: 'Activas', href: '#activas', badge: '2', badgeColor: 'success' }]" />`

/** The classes of the <nav> of the row. */
const rowClasses = (html) => html.match(/<nav\b[^>]*?class="([^"]*)"/)[1].split(' ')

test('layout="segmented" is the segmented row, and the removed variant does not change it', async (context) => {
	// The types reject `variant` (tests/types/ui-options.ts): it is a treatment of the catalog, not a layout.
	const html = await render(context, template + template.replace('<UINavigationTabs', '<UINavigationTabs variant="segmented"') + template.replace('<UINavigationTabs', '<UINavigationTabs layout="segmented"'))
	const [plain, legacy, segmented] = html.split('</nav>')
	assert.deepEqual(rowClasses(legacy), rowClasses(plain), 'variant="segmented" adds no class: the row stays underlined')
	assert.ok(rowClasses(legacy).includes('border-b-ui-border') && !rowClasses(legacy).includes('rounded-lg'))
	assert.match(legacy, /<span aria-hidden="true" class="[^"]*position-anchor/, 'and keeps its indicator')
	assert.ok(rowClasses(segmented).includes('rounded-lg') && rowClasses(segmented).includes('bg-ui-control-active'), rowClasses(segmented).join(' '))
	assert.doesNotMatch(segmented, /position-anchor/, 'a segmented row has no indicator')
	assert.doesNotMatch(html, /\s(?:layout|variant)=/, 'neither reaches the element')
})

test('a counter without badgeColor takes the color of ui.defaults.badge, and badgeColor wins over it', async (context) => {
	const defaults = { badge: { color: 'primary' } }
	validateDefaults(defaults)
	const [own, colored] = badges(await render(context, template, defaults))
	assert.ok(own.includes('tone-primary') && own.includes('bg-tone-3') && !own.includes('bg-control'), own.join(' '))
	assert.ok(colored.includes('tone-success') && colored.includes('bg-tone-3') && !colored.includes('tone-primary'), colored.join(' '))
})

test('without ui.defaults a counter without badgeColor is neutral, the default of UIBadge', async (context) => {
	const [own] = badges(await render(context, template))
	// The neutral soft badge reads the context: the page is the semantic tokens.
	assert.ok(own.includes('bg-ui-control') && own.includes('text-ui-muted'), own.join(' '))
})
