import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { routeKey } from '../../meeko/dist/app/runtime/navigation.js'
import { compile } from '../../meeko/dist/compiler.js'
import { createRoot, provide } from '../../meeko/dist/index.js'
import { cardTheme } from '../dist/app/components/Card/theme.js'
import { linkCardTheme } from '../dist/app/components/LinkCard/theme.js'
import { variants as catalog } from '../dist/app/theme/base/variants.js'
import { cardTheme as exported, linkCardTheme as exportedLink } from '../dist/app/theme/index.js'
import { uiDefaultsKey } from '../dist/app/utils/defaults.js'
import { readComponent, relink } from './helpers/ui-source.mjs'

const components = ['Card', 'LinkCard']

/** Compiles UICard and UILinkCard and a page that uses them, and renders it in SSR with the given `ui.defaults`. */
async function render(context, template, defaults) {
	const parent = fileURLToPath(new URL('../.meeko/', import.meta.url))
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(parent + 'card-theme-')
	context.after(() => rm(directory, { recursive: true, force: true }))
	const runtime = (path) => JSON.stringify(new URL(`../../meeko/dist/${path}`, import.meta.url).href)
	const write = async (file, source) => {
		const code = compile(source, `${directory}/${file}.meeko`)
			.code.replaceAll('from "@meekojs/meeko/internal"', `from ${runtime('internal.js')}`)
			.replaceAll('from "@meekojs/meeko"', `from ${runtime('index.js')}`)
			.replace(/from ["'](\.[^"']*)["']/g, (_, specifier) => relink(specifier, file))
		await writeFile(`${directory}/${file}.ts`, code)
	}
	for (const name of components) {
		const source = await readComponent(name)
		// useId is an auto-import of the app; this compilation has no app, so it imports it.
		await write(name, source.includes('useId()') && !/import \{[^}]*\buseId\b/.test(source) ? source.replace(/(<script[^>]*>)/, '$1\nimport { useId } from "@meekojs/meeko"') : source)
	}
	const imports = components.map((name) => `import * as UI${name} from "./${name}.meeko"`).join('; ')
	await write('Page', `<script lang="ts">${imports}</script><template>${template}</template>`)
	const page = await import(pathToFileURL(`${directory}/Page.ts`).href)
	return createRoot(() => {
		provide(routeKey, {})
		if (defaults) provide(uiDefaultsKey, defaults)
		return page.renderToString({}).replace(/<!--.*?-->/g, '')
	})
}

const decode = (value) => value.replaceAll('&amp;', '&').replaceAll('&gt;', '>').replaceAll('&lt;', '<').split(' ')
/** The classes of every element that opens with `tag`, in order. */
const classesOf = (html, tag) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*?class="([^"]*)"`, 'g'))].map(([, value]) => decode(value))
/** The classes of each card: its <section>, the <p> of its description and its body. */
const cardsOf = (html) => {
	const bodies = [...html.matchAll(/<\/header>\s*<div class="([^"]*)"/g)].map(([, value]) => decode(value))
	return classesOf(html, 'section').map((base, index) => ({ base, description: classesOf(html, 'p')[index], body: bodies[index] }))
}

const treatments = ['surface', 'outline', 'soft', 'subtle', 'solid', 'glass', 'plain']
const colors = ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger']
const card = (props = '') => `<UICard title="T" description="D"${props}>Body</UICard>`

test('@meekojs/ui/theme exports the card recipes', () => {
	assert.equal(exported, cardTheme)
	assert.equal(exportedLink, linkCardTheme)
})

test('without props UICard is the surface of before: a neutral surface with the surface, border and text of the context, radius lg and padding md', async (context) => {
	const [{ base, description }] = cardsOf(await render(context, card()))
	const recipe = cardTheme()
	assert.deepEqual(base, recipe.base().split(' '))
	for (const name of ['group/card', 'border-(length:--ui-border-width)', 'border-ui-border', 'bg-ui-surface', 'text-ui-foreground', 'tone-neutral', 'ui-surface-neutral', 'rounded-lg', '[--card-padding:var(--ui-card-padding,var(--ui-space-5))]', 'meeko-ui-component']) assert.ok(base.includes(name), name)
	assert.ok(description.includes('text-ui-muted'), 'the description is the muted text')
	assert.ok(!base.some((name) => name.startsWith('shadow-')), 'no shadow by default')
	assert.ok(!base.some((name) => name.startsWith('not-disabled:')), 'a card does not react to the pointer')
	for (const name of ['bg-tone-2', 'border-tone-6', 'text-tone-11']) assert.ok(!base.includes(name), `${name}: the neutral card reads the colors of the context`)
})

test('every pair of variant and color paints the root with the catalog, without the pointer states', async (context) => {
	const template = treatments.flatMap((variant) => colors.map((color) => card(` variant="${variant}" color="${color}"`))).join('')
	const html = await render(context, template)
	const rendered = cardsOf(html)
	assert.equal(rendered.length, treatments.length * colors.length)
	let index = 0
	for (const variant of treatments) {
		for (const color of colors) {
			const { base, description, body } = rendered[index++]
			assert.ok(!base.some((name) => name.startsWith('not-disabled:')), `${variant}/${color}: no pointer states`)
			assert.ok(base.includes('group/card') && base.includes('rounded-lg'), `${variant}/${color}: the structure stays`)
			assert.ok(!body.some((name) => /^(?:bg|border|text)-(?:tone|primary|secondary|neutral|success|info|warning|danger)-|^tone-/.test(name)), `${variant}/${color}: the color goes to the root, not to the body`)
			assert.ok(base.includes(`tone-${color}`), `${variant}/${color}: the tone of its color`)
			// The treatments that paint a background are a surface for the content: the root paints with its tone and the
			// body declares the context (the root cannot read the accent of its parent and declare it at once). A neutral
			// filled one is the neutral context, on the root.
			const family = { solid: 'solid', soft: 'soft', subtle: 'subtle', surface: 'subtle' }[variant]
			const neutral = family && color === 'neutral' && variant !== 'solid'
			assert.deepEqual(
				base.filter((name) => /^ui-(?:surface|paint|context)/.test(name)),
				neutral ? ['ui-surface-neutral'] : family ? [`ui-paint-${family}`] : [],
				`${variant}/${color}: its paint`,
			)
			assert.deepEqual(
				body.filter((name) => /^ui-(?:surface|paint|context)/.test(name)),
				family && !neutral ? [`ui-context-${family}`] : [],
				`${variant}/${color}: the context of its content`,
			)
			if (variant === 'plain') {
				assert.ok(!base.some((name) => /^(?:bg|text)-/.test(name)), `plain/${color} does not paint`)
				continue
			}
			const still = catalog.variant[variant].split(' ').filter((name) => !name.startsWith('not-disabled:'))
			// A neutral card reads the colors of its context instead of its scale.
			const replaced = color !== 'neutral' ? null : variant === 'surface' ? /^(?:text-tone-11|bg-tone-2|border-tone-6)$/ : variant === 'soft' ? /^(?:text-tone-11|bg-tone-3)$/ : /^text-tone-11$/
			for (const name of still) if (!replaced?.test(name)) assert.ok(base.includes(name), `${variant}/${color}: ${name}`)
			if (color === 'neutral' && variant !== 'solid') {
				assert.ok(base.includes('text-ui-foreground'), `${variant}/neutral: the text of the context`)
				assert.ok(description.includes('text-ui-muted'), `${variant}/neutral: the muted description`)
			}
		}
	}
	assert.doesNotMatch(html, /<section[^>]*\s(?:variant|color|radius|elevation|appearance)=/, 'the look is classes, not attributes')
})

test('solid keeps the text of its contrast readable, and soft neutral is the hovered control of before', async (context) => {
	const [solid, soft] = cardsOf(await render(context, card(' variant="solid" color="primary"') + card(' variant="soft"')))
	for (const name of ['tone-primary', 'ui-paint-solid', 'bg-tone-9', 'text-tone-contrast', 'border-transparent', '[&_:where(p,li):not([class])]:text-inherit']) assert.ok(solid.base.includes(name), name)
	assert.ok(solid.body.includes('ui-context-solid'), 'the body declares the context of the solid')
	assert.ok(!solid.description.includes('text-ui-muted'), 'the description of a solid inherits its contrast text')
	for (const name of ['bg-ui-control-hover', 'text-ui-foreground', 'border-transparent', 'ui-surface-neutral']) assert.ok(soft.base.includes(name), name)
})

test('glass paints with the alpha gray whatever its color', async (context) => {
	const rendered = cardsOf(await render(context, colors.map((color) => card(` variant="glass" color="${color}"`)).join('')))
	for (const [index, { base }] of rendered.entries()) {
		for (const name of ['bg-gray-a3', 'border-gray-a6', 'backdrop-blur-md', 'border-(length:--ui-border-width)']) assert.ok(base.includes(name), `${colors[index]}: ${name}`)
		assert.ok(!base.includes('bg-ui-surface') && !base.some((name) => name.startsWith('ui-surface')), 'the glass replaces the surface, and is not one')
	}
})

test('radius, elevation, padding and density reach the root', async (context) => {
	const [round, flat, dense] = cardsOf(await render(context, card(' radius="full" elevation="md" padding="lg"') + card(' radius="none" elevation="none"') + card(' density="compact"')))
	for (const name of ['rounded-full', 'shadow-md', '[--card-padding:var(--ui-card-padding,var(--ui-space-6))]']) assert.ok(round.base.includes(name), name)
	assert.ok(!round.base.includes('rounded-lg'))
	for (const name of ['rounded-none', 'shadow-none']) assert.ok(flat.base.includes(name), name)
	assert.ok(dense.base.includes('[--card-padding:var(--ui-card-padding,var(--ui-space-3))]'))
})

test('the class of the instance is merged with Tailwind Merge and wins over the recipe', async (context) => {
	const html = await render(context, card(' class="rounded-none bg-red-500 border-blue-500 shadow-xl my-card" elevation="sm"'))
	const [{ base }] = cardsOf(html)
	for (const name of ['rounded-none', 'bg-red-500', 'border-blue-500', 'shadow-xl', 'my-card']) assert.ok(base.includes(name), name)
	for (const name of ['rounded-lg', 'bg-ui-surface', 'border-ui-border', 'shadow-sm']) assert.ok(!base.includes(name), `${name} gives way to the class`)
	assert.ok(base.includes('text-ui-foreground') && base.includes('border-(length:--ui-border-width)'), 'what the class does not set stays')
})

test('ui.defaults.card gives the base values of the look, and the props of the instance win', async (context) => {
	const defaults = { card: { variant: 'soft', color: 'primary', radius: 'xl', elevation: 'sm', class: 'app-card' } }
	const html = await render(context, card() + card(' variant="outline" color="success" radius="sm" elevation="none" class="mine"'), defaults)
	const [fromDefaults, own] = cardsOf(html)
	for (const name of ['bg-tone-3', 'text-tone-11', 'tone-primary', 'rounded-xl', 'shadow-sm', 'app-card']) assert.ok(fromDefaults.base.includes(name), name)
	assert.ok(!fromDefaults.base.includes('bg-ui-surface'))
	for (const name of ['border-tone-7', 'text-tone-11', 'tone-success', 'rounded-sm', 'shadow-none', 'app-card', 'mine']) assert.ok(own.base.includes(name), name)
	for (const name of ['bg-tone-3', 'tone-primary', 'rounded-xl', 'shadow-sm']) assert.ok(!own.base.includes(name), `${name}: the prop wins`)
	assert.ok(own.base.indexOf('app-card') < own.base.indexOf('mine'), 'the class of ui.defaults goes before that of the instance')
})

test('UILinkCard keeps the look of before by default, with the pointer states, and takes variant, color, radius and elevation', async (context) => {
	const html = await render(context, '<UILinkCard href="/a" title="A" description="Da" /><UILinkCard href="/b" title="B" description="Db" variant="soft" color="primary" radius="md" elevation="lg" class="rounded-none mine" />')
	const [plain, tinted] = classesOf(html, 'a')
	assert.deepEqual(plain, linkCardTheme().base().split(' '))
	for (const name of ['border-ui-border', 'bg-ui-surface', 'text-ui-foreground', 'rounded-lg', 'not-disabled:hover:border-ui-border-strong', 'not-disabled:hover:bg-ui-control-hover', 'p-[var(--ui-link-card-padding,var(--ui-space-4))]', 'focus-visible:outline-ui-focus', 'focus-visible:ring-ui-focus/25']) assert.ok(plain.includes(name), name)
	assert.ok(classesOf(html, 'span')[0].includes('text-ui-muted'), 'the description is the muted text')
	for (const name of ['bg-tone-3', 'text-tone-11', 'tone-primary', 'not-disabled:hover:bg-tone-4', 'shadow-lg', 'rounded-none', 'mine']) assert.ok(tinted.includes(name), name)
	assert.ok(!tinted.includes('rounded-md') && !tinted.includes('bg-ui-surface'))
	assert.ok(plain.includes('ui-surface-neutral'), 'a neutral link card is a neutral surface, as a card')
	// A colored link card paints its root and declares the context inside it: its focus ring reads the context of its parent.
	assert.ok(tinted.includes('ui-paint-soft') && !tinted.some((name) => /^ui-(?:surface|context)/.test(name)), 'the root of a colored link card only paints')
	assert.ok(classesOf(html, 'strong')[1].includes('ui-context-soft') && classesOf(html, 'span')[1].includes('ui-context-soft'), 'its title and its description declare the context')
	assert.doesNotMatch(html, /<div class="contents/, 'without content, no box for it')
	const content = await render(context, '<UILinkCard href="/c" title="C" variant="solid" color="auto"><em>Más</em></UILinkCard>')
	assert.match(content, /<div class="[^"]*\bcontents\b[^"]*\bui-context-solid\b[^"]*"[^>]*><em>Más<\/em><\/div>/, 'its free content is in a box without layout that declares the context')
	const [fromDefaults] = classesOf(await render(context, '<UILinkCard href="/a" title="A" />', { linkCard: { variant: 'outline', color: 'danger', radius: 'full' } }), 'a')
	for (const name of ['border-tone-7', 'text-tone-11', 'tone-danger', 'rounded-full', 'not-disabled:hover:bg-tone-2']) assert.ok(fromDefaults.includes(name), name)
})

test('surface paints a card of any color: a solid of the custom tone, whatever the treatment and the color', async (context) => {
	const html = await render(context, card(' surface="#7c3aed" variant="soft" color="primary" style="margin: 0"') + card(' surface="oklch(70% 0.1 200)"') + card(' variant="solid" color="auto"') + card(' variant="surface" color="auto"'))
	const [soft, plain, auto, autoSubtle] = cardsOf(html)
	for (const name of ['tone-custom', '[--ui-tone-source:var(--ui-surface-source)]', 'ui-paint-solid', 'bg-tone-9', 'text-tone-contrast']) assert.ok(soft.base.includes(name), name)
	for (const name of ['tone-primary', 'ui-surface', 'ui-paint-soft', 'bg-tone-3', 'text-tone-11']) assert.ok(!soft.base.includes(name), `${name} gives way to the custom surface`)
	assert.ok(soft.body.includes('ui-context-solid'), 'its content is on a solid')
	assert.ok(plain.base.includes('tone-custom') && plain.base.includes('ui-paint-solid') && !plain.base.includes('ui-surface-neutral') && !plain.base.includes('tone-neutral'))
	const styles = [...html.matchAll(/<section[^>]*?style="([^"]*)"/g)].map(([, value]) => value)
	assert.deepEqual(styles, ['--ui-surface-source: #7c3aed; margin: 0', '--ui-surface-source: oklch(70% 0.1 200)'], 'the source goes before the style of the instance, and only with surface')
	// color="auto" is a tone too: a card of the accent of its parent surface. Its root reads that accent and paints with
	// it, and declares nothing of the context, which its body declares: on one element both would be a cycle.
	assert.ok(auto.base.includes('tone-auto') && auto.base.includes('ui-paint-solid') && !auto.base.some((name) => name.startsWith('ui-surface')))
	assert.ok(auto.body.includes('ui-context-solid') && !auto.body.some((name) => name.startsWith('tone-')))
	assert.ok(autoSubtle.base.includes('ui-paint-subtle') && autoSubtle.body.includes('ui-context-subtle'))
	const link = classesOf(await render(context, '<UILinkCard href="/pro" title="Pro" surface="#7c3aed" variant="outline" color="danger" />'), 'a')[0]
	for (const name of ['tone-custom', 'ui-paint-solid', 'bg-tone-9', 'text-tone-contrast', 'not-disabled:hover:bg-tone-10']) assert.ok(link.includes(name), name)
	assert.ok(!link.includes('tone-danger') && !link.includes('border-tone-7'), 'a link card with surface is a solid of that color')
	assert.match(await render(context, '<UILinkCard href="/pro" title="Pro" surface="#7c3aed" />'), /<a[^>]*style="--ui-tone-source: #7c3aed"/)
})

test('UICard title is an h2, or the heading of headingLevel, and the card stays named by it', async (context) => {
	for (const [props, tag] of [
		['', 'h2'],
		[' bind:headingLevel="3"', 'h3'],
		[' bind:headingLevel="6"', 'h6'],
	]) {
		const html = await render(context, card(props))
		const [, id] = html.match(new RegExp(`<${tag}\\b[^>]*\\sid="([^"]+)"`)) ?? []
		assert.ok(id, `${props || 'default'}: the title is an ${tag}`)
		assert.match(html, new RegExp(`<section[^>]*aria-labelledby="${id}"`))
	}
})
