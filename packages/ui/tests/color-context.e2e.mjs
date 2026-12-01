import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright-core'

import { startDevServer } from '../../../scripts/test-support/dev-server.ts'
import { createNativeApp } from './helpers/native-app.mjs'

/*
 * The contextual color in a real browser: the effective contrast of what every surface paints, measured after the
 * mixes and the transparencies are resolved (a one-pixel canvas turns any computed color into sRGB channels over the
 * backdrop of its ancestors) and checked against WCAG 2: text 4.5:1, icons, borders of controls, focus and the parts
 * of a control that say its state 3:1. Disabled controls are exempt and not measured.
 */

/** Firefox and WebKit run only when their Playwright builds are installed; Chromium always runs. */
const engines = {
	chromium: () => chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true }),
	firefox: () => firefox.launch({ headless: true }),
	webkit: () => webkit.launch({ headless: true }),
}

const colors = ['neutral', 'primary', 'secondary', 'success', 'info', 'warning', 'danger']
const families = ['solid', 'soft', 'subtle', 'surface']
const customs = ['#7c3aed', '#facc15', '#0f172a', '#22c55e', '#e11d48', '#0ea5e9', '#ffffff']
const buttonVariants = ['solid', 'soft', 'surface', 'outline', 'subtle', 'ghost', 'link', 'glass']
const badgeVariants = ['soft', 'solid', 'surface', 'outline']

/** What every surface of the fixture holds: text, every treatment with `color="auto"`, a field, a badge and the choices. */
const probes = `<script lang="ts">
	import { signal, useId } from '@meekojs/meeko'

	const props = defineProps<{ id: string }>()
	const uid = useId()
	const buttons = ${JSON.stringify(buttonVariants)} as const
	const pressed = ['solid', 'soft', 'surface', 'outline'] as const
	const badges = ${JSON.stringify(badgeVariants)} as const
	const text = signal('Texto escrito')
	const empty = signal('')
	const choice = signal('b')
	const on = signal(true)
	const off = signal(false)
	const options = [{ value: 'a', label: 'Uno' }, { value: 'b', label: 'Dos' }, { value: 'c', label: 'Tres' }]
</script>

<template>
	<div class="probes" bind:data-probes="props.id" style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center;">
		<span data-probe="foreground">Texto</span>
		<span class="text-ui-muted" data-probe="muted">Secundario</span>
		<span class="text-ui-subtle" data-probe="subtle">Sutil</span>
		<span each:of="buttons" each:as="variant" each:key="variant" bind:data-probe="'auto-' + variant"><UIButton size="sm" color="auto" bind:variant="variant">{variant}</UIButton></span>
		<span each:of="pressed" each:as="variant" each:key="variant" bind:data-probe="'pressed-' + variant"><UIButton size="sm" color="auto" pressed bind:variant="variant">{variant}</UIButton></span>
		<span data-probe="explicit-solid"><UIButton size="sm" color="danger" variant="solid">danger</UIButton></span>
		<span data-probe="explicit-soft"><UIButton size="sm" color="danger" variant="soft">danger</UIButton></span>
		<span data-probe="input"><UIInput model="text" bind:aria-label="'Campo ' + props.id" /></span>
		<span data-probe="focus"><UIButton size="sm" variant="solid" color="auto">Foco</UIButton></span>
		<span data-probe="placeholder"><UIInput model="empty" placeholder="Buscar" bind:aria-label="'Vacío ' + props.id" /></span>
		<span data-probe="invalid"><UIInput model="text" invalid bind:aria-label="'Inválido ' + props.id" /></span>
		<span data-probe="badge"><UIBadge>Neutro</UIBadge></span>
		<span each:of="badges" each:as="variant" each:key="variant" bind:data-probe="'badge-' + variant"><UIBadge color="auto" bind:variant="variant">{variant}</UIBadge></span>
		<span data-probe="segmented"><UISegmentedControl hideLegend size="sm" model="choice" bind:name="uid + '-segment'" bind:legend="'Vista ' + props.id" bind:options="options" /></span>
		<span data-probe="checkbox"><UICheckbox model="on" label="Activa" /></span>
		<span data-probe="checkbox-off"><UICheckbox model="off" label="Inactiva" /></span>
		<span data-probe="switch"><UISwitch model="on" label="Encendido" /></span>
		<span data-probe="switch-off"><UISwitch model="off" label="Apagado" /></span>
		<span data-probe="stat-up"><UIStat label="Ventas" value="120" change="12" /></span>
		<span data-probe="stat-down"><UIStat label="Bajas" value="8" change="-5" /></span>
	</div>
</template>
`

/** Every surface family × color, the custom ones, the nested chain, two siblings and one that changes. */
const page = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const colors = ${JSON.stringify(colors)} as const
	const families = ${JSON.stringify(families)} as const
	const customs = ${JSON.stringify(customs)} as const
	const buttons = ${JSON.stringify(buttonVariants)} as const
	const cards = families.flatMap((variant) => colors.map((color) => ({ id: variant + '-' + color, variant, color })))
	const dynamicSurface = signal<string | undefined>(undefined)
	const dynamicColor = signal<'primary' | 'danger'>('primary')
	const dynamicVariant = signal<'solid' | 'soft'>('solid')
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 16px;">
		<ColorProbes id="page" />
		<div data-matrix>
			<div each:of="colors" each:as="color" each:key="color" style="display: flex; flex-wrap: wrap; gap: 8px;">
				<span each:of="buttons" each:as="variant" each:key="variant" bind:data-matrix-probe="color + '-' + variant"><UIButton size="sm" bind:color="color" bind:variant="variant">{color} {variant}</UIButton></span>
			</div>
		</div>
		<div class="ui-surface-raised" style="padding: 12px;"><ColorProbes id="raised" /></div>
		<div class="ui-surface-neutral" style="padding: 12px;"><ColorProbes id="neutral-class" /></div>
		<UICard each:of="cards" each:as="card" each:key="card.id" bind:variant="card.variant" bind:color="card.color" bind:title="card.id"><ColorProbes bind:id="card.id" /></UICard>
		<UICard each:of="customs" each:as="source" each:key="source" bind:surface="source" bind:title="source"><ColorProbes bind:id="'custom-' + source" /></UICard>
		<UICard variant="solid" color="primary" title="Primario">
			<ColorProbes id="nest-primary" />
			<UICard variant="outline" color="neutral" title="Contorno"><ColorProbes id="nest-outline" /></UICard>
			<UICard variant="solid" color="warning" title="Aviso">
				<ColorProbes id="nest-warning" />
				<UICard variant="soft" color="warning" title="Aviso suave">
					<ColorProbes id="nest-warning-soft" />
				</UICard>
				<UICard variant="surface" color="neutral" title="Neutra"><ColorProbes id="nest-neutral" /></UICard>
			</UICard>
		</UICard>
		<UICard variant="solid" color="danger" title="Hermana"><ColorProbes id="sibling-solid" /></UICard>
		<UICard variant="surface" color="neutral" title="Vecina"><ColorProbes id="sibling-neutral" /></UICard>
		<div style="display: flex; gap: 8px;">
			<button id="to-danger" type="button" on:click="() => (dynamicColor.value = 'danger')">Peligro</button>
			<button id="to-soft" type="button" on:click="() => (dynamicVariant.value = 'soft')">Suave</button>
			<button id="to-custom" type="button" on:click="() => (dynamicSurface.value = '#0f766e')">Propio</button>
			<button id="to-other" type="button" on:click="() => (dynamicSurface.value = '#fde68a')">Otro</button>
		</div>
		<UICard id="dynamic" title="Dinámica" bind:variant="dynamicVariant.value" bind:color="dynamicColor.value" bind:surface="dynamicSurface.value"><ColorProbes id="dynamic" /></UICard>
	</main>
</template>
`

/**
 * `color="auto"` on the components that are a tone and a surface at once: a card, an alert, a link card and a toast in
 * every family, on the page, inside a solid and a soft surface, three auto cards one inside the other and two auto
 * siblings, beside the explicit cards they must equal. Their root paints with the accent of its parent and their
 * content declares the context (styles/surfaces.css): on one element, both would be a cycle and paint nothing.
 */
const autoFamilies = ['solid', 'soft', 'subtle', 'surface']
const alertFamilies = ['solid', 'soft', 'surface']
const autoSet = (prefix) => `
			<UICard each:of="cardFamilies" each:as="variant" each:key="variant" color="auto" bind:variant="variant" bind:title="'${prefix} ' + variant" bind:data-auto="'${prefix}-card-' + variant"><ColorProbes bind:id="'${prefix}-card-' + variant" /></UICard>
			<UIAlert each:of="alertFamilies" each:as="variant" each:key="variant" color="auto" bind:variant="variant" title="Aviso" bind:data-auto="'${prefix}-alert-' + variant"><ColorProbes bind:id="'${prefix}-alert-' + variant" /></UIAlert>
			<UILinkCard each:of="cardFamilies" each:as="variant" each:key="variant" href="#" color="auto" bind:variant="variant" title="Enlace" description="Descripción" bind:data-auto="'${prefix}-link-' + variant" />
			<div data-auto-toast="${prefix}"><UIToast color="auto" variant="solid" text="Hecho" bind:duration="0" /></div>`
const autoPage = `<script lang="ts">
	const cardFamilies = ${JSON.stringify(autoFamilies)} as const
	const alertFamilies = ${JSON.stringify(alertFamilies)} as const
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 16px;">
		<UICard each:of="cardFamilies" each:as="variant" each:key="variant" color="primary" bind:variant="variant" bind:title="'ref ' + variant"><ColorProbes bind:id="'ref-' + variant" /></UICard>
		<UICard variant="solid" color="danger" title="Peligro"><ColorProbes id="ref-danger" /></UICard>
		<UICard variant="surface" color="neutral" title="Neutra"><ColorProbes id="ref-neutral" /></UICard>
		${autoSet('page')}
		<UICard variant="solid" color="primary" title="Sólida">
			<ColorProbes id="outer-solid" />
			${autoSet('solid')}
		</UICard>
		<UICard variant="soft" color="primary" title="Suave">
			<ColorProbes id="outer-soft" />
			${autoSet('soft')}
		</UICard>
		<UICard color="auto" variant="solid" title="Uno" data-auto="chain-1">
			<ColorProbes id="chain-1" />
			<UICard color="auto" variant="solid" title="Dos" data-auto="chain-2">
				<ColorProbes id="chain-2" />
				<UICard color="auto" variant="solid" title="Tres" data-auto="chain-3"><ColorProbes id="chain-3" /></UICard>
			</UICard>
		</UICard>
		<UICard variant="solid" color="danger" title="Hermanas">
			<UICard color="auto" variant="solid" title="A" data-auto="sibling-a"><ColorProbes id="sibling-a" /></UICard>
			<UICard color="auto" variant="solid" title="B" data-auto="sibling-b"><ColorProbes id="sibling-b" /></UICard>
			<UICard variant="surface" color="neutral" title="Neutra"><ColorProbes id="sibling-neutral" /></UICard>
		</UICard>
	</main>
</template>
`

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"
const files = { 'app/components/ColorProbes.meeko': probes, 'app/pages/contrast.meeko': page, 'app/pages/contrast.route.ts': route, 'app/pages/auto.meeko': autoPage, 'app/pages/auto.route.ts': route }

/**
 * Runs in the page: the effective contrast of every check of every `[data-probes]` block (or of `only`). Each check is
 * `{ surface, check, ratio, min }`; `values` keeps the resolved colors that the comparisons between surfaces read.
 */
function measure(only) {
	const canvas = globalThis.document.createElement('canvas')
	canvas.width = 1
	canvas.height = 1
	const context = canvas.getContext('2d', { willReadFrequently: true })
	/** A CSS color painted over an opaque backdrop, read back in sRGB. */
	const resolve = (color, backdrop) => {
		context.globalCompositeOperation = 'source-over'
		context.fillStyle = `rgb(${backdrop.join(' ')})`
		context.fillRect(0, 0, 1, 1)
		context.fillStyle = color
		context.fillRect(0, 0, 1, 1)
		const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
		return [red, green, blue]
	}
	const luminance = (rgb) => {
		const [r, g, b] = rgb.map((channel) => {
			const value = channel / 255
			return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
		})
		return 0.2126 * r + 0.7152 * g + 0.0722 * b
	}
	const ratio = (first, second) => {
		const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a)
		return (lighter + 0.05) / (darker + 0.05)
	}
	/** The backgrounds of the element and of its ancestors, mixed from the outside in. */
	const background = (element) => {
		const chain = []
		for (let node = element; node; node = node.parentElement) chain.unshift(node)
		let backdrop = [255, 255, 255]
		for (const node of chain) backdrop = resolve(globalThis.getComputedStyle(node).backgroundColor, backdrop)
		return backdrop
	}
	/** A custom property of the context, as a color, where the element is. */
	const token = (element, name, backdrop) => {
		const probe = globalThis.document.createElement('span')
		probe.style.color = `var(${name})`
		element.append(probe)
		const color = globalThis.getComputedStyle(probe).color
		probe.remove()
		return resolve(color, backdrop)
	}
	const results = []
	const values = {}
	for (const block of globalThis.document.querySelectorAll('[data-probes]')) {
		const surface = block.dataset.probes
		if (only && !only.includes(surface)) continue
		const add = (check, foreground, backdrop, min) => results.push({ surface, check, ratio: ratio(foreground, backdrop), min })
		const find = (probe, selector = ':scope > *') => block.querySelector(`:scope > [data-probe="${probe}"]`)?.querySelector(selector)
		const own = (probe) => block.querySelector(`:scope > [data-probe="${probe}"]`)
		const base = background(block)
		values[surface] = { surface: base }
		for (const [probe, min] of [
			['foreground', 4.5],
			['muted', 4.5],
			['subtle', 3],
		]) {
			const element = own(probe)
			const color = resolve(globalThis.getComputedStyle(element).color, base)
			values[surface][probe] = color
			add(probe, color, base, min)
		}
		values[surface].text = token(block, '--ui-foreground', base)
		add('token:focus', token(block, '--ui-focus', base), base, 3)
		add('token:border-strong', token(block, '--ui-border-strong', base), base, 3)
		for (const holder of block.querySelectorAll(':scope > [data-probe^="auto-"], :scope > [data-probe^="pressed-"], :scope > [data-probe^="explicit-"], :scope > [data-probe="focus"]')) {
			const button = holder.querySelector('button')
			const backdrop = background(button)
			add(`button:${holder.dataset.probe}`, resolve(globalThis.getComputedStyle(button).color, backdrop), backdrop, 4.5)
			if (holder.dataset.probe.startsWith('explicit-') || holder.dataset.probe === 'auto-solid') values[surface][holder.dataset.probe] = backdrop
		}
		const field = find('input', 'input')
		const fieldBackdrop = background(field)
		add('input:text', resolve(globalThis.getComputedStyle(field).color, fieldBackdrop), fieldBackdrop, 4.5)
		add('input:border', resolve(globalThis.getComputedStyle(field).borderTopColor, base), base, 3)
		// An invalid field keeps a border of 3:1 on every surface: danger, or the text on a solid one.
		add('input:invalid-border', resolve(globalThis.getComputedStyle(find('invalid', 'input')).borderTopColor, base), base, 3)
		const empty = find('placeholder', 'input')
		const emptyBackdrop = background(empty)
		let placeholder = globalThis.getComputedStyle(empty, '::placeholder').color
		if (!placeholder || placeholder === globalThis.getComputedStyle(empty).color) placeholder = globalThis.getComputedStyle(empty).getPropertyValue('--ui-placeholder')
		add('input:placeholder', resolve(placeholder, emptyBackdrop), emptyBackdrop, 4.5)
		for (const holder of block.querySelectorAll(':scope > [data-probe^="badge"]')) {
			const badge = holder.firstElementChild
			const backdrop = background(badge)
			add(`badge:${holder.dataset.probe}`, resolve(globalThis.getComputedStyle(badge).color, backdrop), backdrop, 4.5)
		}
		const track = find('segmented', '[role="radiogroup"], fieldset > div')
		const trackBackdrop = background(track)
		for (const label of track.querySelectorAll('label')) {
			const backdrop = background(label)
			const checked = label.querySelector('input').checked
			add(`segment:${checked ? 'checked' : 'unchecked'}-text`, resolve(globalThis.getComputedStyle(label).color, backdrop), backdrop, 4.5)
			if (checked) {
				// The checked segment is told apart from the others by its fill and by its frame (when there is one).
				const frames = globalThis.getComputedStyle(label).boxShadow.match(/(?:rgba?|oklab|oklch|color|lab|lch)\([^)]*\)/g) ?? []
				const fill = ratio(backdrop, trackBackdrop)
				const edge = Math.max(0, ...frames.map((color) => ratio(resolve(color, trackBackdrop), trackBackdrop)))
				results.push({ surface, check: 'segment:indicator', ratio: Math.max(fill, edge), min: 3 })
			}
		}
		for (const probe of ['checkbox', 'switch']) {
			const input = find(probe, 'input')
			const fill = background(input)
			add(`${probe}:fill`, fill, base, 3)
			add(`${probe}:mark`, resolve(globalThis.getComputedStyle(input, '::before').backgroundColor, fill), fill, 3)
			const off = find(`${probe}-off`, 'input')
			add(`${probe}:border`, resolve(globalThis.getComputedStyle(off).borderTopColor, base), base, 3)
		}
		for (const probe of ['stat-up', 'stat-down']) {
			const delta = find(probe, 'dd > span')
			const backdrop = background(delta)
			const color = resolve(globalThis.getComputedStyle(delta).color, backdrop)
			values[surface][probe] = color
			values[surface][`${probe}-own`] = token(delta, '--ui-tone-11', backdrop)
			add(`stat:${probe}`, color, backdrop, 4.5)
			const label = find(probe, 'dt')
			add('stat:label', resolve(globalThis.getComputedStyle(label).color, backdrop), backdrop, 4.5)
		}
	}
	return { results, values }
}

/** Every check below its minimum, as lines a failure prints; the worst ratio of each check goes to the diagnostics. */
function failures(results) {
	return results.filter((entry) => entry.ratio + 1e-9 < entry.min).map((entry) => `${entry.surface} ${entry.check}: ${entry.ratio.toFixed(2)} < ${entry.min}`)
}

function worst(results) {
	const by = {}
	for (const entry of results) if (!by[entry.check] || entry.ratio < by[entry.check].ratio) by[entry.check] = entry
	return Object.values(by)
		.sort((a, b) => a.ratio - b.ratio)
		.map((entry) => `${entry.check} ${entry.ratio.toFixed(2)} (${entry.surface})`)
		.join('; ')
}

/** The contrast of the text of an element under the pointer or the focus, over its effective backdrop. */
function stateRatio(element, { property = 'color', against = 'self' } = {}) {
	const canvas = globalThis.document.createElement('canvas')
	canvas.width = 1
	canvas.height = 1
	const context = canvas.getContext('2d', { willReadFrequently: true })
	const resolve = (color, backdrop) => {
		context.fillStyle = `rgb(${backdrop.join(' ')})`
		context.fillRect(0, 0, 1, 1)
		context.fillStyle = color
		context.fillRect(0, 0, 1, 1)
		const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
		return [red, green, blue]
	}
	const luminance = (rgb) => {
		const [r, g, b] = rgb.map((channel) => {
			const value = channel / 255
			return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
		})
		return 0.2126 * r + 0.7152 * g + 0.0722 * b
	}
	const background = (node) => {
		const chain = []
		for (let current = node; current; current = current.parentElement) chain.unshift(current)
		let backdrop = [255, 255, 255]
		for (const current of chain) backdrop = resolve(globalThis.getComputedStyle(current).backgroundColor, backdrop)
		return backdrop
	}
	const backdrop = background(against === 'self' ? element : element.closest('[data-probes]'))
	const [a, b] = [luminance(resolve(globalThis.getComputedStyle(element)[property], backdrop)), luminance(backdrop)].sort((x, y) => y - x)
	return (a + 0.05) / (b + 0.05)
}

const settle = (page) => page.evaluate(() => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))))

/** Transitions off: a color is read once it is final. */
const still = '*, *::before, *::after { transition: none !important; animation: none !important; }'

async function open(browser, origin, options = {}, path = '/contrast') {
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, ...options })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await page.goto(`${origin}${path}`, { waitUntil: 'networkidle' })
	if (options.javaScriptEnabled !== false) await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
	await page.addStyleTag({ content: still })
	return { page, errors }
}

const setTheme = async (page, theme) => {
	await page.evaluate((value) => (globalThis.document.documentElement.dataset.theme = value), theme)
	await settle(page)
}

/** The classes of every element under <main>, in document order: what the server wrote and what hydration keeps. */
const classMap = (page, selector = 'main *') => page.evaluate((query) => [...globalThis.document.querySelectorAll(query)].map((element) => `${element.tagName}.${element.getAttribute('class') ?? ''}`), selector)

test('contextual color: contrast, nesting, states, fallbacks and hydration in every engine', { timeout: 900_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)

	for (const [engine, launch] of Object.entries(engines)) {
		await t.test(engine, async (t) => {
			let browser
			try {
				browser = await launch()
			} catch (error) {
				if (engine === 'chromium') throw error
				t.diagnostic(`${engine} is not installed: ${error.message.split('\n')[0]}`)
				return
			}
			t.after(() => browser.close())

			await t.test('the server markup is the hydrated one', async () => {
				const server = await browser.newPage({ javaScriptEnabled: false })
				await server.goto(`${origin}/contrast`)
				const before = await classMap(server)
				await server.close()
				const { page, errors } = await open(browser, origin)
				assert.deepEqual(await classMap(page), before)
				assert.deepEqual(errors, [])
				await page.close()
			})

			for (const theme of ['light', 'dark']) {
				await t.test(`${theme}: every surface, every treatment and every control reach their contrast at rest`, async () => {
					const { page, errors } = await open(browser, origin)
					await setTheme(page, theme)
					const { results, values } = await page.evaluate(measure)
					t.diagnostic(`${engine} ${theme} worst: ${worst(results)}`)
					assert.deepEqual(failures(results), [])
					// Every semantic color with every treatment on the page.
					const matrix = await page.evaluate(stateMatrix)
					assert.deepEqual(
						matrix.filter((entry) => entry.ratio < 4.5).map((entry) => `${entry.id}: ${entry.ratio.toFixed(2)}`),
						[],
					)
					// An explicit color wins over the context: the same solid and soft danger on every surface.
					for (const [surface, value] of Object.entries(values)) {
						assert.deepEqual(value['explicit-solid'], values.page['explicit-solid'], `${surface}: an explicit solid is its own`)
						assert.deepEqual(value['explicit-soft'], values.page['explicit-soft'], `${surface}: an explicit soft is its own`)
					}
					// The neutral ones read the page; a neutral card inside two solids and one beside a solid read it too.
					for (const surface of ['nest-neutral', 'sibling-neutral']) {
						assert.deepEqual(values[surface], { ...values['surface-neutral'], 'explicit-solid': values[surface]['explicit-solid'], 'explicit-soft': values[surface]['explicit-soft'] }, `${surface} is a neutral card`)
					}
					// A change keeps the tone of its meaning (step 11 of success or danger) on the page and the neutral surfaces,
					// and takes the text of a colored one.
					for (const surface of ['page', 'raised', 'neutral-class', 'surface-neutral']) {
						for (const probe of ['stat-up', 'stat-down']) assert.deepEqual(values[surface][probe], values[surface][`${probe}-own`], `${surface} ${probe}`)
					}
					for (const surface of ['solid-success', 'soft-danger', 'subtle-success', 'custom-#7c3aed', 'soft-neutral']) {
						for (const probe of ['stat-up', 'stat-down']) assert.deepEqual(values[surface][probe], values[surface].text, `${surface} ${probe}`)
					}
					// A transparent card consumes the context of the solid it is on.
					assert.deepEqual(values['nest-outline'].foreground, values['nest-primary'].foreground)
					assert.notDeepEqual(values['nest-warning'].surface, values['nest-primary'].surface)
					assert.deepEqual(errors, [])
					await page.close()
				})

				await t.test(`${theme}: hover, pressed and focus keep the contrast of the context`, async () => {
					const { page, errors } = await open(browser, origin)
					await setTheme(page, theme)
					const buttons = page.locator('[data-probe^="auto-"] > button')
					const count = await buttons.count()
					const low = []
					let lowest = Infinity
					for (let index = 0; index < count; index++) {
						const button = buttons.nth(index)
						await button.hover()
						const ratio = await button.evaluate(stateRatio)
						lowest = Math.min(lowest, ratio)
						if (ratio < 4.5) low.push(`${await button.evaluate((element) => `${element.closest('[data-probes]').dataset.probes} ${element.parentElement.dataset.probe}`)}: ${ratio.toFixed(2)}`)
					}
					t.diagnostic(`${engine} ${theme} hovered auto buttons: min ${lowest.toFixed(2)}`)
					assert.deepEqual(low, [], 'hover')
					// The focus of a field turns its border into the focus color, 3:1 on the surface.
					const fields = page.locator('[data-probe="input"] input')
					const lowFocus = []
					const halos = []
					for (let index = 0; index < (await fields.count()); index++) {
						const field = fields.nth(index)
						await field.focus()
						const ratio = await field.evaluate(stateRatio, { property: 'borderTopColor', against: 'surface' })
						if (ratio < 3) lowFocus.push(`${await field.evaluate((element) => element.closest('[data-probes]').dataset.probes)}: ${ratio.toFixed(2)}`)
						// The next stop is a button: the keyboard gives it the visible focus, a line of the focus color and its halo.
						await page.keyboard.press('Tab')
						const focused = await page.evaluateHandle(() => globalThis.document.activeElement)
						const halo = await focused.evaluate((element) => {
							const style = globalThis.getComputedStyle(element)
							return { tag: element.tagName, style: style.outlineStyle, width: parseFloat(style.outlineWidth), shadow: style.boxShadow }
						})
						halo.ratio = await focused.evaluate(stateRatio, { property: 'outlineColor', against: 'surface' })
						halo.surface = await focused.evaluate((element) => element.closest('[data-probes]').dataset.probes)
						halos.push(halo)
					}
					assert.deepEqual(lowFocus, [], 'focused field')
					for (const halo of halos) {
						assert.equal(halo.tag, 'BUTTON')
						assert.equal(halo.style, 'solid')
						assert.ok(halo.width >= 2, 'a visible line')
						assert.match(halo.shadow, /(?:rgb|oklab|color)\(/, 'and its halo')
					}
					// The indicator is a solid line of the focus color: 3:1 on the surface around it, in every context.
					t.diagnostic(`${engine} ${theme} line of a focused button: min ${Math.min(...halos.map((halo) => halo.ratio)).toFixed(2)}`)
					assert.deepEqual(
						halos.filter((halo) => halo.ratio < 3).map((halo) => `${halo.surface}: ${halo.ratio.toFixed(2)}`),
						[],
						'the focus indicator',
					)
					assert.deepEqual(errors, [])
					await page.close()
				})
			}

			await t.test('a change of theme, color, variant or surface repaints the same nodes', async () => {
				const { page, errors } = await open(browser, origin)
				await page.evaluate(() => {
					globalThis.marked = [...globalThis.document.querySelectorAll('#dynamic, [data-probes="dynamic"] *')]
				})
				const snapshot = () => page.evaluate(measure, ['dynamic'])
				const seen = []
				for (const step of [null, '#to-danger', '#to-soft', 'dark', '#to-custom', '#to-other']) {
					if (step === 'dark') await setTheme(page, 'dark')
					else if (step) await page.locator(step).click()
					await settle(page)
					const { results, values } = await snapshot()
					assert.deepEqual(failures(results), [], `after ${step}`)
					seen.push(JSON.stringify(values.dynamic.surface))
				}
				assert.equal(new Set(seen).size, seen.length, `every step repaints: ${seen.join(' ')}`)
				assert.equal(await page.evaluate(() => globalThis.marked.every((node) => node.isConnected)), true, 'no node was replaced')
				assert.deepEqual(errors, [])
				await page.close()
			})

			await t.test('without contrast-color(), the fallback by luminance keeps white or black text on a custom surface', async () => {
				const { page } = await open(browser, origin)
				const supports = await page.evaluate(() => ({ contrast: globalThis.CSS.supports('color', 'contrast-color(red)'), relative: globalThis.CSS.supports('color', 'oklch(from red l c h)') }))
				t.diagnostic(`${engine}: contrast-color() ${supports.contrast}, relative color ${supports.relative}`)
				const customIds = customs.map((source) => `custom-${source}`)
				for (const theme of ['light', 'dark']) {
					await setTheme(page, theme)
					// The rule of the browsers without contrast-color(), copied from the sheet itself after the one it replaces.
					const injected = await page.evaluate(() => {
						const rules = []
						const walk = (list) => {
							for (const rule of list) {
								if (rule.conditionText?.includes('pow(')) rules.push(...[...rule.cssRules].map((inner) => inner.cssText))
								else if (rule.cssRules) walk(rule.cssRules)
							}
						}
						for (const sheet of globalThis.document.styleSheets) {
							try {
								walk(sheet.cssRules)
							} catch {
								// A sheet of another origin cannot be read.
							}
						}
						const style = globalThis.document.createElement('style')
						style.id = 'fallback'
						style.textContent = `@layer components { ${rules.join('\n')} }`
						globalThis.document.head.append(style)
						return rules
					})
					assert.ok(
						injected.some((rule) => rule.includes('--ui-tone-contrast')),
						'the fallback rule exists in the sheet',
					)
					await settle(page)
					const { results } = await page.evaluate(measure, customIds)
					t.diagnostic(`${engine} ${theme} fallback worst: ${worst(results)}`)
					assert.deepEqual(failures(results), [], `${theme}: fallback`)
					await page.evaluate(() => globalThis.document.querySelector('#fallback').remove())
				}
				await page.close()
			})

			if (engine === 'chromium') {
				await t.test('forced colors keep the borders of the controls and the outline of the focus', async () => {
					const { page } = await open(browser, origin)
					await page.emulateMedia({ forcedColors: 'active' })
					await settle(page)
					const borders = await page.evaluate(() =>
						[...globalThis.document.querySelectorAll('[data-probe="input"] input, [data-probe="auto-outline"] button, [data-probe="checkbox-off"] input')].map((element) => {
							const style = globalThis.getComputedStyle(element)
							return `${element.parentElement.dataset.probe ?? element.closest('[data-probe]').dataset.probe} ${style.borderTopStyle} ${parseFloat(style.borderTopWidth) > 0} ${style.appearance}`
						}),
					)
					assert.ok(borders.length > 0)
					// A field and an outline button keep their border; a checkbox goes back to the native one the system draws.
					assert.deepEqual(
						borders.filter((entry) => !/^(input|auto-outline) solid true|^checkbox-off .* auto$/.test(entry)),
						[],
					)
					// The checked segment, whose frame is a shadow that forced colors drop, keeps an outline.
					const segment = await page.evaluate(() => {
						const style = globalThis.getComputedStyle(globalThis.document.querySelector('[data-probe="segmented"] label:has(input:checked)'))
						return `${style.outlineStyle} ${parseFloat(style.outlineWidth) > 0}`
					})
					assert.equal(segment, 'solid true')
					await page.locator('[data-probes="solid-primary"] [data-probe="input"] input').focus()
					await page.keyboard.press('Tab')
					const ring = await page.evaluate(() => {
						const style = globalThis.getComputedStyle(globalThis.document.activeElement)
						return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) }
					})
					assert.equal(ring.style, 'solid')
					assert.ok(ring.width >= 2, 'the focus outline survives forced colors')
					await page.close()
				})
			}
		})
	}
})

/**
 * Runs in the page: every root marked `data-auto` (a card, an alert, a link card) and every toast, with its own
 * background, the contrast of its text on it, and the contrast of its own focus color (it declares no context, so it is
 * the one of the surface around it) on the backdrop of its parent.
 */
function autoRoots() {
	const canvas = globalThis.document.createElement('canvas')
	canvas.width = 1
	canvas.height = 1
	const context = canvas.getContext('2d', { willReadFrequently: true })
	const resolve = (color, backdrop) => {
		context.fillStyle = `rgb(${backdrop.join(' ')})`
		context.fillRect(0, 0, 1, 1)
		context.fillStyle = color
		context.fillRect(0, 0, 1, 1)
		const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
		return [red, green, blue]
	}
	const luminance = (rgb) => {
		const [r, g, b] = rgb.map((channel) => {
			const value = channel / 255
			return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
		})
		return 0.2126 * r + 0.7152 * g + 0.0722 * b
	}
	const ratio = (first, second) => {
		const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a)
		return (lighter + 0.05) / (darker + 0.05)
	}
	const background = (element) => {
		const chain = []
		for (let node = element; node; node = node.parentElement) chain.unshift(node)
		let backdrop = [255, 255, 255]
		for (const node of chain) backdrop = resolve(globalThis.getComputedStyle(node).backgroundColor, backdrop)
		return backdrop
	}
	const roots = [...globalThis.document.querySelectorAll('[data-auto]'), ...[...globalThis.document.querySelectorAll('[data-auto-toast]')].map((holder) => holder.firstElementChild)]
	return roots.map((root) => {
		const id = root.dataset.auto ?? `${root.parentElement.dataset.autoToast}-toast`
		const own = background(root)
		const text = root.matches('a') ? root.querySelector('strong') : root.matches('section') ? root : root.querySelector('p')
		const probe = globalThis.document.createElement('span')
		probe.style.color = 'var(--ui-focus)'
		root.append(probe)
		const focus = globalThis.getComputedStyle(probe).color
		probe.remove()
		const outside = background(root.parentElement)
		return {
			id,
			painted: globalThis.getComputedStyle(root).backgroundColor,
			text: ratio(resolve(globalThis.getComputedStyle(text).color, own), own),
			focus: ratio(resolve(focus, outside), outside),
		}
	})
}

test('color="auto" on a card, an alert, a link card and a toast paints the accent of its parent as a surface, in every engine', { timeout: 600_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	for (const [engine, launch] of Object.entries(engines)) {
		await t.test(engine, async (t) => {
			let browser
			try {
				browser = await launch()
			} catch (error) {
				if (engine === 'chromium') throw error
				t.diagnostic(`${engine} is not installed: ${error.message.split('\n')[0]}`)
				return
			}
			t.after(() => browser.close())
			for (const theme of ['light', 'dark']) {
				await t.test(theme, async () => {
					const { page, errors } = await open(browser, origin, {}, '/auto')
					await setTheme(page, theme)
					const { results, values } = await page.evaluate(measure)
					t.diagnostic(`${engine} ${theme} auto worst: ${worst(results)}`)
					assert.deepEqual(failures(results), [])
					const roots = await page.evaluate(autoRoots)
					assert.equal(roots.length, 3 * (autoFamilies.length * 2 + alertFamilies.length + 1) + 5)
					// Every root paints (the cycle left them transparent), with its text at 4.5:1 and its focus at 3:1 outside it.
					assert.deepEqual(
						roots.filter((root) => root.painted === 'rgba(0, 0, 0, 0)' || root.painted === 'transparent').map((root) => root.id),
						[],
						'every auto surface paints its background',
					)
					assert.deepEqual(
						roots.filter((root) => root.text < 4.5 || root.focus < 3).map((root) => `${root.id}: text ${root.text.toFixed(2)}, focus ${root.focus.toFixed(2)}`),
						[],
					)
					const same = (surface, other, message) => assert.deepEqual(values[surface].surface, values[other].surface, message)
					// On the page, auto is primary: the same surface and the same content as the primary card of each family.
					for (const variant of autoFamilies) {
						same(`page-card-${variant}`, `ref-${variant}`, `${variant}: an auto card on the page is a primary one`)
						assert.deepEqual(values[`page-card-${variant}`].text, values[`ref-${variant}`].text, `${variant}: with its text`)
					}
					// Inside a primary solid, the accent is inverted: an auto solid is the text of that card, and its content reads.
					assert.deepEqual(values['solid-card-solid'].surface, values['outer-solid'].text, 'an auto solid inside a solid is its contrast color')
					assert.notDeepEqual(values['solid-card-solid'].surface, values['outer-solid'].surface)
					// Inside a soft one, it is the scale of that surface: an auto solid card is an auto solid button there.
					for (const outer of ['solid', 'soft']) assert.deepEqual(values[`${outer}-card-solid`].surface, values[`outer-${outer}`]['auto-solid'], `${outer}: an auto solid card is the auto solid button of its parent`)
					// Auto in auto in auto: primary, its contrast, and a solid of the text of that one, which writes with its surface.
					same('chain-1', 'ref-solid', 'the first auto solid is primary')
					assert.deepEqual(values['chain-2'].surface, values['chain-1'].text, 'the second one is the contrast color of the first')
					assert.deepEqual(values['chain-3'].surface, values['chain-2'].text, 'the third one is the text of the second')
					assert.deepEqual(values['chain-3'].text, values['chain-2'].surface, 'and writes with its surface')
					// Two auto siblings inside a danger solid are the same, and neither changes its neutral sibling.
					assert.deepEqual(values['sibling-a'], values['sibling-b'], 'siblings are isolated')
					assert.deepEqual(values['sibling-a'].surface, values['ref-danger'].text, 'each one is the contrast color of the danger solid')
					assert.deepEqual(values['sibling-neutral'], values['ref-neutral'], 'a neutral sibling reads the page')
					assert.deepEqual(errors, [])
					await page.close()
				})
			}
		})
	}
})

/** Runs in the page: the text of every semantic color with every treatment on the page, over its own backdrop. */
function stateMatrix() {
	const canvas = globalThis.document.createElement('canvas')
	canvas.width = 1
	canvas.height = 1
	const context = canvas.getContext('2d', { willReadFrequently: true })
	const resolve = (color, backdrop) => {
		context.fillStyle = `rgb(${backdrop.join(' ')})`
		context.fillRect(0, 0, 1, 1)
		context.fillStyle = color
		context.fillRect(0, 0, 1, 1)
		const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
		return [red, green, blue]
	}
	const luminance = (rgb) => {
		const [r, g, b] = rgb.map((channel) => {
			const value = channel / 255
			return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
		})
		return 0.2126 * r + 0.7152 * g + 0.0722 * b
	}
	return [...globalThis.document.querySelectorAll('[data-matrix-probe] > button')].map((button) => {
		const chain = []
		for (let node = button; node; node = node.parentElement) chain.unshift(node)
		let backdrop = [255, 255, 255]
		for (const node of chain) backdrop = resolve(globalThis.getComputedStyle(node).backgroundColor, backdrop)
		const [a, b] = [luminance(resolve(globalThis.getComputedStyle(button).color, backdrop)), luminance(backdrop)].sort((x, y) => y - x)
		return { id: button.parentElement.dataset.matrixProbe, ratio: (a + 0.05) / (b + 0.05) }
	})
}

test('the /colors guide renders the same classes on the server and after hydrating, and its samples reach their contrast', { timeout: 240_000 }, async (t) => {
	const demo = fileURLToPath(new URL('../../../apps/ui/', import.meta.url))
	const cli = fileURLToPath(new URL('../../meeko/dist/cli.js', import.meta.url))
	const { origin, stop } = await startDevServer({ root: demo, cli, path: '/colors', startupTimeout: 120_000 })
	t.after(stop)
	const browser = await engines.chromium()
	t.after(() => browser.close())
	const server = await browser.newPage({ javaScriptEnabled: false })
	await server.goto(`${origin}/colors`)
	// The surfaces and the samples: the rest of the guide enhances itself after hydrating (the ratios, measured in the
	// browser, and the copy buttons of the code are hidden without JavaScript).
	const samples = 'section[class~="group/card"], .colors-island, [data-contrast]'
	const before = await classMap(server, samples)
	await server.close()
	for (const theme of ['light', 'dark']) {
		const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: theme })
		const errors = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
		})
		await page.goto(`${origin}/colors`, { waitUntil: 'networkidle' })
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		if (theme === 'light') assert.deepEqual(await classMap(page, samples), before, 'no mismatch after hydrating')
		await page.addStyleTag({ content: still })
		await page.evaluate((value) => (globalThis.document.documentElement.dataset.theme = value), theme)
		await settle(page)
		const ratios = await page.evaluate(() =>
			[...globalThis.document.querySelectorAll('[data-contrast]')].map((element) => {
				const canvas = globalThis.document.createElement('canvas')
				canvas.width = 1
				canvas.height = 1
				const context = canvas.getContext('2d', { willReadFrequently: true })
				const resolve = (color, backdrop) => {
					context.fillStyle = `rgb(${backdrop.join(' ')})`
					context.fillRect(0, 0, 1, 1)
					context.fillStyle = color
					context.fillRect(0, 0, 1, 1)
					const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
					return [red, green, blue]
				}
				const luminance = (rgb) => {
					const [r, g, b] = rgb.map((channel) => {
						const value = channel / 255
						return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
					})
					return 0.2126 * r + 0.7152 * g + 0.0722 * b
				}
				const chain = []
				for (let node = element; node; node = node.parentElement) chain.unshift(node)
				let backdrop = [255, 255, 255]
				for (const node of chain) backdrop = resolve(globalThis.getComputedStyle(node).backgroundColor, backdrop)
				const [a, b] = [luminance(resolve(globalThis.getComputedStyle(element).color, backdrop)), luminance(backdrop)].sort((x, y) => y - x)
				return { id: element.dataset.contrast, disabled: element.matches(':disabled'), ratio: (a + 0.05) / (b + 0.05) }
			}),
		)
		assert.ok(ratios.length > 100, 'the guide measures its samples')
		if (theme === 'light') assert.equal(before.length, ratios.length + (await page.locator('section[class~="group/card"], .colors-island').count()))
		const min = (id) => (id.endsWith('-subtle') ? 3 : 4.5)
		// The row with an explicit color is the counterexample of the guide: a primary outline on a primary solid does not
		// read, and that is what `auto` is for. The text, `auto` and the states are measured.
		const explicit = /-(neutral|primary|secondary|success|info|warning|danger)-(solid|soft|surface|outline|subtle|ghost|link)$/
		assert.deepEqual(
			ratios.filter((entry) => !entry.disabled && !explicit.test(entry.id) && entry.ratio < min(entry.id)).map((entry) => `${entry.id}: ${entry.ratio.toFixed(2)}`),
			[],
			theme,
		)
		assert.deepEqual(errors, [])
		await page.close()
	}
})
