import test from 'node:test'
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

import { contrast, toOklch } from '../dist/color/index.js'
import { createNativeApp } from './helpers/native-app.mjs'

/*
 * Measurement of the contrast of the color system (it asserts nothing about contrast): the same fixture and the same
 * measures as color-context.e2e.mjs, in Chromium only, in light and dark. It collects every check (text 4.5:1; borders,
 * icons, focus and state 3:1) of the rest state, the hover and the focus, and the explicit colors on every semantic
 * surface, and writes them to $MEASURE_OUT as JSON. It exits 0 whatever the ratios are. Hue loss is informative only.
 * It reads no palette generator and no generated sheet: only the library of color math and the browser.
 */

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
	const series = [3, 5, 4, 8, 7, 9]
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
		<span data-probe="copy"><UICopyButton value="x" size="sm" /></span>
		<span data-probe="copy-icon"><UICopyButton value="x" iconOnly size="sm" /></span>
		<span data-probe="copy-auto"><UICopyButton value="x" color="auto" variant="outline" size="sm" /></span>
		<span data-probe="sparkline"><UISparkline bind:values="series" label="Serie" /></span>
		<span data-probe="sparkline-neutral"><UISparkline bind:values="series" color="neutral" label="Serie" /></span>
		<span data-probe="sparkline-auto"><UISparkline bind:values="series" color="auto" label="Serie" /></span>
		<span data-probe="sparkline-success"><UISparkline bind:values="series" color="success" label="Serie" /></span>
		<span data-probe="sparkline-danger"><UISparkline bind:values="series" color="danger" label="Serie" /></span>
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

/**
 * Explicit colors on every semantic surface: each color with each treatment of a button, the badges and the states with
 * a meaning (the change of a <UIStat>, the error of a <UIField>, an invalid field).
 */
const explicitTreatments = ['solid', 'soft', 'surface', 'outline', 'subtle', 'ghost', 'link']
const explicitProbes = `<script lang="ts">
	import { signal, useId } from '@meekojs/meeko'

	const props = defineProps<{ id: string }>()
	const uid = useId()
	const wrong = signal('correo@')
	const colors = ${JSON.stringify(colors)} as const
	const treatments = ${JSON.stringify(explicitTreatments)} as const
	const series = [3, 5, 4, 8, 7, 9]
</script>

<template>
	<div bind:data-explicit="props.id" style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
		<span each:of="colors" each:as="color" each:key="color" bind:data-color="color" style="display: contents;">
			<span each:of="treatments" each:as="variant" each:key="variant" bind:data-treatment="variant"><UIButton size="sm" bind:color="color" bind:variant="variant">Aa</UIButton></span>
			<span data-badge="soft"><UIBadge bind:color="color" variant="soft">Aa</UIBadge></span>
			<span data-badge="outline"><UIBadge bind:color="color" variant="outline">Aa</UIBadge></span>
			<span data-spark><UISparkline bind:values="series" bind:color="color" label="Serie" /></span>
		</span>
		<span data-meaning="stat-up"><UIStat label="Ventas" value="120" change="12" /></span>
		<span data-meaning="stat-down"><UIStat label="Bajas" value="8" change="-5" /></span>
		<span data-meaning="field"><UIField bind:id="uid + '-mail'" label="Correo" error="Falta el correo" /></span>
		<span data-meaning="invalid"><UIInput invalid model="wrong" bind:aria-label="'Inválido ' + props.id" /></span>
	</div>
</template>
`

/** The page and every family of every color, as a card (the soft neutral one is a fill of its own) and as a bare solid. */
const explicitPage = `<script lang="ts">
	const colors = ${JSON.stringify(colors)} as const
	const families = ['solid', 'soft', 'subtle'] as const
	const cards = families.flatMap((variant) => colors.map((color) => ({ id: variant + '-' + color, variant, color })))
</script>

<template>
	<main style="padding: 16px; display: grid; gap: 12px;">
		<ExplicitProbes id="page" />
		<UICard each:of="cards" each:as="card" each:key="card.id" bind:variant="card.variant" bind:color="card.color" bind:title="card.id"><ExplicitProbes bind:id="card.id" /></UICard>
		<div each:of="colors" each:as="color" each:key="color" bind:class="'tone-' + color + ' ui-surface-solid'" style="padding: 12px;"><ExplicitProbes bind:id="'bare-solid-' + color" /></div>
	</main>
</template>
`

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"
const files = { 'app/components/ColorProbes.meeko': probes, 'app/components/ExplicitProbes.meeko': explicitProbes, 'app/pages/contrast.meeko': page, 'app/pages/contrast.route.ts': route, 'app/pages/auto.meeko': autoPage, 'app/pages/auto.route.ts': route, 'app/pages/explicit.meeko': explicitPage, 'app/pages/explicit.route.ts': route }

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
			const text = resolve(globalThis.getComputedStyle(button).color, backdrop)
			add(`button:${holder.dataset.probe}`, text, backdrop, 4.5)
			if (holder.dataset.probe.startsWith('explicit-') || holder.dataset.probe === 'auto-solid') values[surface][holder.dataset.probe] = backdrop
			if (holder.dataset.probe.startsWith('explicit-')) values[surface][`${holder.dataset.probe}-text`] = text
		}
		// The result of a copy is success or danger as the surface adapts them: text 4.5:1 (the check mark of an icon, 3:1).
		for (const holder of block.querySelectorAll(':scope > [data-probe^="copy"]')) {
			const button = holder.querySelector('button')
			const icon = holder.dataset.probe === 'copy-icon'
			for (const state of ['copied', 'failed']) {
				button.setAttribute('data-copy-state', state)
				const backdrop = background(button)
				add(`copy:${holder.dataset.probe}-${state}`, resolve(globalThis.getComputedStyle(button).color, backdrop), backdrop, icon ? 3 : 4.5)
			}
			button.setAttribute('data-copy-state', 'idle')
		}
		// The line of a sparkline is a graphic: 3:1 on the surface.
		for (const holder of block.querySelectorAll(':scope > [data-probe^="sparkline"]')) {
			const line = holder.querySelector('svg path')
			add(`sparkline:${holder.dataset.probe}`, resolve(globalThis.getComputedStyle(line).stroke, base), base, 3)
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

/** An sRGB color read in the page, as a hex. */
const hex = (rgb) => `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`

const same = (first, second) => hex(first) === hex(second)

/** Whether a color keeps the hue of another one (within 20° of OKLCH), or has too little chroma to tell. */
function sameHue(color, reference) {
	const [a, b] = [toOklch(hex(color)), toOklch(hex(reference))]
	if (b.c < 0.03) return true
	return a.c >= 0.01 && Math.abs(((a.h - b.h + 540) % 360) - 180) < 20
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
/**
 * Focuses the field of every block of probes (`only`: the blocks to visit) and then, with the keyboard, the button after
 * it: the border of the focused field and the line of the focused button against the surface of the block.
 */
async function focusLines(page, only) {
	const fields = page.locator('[data-probe="input"] input')
	const lowFocus = []
	const halos = []
	for (let index = 0; index < (await fields.count()); index++) {
		const field = fields.nth(index)
		if (only && !only.includes(await field.evaluate((element) => element.closest('[data-probes]').dataset.probes))) continue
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
	return { lowFocus, halos }
}

const setTheme = async (page, theme) => {
	await page.evaluate((value) => (globalThis.document.documentElement.dataset.theme = value), theme)
	await settle(page)
}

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
/**
 * Runs in the page: what every `[data-explicit]` block paints, as sRGB channels over its backdrop. For each color, the
 * steps of its tone where its buttons are (`--ui-tone-*`, which the treatments paint with, hover and active included),
 * and for each treatment its text, its own backdrop and its border; the badges; and the states with a meaning.
 */
function explicitMeasure() {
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
	const background = (element) => {
		const chain = []
		for (let node = element; node; node = node.parentElement) chain.unshift(node)
		let backdrop = [255, 255, 255]
		for (const node of chain) backdrop = resolve(globalThis.getComputedStyle(node).backgroundColor, backdrop)
		return backdrop
	}
	const token = (element, name, backdrop) => {
		const probe = globalThis.document.createElement('span')
		probe.style.color = `var(${name})`
		element.append(probe)
		const color = globalThis.getComputedStyle(probe).color
		probe.remove()
		return resolve(color, backdrop)
	}
	const steps = ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'contrast', 'contrast-hover']
	const blocks = {}
	for (const block of globalThis.document.querySelectorAll('[data-explicit]')) {
		const base = background(block)
		const entry = { surface: base, colors: {}, meaning: {} }
		for (const group of block.querySelectorAll(':scope > [data-color]')) {
			const first = group.querySelector('button')
			const color = { tones: Object.fromEntries(steps.map((step) => [step, token(first, `--ui-tone-${step}`, base)])), treatments: {}, badges: {} }
			for (const holder of group.querySelectorAll(':scope > [data-treatment]')) {
				const button = holder.querySelector('button')
				const backdrop = background(button)
				color.treatments[holder.dataset.treatment] = { text: resolve(globalThis.getComputedStyle(button).color, backdrop), backdrop, border: resolve(globalThis.getComputedStyle(button).borderTopColor, base) }
			}
			for (const holder of group.querySelectorAll(':scope > [data-badge]')) {
				const badge = holder.firstElementChild
				const backdrop = background(badge)
				color.badges[holder.dataset.badge] = { text: resolve(globalThis.getComputedStyle(badge).color, backdrop), backdrop }
			}
			color.spark = resolve(globalThis.getComputedStyle(group.querySelector(':scope > [data-spark] svg path')).stroke, base)
			entry.colors[group.dataset.color] = color
		}
		const meaning = (name, selector, property = 'color') => {
			const element = block.querySelector(`:scope > [data-meaning="${name}"] ${selector}`)
			const backdrop = property === 'color' ? background(element) : base
			entry.meaning[name] = { color: resolve(globalThis.getComputedStyle(element)[property], backdrop), backdrop }
		}
		meaning('stat-up', 'dd > span')
		meaning('stat-down', 'dd > span')
		const error = [...block.querySelectorAll(':scope > [data-meaning="field"] *')].find((element) => element.childElementCount === 0 && element.textContent.trim() === 'Falta el correo')
		entry.meaning.field = { color: resolve(globalThis.getComputedStyle(error).color, background(error)), backdrop: background(error) }
		meaning('invalid', 'input', 'borderTopColor')
		blocks[block.dataset.explicit] = entry
	}
	return blocks
}

/** The checks of the explicit colors, in Node: every minimum on every surface. Hue loss is counted apart. */
function explicitChecks(blocks, reference = blocks.page, neutral = ['page', 'subtle-neutral']) {
	const results = []
	const hue = { cases: 0, lost: [] }
	const check = (surface, name, first, second, min) => results.push({ surface, check: `explicit:${name}`, ratio: contrast(hex(first), hex(second)), min })
	const hueCase = (surface, name, color, base) => {
		hue.cases++
		if (!sameHue(color, base)) hue.lost.push(`${surface} ${name}: ${hex(color)} for ${hex(base)}`)
	}
	for (const [surface, block] of Object.entries(blocks)) {
		const base = block.surface
		for (const [color, { tones, treatments, badges, spark }] of Object.entries(block.colors)) {
			check(surface, `${color}-sparkline`, spark, base, 3)
			for (const [treatment, { text, backdrop }] of Object.entries(treatments)) check(surface, `${color}-${treatment}:text`, text, backdrop, 4.5)
			// The page and the neutral surfaces were exempt from the rest in the original test (the palette as it is).
			if (neutral.includes(surface)) continue
			check(surface, `${color}-solid:edge`, treatments.solid.backdrop, base, 3)
			check(surface, `${color}-solid:hover`, tones['contrast-hover'], tones['10'], 4.5)
			check(surface, `${color}-outline:border`, treatments.outline.border, base, 3)
			check(surface, `${color}-outline:hover-border`, tones['8'], base, 3)
			for (const fill of ['2', '3', '4', '5']) check(surface, `${color}-11-on-${fill}`, tones['11'], tones[fill], 4.5)
			check(surface, `${color}-link:hover`, tones['12'], base, 4.5)
			for (const [variant, { text, backdrop }] of Object.entries(badges)) check(surface, `${color}-badge-${variant}`, text, backdrop, 4.5)
		}
		for (const name of ['stat-up', 'stat-down', 'field']) {
			check(surface, `meaning:${name}`, block.meaning[name].color, block.meaning[name].backdrop, 4.5)
			hueCase(surface, name, block.meaning[name].color, reference.meaning[name].color)
		}
		check(surface, 'meaning:invalid', block.meaning.invalid.color, base, 3)
		hueCase(surface, 'invalid', block.meaning.invalid.color, reference.meaning.invalid.color)
	}
	return { results, hue }
}

/** The family of a check: the color of an explicit one is dropped (`explicit:danger-solid:text` -> `explicit:solid:text`). */
const family = (name) => (name.startsWith('explicit:') ? `explicit:${name.slice(9).replace(/^(?:neutral|primary|secondary|success|info|warning|danger)-/, '')}` : name)

function summarize(results, hue) {
	const failures = results.filter((entry) => entry.ratio + 1e-9 < entry.min).map((entry) => ({ surface: entry.surface, check: entry.check, ratio: Number(entry.ratio.toFixed(3)), min: entry.min }))
	const worstByFamily = {}
	for (const entry of results) {
		const key = family(entry.check)
		const current = worstByFamily[key]
		if (!current || entry.ratio < current.ratio) worstByFamily[key] = { ratio: Number(entry.ratio.toFixed(3)), min: entry.min, surface: entry.surface, check: entry.check }
	}
	return { total: results.length, failureCount: failures.length, failures, worstByFamily, hue: { cases: hue.cases, lost: hue.lost.length, lostList: hue.lost } }
}

test('color contrast measurement (chromium, light and dark; never fails on a ratio)', { timeout: 1_400_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await chromium.launch({ executablePath: process.env.MEEKO_CHROME_PATH, headless: true })
	t.after(() => browser.close())
	const report = {}
	for (const theme of ['light', 'dark']) {
		const results = []
		const hue = { cases: 0, lost: [] }

		// At rest: every surface, treatment and control, and every color with every treatment on the page.
		{
			const { page } = await open(browser, origin)
			await setTheme(page, theme)
			results.push(...(await page.evaluate(measure)).results)
			results.push(...(await page.evaluate(stateMatrix)).map((entry) => ({ surface: 'page', check: `matrix:${entry.id}`, ratio: entry.ratio, min: 4.5 })))

			// Hover over every auto button, the focused field and the line of the focused button.
			const buttons = page.locator('[data-probe^="auto-"] > button')
			const count = await buttons.count()
			for (let index = 0; index < count; index++) {
				const button = buttons.nth(index)
				await button.hover()
				const ratio = await button.evaluate(stateRatio)
				const [surface, probe] = await button.evaluate((element) => [element.closest('[data-probes]').dataset.probes, element.parentElement.dataset.probe])
				results.push({ surface, check: `hover:${probe}`, ratio, min: 4.5 })
			}
			const fields = page.locator('[data-probe="input"] input')
			for (let index = 0; index < (await fields.count()); index++) {
				const field = fields.nth(index)
				await field.focus()
				const surface = await field.evaluate((element) => element.closest('[data-probes]').dataset.probes)
				results.push({ surface, check: 'focus:field-border', ratio: await field.evaluate(stateRatio, { property: 'borderTopColor', against: 'surface' }), min: 3 })
				await page.keyboard.press('Tab')
				const focused = await page.evaluateHandle(() => globalThis.document.activeElement)
				const solid = await focused.evaluate((element) => {
					const style = globalThis.getComputedStyle(element)
					return element.tagName === 'BUTTON' && style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2
				})
				results.push({ surface, check: 'focus:button-line', ratio: await focused.evaluate(stateRatio, { property: 'outlineColor', against: 'surface' }), min: 3 })
				if (!solid) results.push({ surface, check: 'focus:button-line-visible', ratio: 0, min: 1 })
			}
			await page.close()
		}

		// Explicit colors on every semantic surface.
		{
			const { page } = await open(browser, origin, {}, '/explicit')
			await setTheme(page, theme)
			const { results: explicit, hue: lost } = explicitChecks(await page.evaluate(explicitMeasure))
			results.push(...explicit)
			hue.cases += lost.cases
			hue.lost.push(...lost.lost)
			await page.close()
		}

		report[theme] = summarize(results, hue)
	}

	const out = process.env.MEASURE_OUT
	if (out) writeFileSync(out, `${JSON.stringify(report, null, '\t')}\n`)
	for (const [theme, data] of Object.entries(report)) {
		console.log(`[measure] ${theme}: ${data.total} checks, ${data.failureCount} failures, hue lost ${data.hue.lost}/${data.hue.cases}`)
		const worst = Object.entries(data.worstByFamily)
			.sort(([, a], [, b]) => a.ratio / a.min - b.ratio / b.min)
			.slice(0, 8)
			.map(([key, entry]) => `${key} ${entry.ratio} (min ${entry.min}, ${entry.surface})`)
		console.log(`[measure] ${theme} worst: ${worst.join('; ')}`)
	}
})
