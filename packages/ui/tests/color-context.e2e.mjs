import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright-core'

import { startDevServer } from '../../../scripts/test-support/dev-server.ts'
import { contrast, toOklch } from '../dist/color/index.js'
import { defaultPalette } from '../dist/color/palette.js'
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
 * a meaning (the change of a <UIStat>, the error of a <UIField>, an invalid field). styles/adapted.css adapts the steps
 * that do not reach their minimum on the surface and leaves the others untouched.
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

/** A surface whose colors only the browser knows: a custom one and the dynamic one. */
const runtimeSurface = (surface) => surface.startsWith('custom-') || surface === 'dynamic'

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
				// A copy button waits hidden (`invisible`) until it mounts in a browser that can copy: its one expected difference.
				const mounted = (map) => map.map((entry) => entry.replace(' invisible', ''))
				const before = mounted(await classMap(server))
				await server.close()
				const { page, errors } = await open(browser, origin)
				assert.deepEqual(mounted(await classMap(page)), before)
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
					// An explicit color is its own where it already reaches its minimum on the surface, and adapted where it does
					// not (styles/adapted.css): the solid danger at 3:1 on the surface, the soft one keeps its fill unless its
					// text had to move. The surfaces only known in the browser (custom, dynamic) mix it towards their text.
					for (const [surface, value] of Object.entries(values)) {
						if (runtimeSurface(surface)) continue
						const passes = contrast(hex(values.page['explicit-solid']), hex(value.surface)) >= 3
						assert.equal(same(value['explicit-solid'], values.page['explicit-solid']), passes, `${surface}: an explicit solid is its own only where it reaches 3:1`)
						const reads = contrast(hex(values.page['explicit-soft-text']), hex(value.surface)) >= 4.5
						if (reads) assert.deepEqual(value['explicit-soft'], values.page['explicit-soft'], `${surface}: an explicit soft that reads is its own`)
					}
					// The neutral ones read the page; a neutral card inside two solids and one beside a solid read it too.
					for (const surface of ['nest-neutral', 'sibling-neutral']) assert.deepEqual(values[surface], values['surface-neutral'], `${surface} is a neutral card`)
					// A change keeps the tone of its meaning (step 11 of success or danger) on the page and the neutral surfaces,
					// and on a colored one it is that tone adapted: the same where it reads, and the same hue where it moves.
					for (const surface of ['page', 'raised', 'neutral-class', 'surface-neutral', 'nest-neutral']) {
						for (const probe of ['stat-up', 'stat-down']) assert.deepEqual(values[surface][probe], values.page[probe], `${surface} ${probe}`)
					}
					for (const [surface, value] of Object.entries(values)) {
						if (runtimeSurface(surface)) continue
						for (const probe of ['stat-up', 'stat-down']) {
							if (contrast(hex(values.page[probe]), hex(value.surface)) >= 4.5) assert.deepEqual(value[probe], values.page[probe], `${surface} ${probe}: it read, so it is its own`)
							else assert.ok(sameHue(value[probe], values.page[probe]), `${surface} ${probe}: adapted, with its hue (${hex(value[probe])} for ${hex(values.page[probe])})`)
						}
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
					const { lowFocus, halos } = await focusLines(page)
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
		// The text, `auto`, the row with an explicit color (adapted to the surface where it would not read) and the states.
		assert.deepEqual(
			ratios.filter((entry) => !entry.disabled && entry.ratio < min(entry.id)).map((entry) => `${entry.id}: ${entry.ratio.toFixed(2)}`),
			[],
			theme,
		)
		assert.deepEqual(errors, [])
		await page.close()
	}
})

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

/**
 * The checks of the explicit colors, in Node: every minimum on every surface, and every step untouched where it already
 * reached its minimum there (against the same step on the page). `reference` is the block of the page.
 */
function explicitChecks(blocks, reference = blocks.page, neutral = ['page', 'subtle-neutral']) {
	const failed = []
	const results = []
	const check = (surface, name, first, second, min) => {
		const ratio = contrast(hex(first), hex(second))
		results.push({ surface, check: name, ratio, min })
		if (ratio + 1e-9 < min) failed.push(`${surface} ${name}: ${ratio.toFixed(2)} < ${min}`)
	}
	for (const [surface, block] of Object.entries(blocks)) {
		const base = block.surface
		for (const [color, { tones, treatments, badges, spark }] of Object.entries(block.colors)) {
			const own = reference.colors[color].tones
			// The line of a sparkline of this color is a graphic on the surface: 3:1, on every surface.
			check(surface, `${color}-sparkline`, spark, base, 3)
			// The page and the neutral surfaces keep the palette as it is, whose outline borders and soft fills under the
			// pointer (11 on 4 and 5) do not reach those minimums: they are checked on the colored surfaces only.
			if (neutral.includes(surface)) {
				assert.deepEqual(tones, own, `${surface} ${color}: the palette as it is`)
				for (const [treatment, { text, backdrop }] of Object.entries(treatments)) check(surface, `${color}-${treatment}:text`, text, backdrop, 4.5)
				continue
			}
			for (const [treatment, { text, backdrop }] of Object.entries(treatments)) check(surface, `${color}-${treatment}:text`, text, backdrop, 4.5)
			check(surface, `${color}-solid:edge`, treatments.solid.backdrop, base, 3)
			check(surface, `${color}-solid:hover`, tones['contrast-hover'], tones['10'], 4.5)
			check(surface, `${color}-outline:border`, treatments.outline.border, base, 3)
			check(surface, `${color}-outline:hover-border`, tones['8'], base, 3)
			// Under the pointer and pressed: 11 on 2 and 3 as in the palette, and on 4 and 5 too where the text moved.
			for (const fill of same(tones['11'], own['11']) ? ['2', '3'] : ['2', '3', '4', '5']) check(surface, `${color}-11-on-${fill}`, tones['11'], tones[fill], 4.5)
			check(surface, `${color}-link:hover`, tones['12'], base, 4.5)
			for (const [variant, { text, backdrop }] of Object.entries(badges)) check(surface, `${color}-badge-${variant}`, text, backdrop, 4.5)
			// A step that reached its minimum on this surface is the one of the page, untouched.
			for (const [step, min] of [
				['11', 4.5],
				['12', 4.5],
				['7', 3],
				['8', 3],
				['9', 3],
			])
				if (contrast(hex(own[step]), hex(base)) >= min && !same(tones[step], own[step])) failed.push(`${surface} ${color}-${step} reached ${min} and changed: ${hex(own[step])} → ${hex(tones[step])}`)
			if (contrast(hex(own['11']), hex(base)) >= 4.5) for (const fill of ['2', '3', '4', '5']) if (!same(tones[fill], own[fill])) failed.push(`${surface} ${color}-${fill} changed under a text that read`)
		}
		for (const name of ['stat-up', 'stat-down', 'field']) {
			check(surface, `meaning:${name}`, block.meaning[name].color, block.meaning[name].backdrop, 4.5)
			if (!sameHue(block.meaning[name].color, reference.meaning[name].color)) failed.push(`${surface} ${name} lost its hue: ${hex(block.meaning[name].color)} for ${hex(reference.meaning[name].color)}`)
		}
		check(surface, 'meaning:invalid', block.meaning.invalid.color, base, 3)
		if (!sameHue(block.meaning.invalid.color, reference.meaning.invalid.color)) failed.push(`${surface} invalid lost its hue: ${hex(block.meaning.invalid.color)}`)
	}
	return { failed, results }
}

/** The worst ratio of each family of checks, for the diagnostics. */
function worstExplicit(results) {
	const by = {}
	for (const entry of results) {
		const family = entry.check.replace(/^[a-z]+-/, '')
		if (!by[family] || entry.ratio < by[family].ratio) by[family] = entry
	}
	return Object.entries(by)
		.sort(([, a], [, b]) => a.ratio - b.ratio)
		.slice(0, 8)
		.map(([family, entry]) => `${family} ${entry.ratio.toFixed(2)} (${entry.surface} ${entry.check.split(':')[0]})`)
		.join('; ')
}

test('explicit colors adapt to every semantic surface only where they do not reach their minimum, in every engine', { timeout: 900_000 }, async (t) => {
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
					const { page, errors } = await open(browser, origin, {}, '/explicit')
					await setTheme(page, theme)
					const blocks = await page.evaluate(explicitMeasure)
					assert.equal(Object.keys(blocks).length, 1 + 3 * colors.length + colors.length)
					const { failed, results } = explicitChecks(blocks)
					t.diagnostic(`${engine} ${theme} explicit worst: ${worstExplicit(results)}`)
					assert.deepEqual(failed, [])
					// A solid surface of a color is the same with the tone and the family on one element or split in a card.
					for (const color of colors) assert.deepEqual(blocks[`bare-solid-${color}`].colors, blocks[`solid-${color}`].colors, `${color}: a bare surface and a card adapt the same`)
					// The page keeps every color as it was: the steps of the palette.
					for (const color of colors) for (const [index, value] of defaultPalette[theme].scales[color].steps.entries()) if (index > 0) assert.equal(hex(blocks.page.colors[color].tones[String(index + 1)]), value, `${color}-${index + 1} on the page`)
					// What the adaptation fixes: an explicit color of a surface on itself.
					for (const color of colors) {
						const own = blocks[`solid-${color}`].colors[color].treatments
						for (const treatment of ['outline', 'ghost', 'link']) assert.ok(contrast(hex(own[treatment].text), hex(blocks[`solid-${color}`].surface)) >= 4.5, `${color} ${treatment} on its own solid`)
						assert.ok(contrast(hex(own.solid.backdrop), hex(blocks[`solid-${color}`].surface)) >= 3, `${color} solid on its own solid`)
					}
					assert.deepEqual(errors, [])
					await page.close()
				})
			}
		})
	}
})

test('a brand color in ui.tokens becomes a scale of its own in each theme, adapted on every surface', { timeout: 600_000 }, async (t) => {
	const brand = '#2563eb'
	const config = { modules: ['@meekojs/ui'], theme: true, viewTransitions: true, server: { adapter: 'static' }, ui: { tokens: { primary: brand } } }
	const { origin } = await createNativeApp(t, { ...files, 'meeko.config.mjs': `export default ${JSON.stringify(config)}\n` })
	const { brandScale } = await import('../dist/color/index.js')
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
					const { page, errors } = await open(browser, origin, {}, '/explicit')
					await setTheme(page, theme)
					const blocks = await page.evaluate(explicitMeasure)
					// The scale on the page is the one the library generates for the theme, with step 9 the brand itself.
					const scale = brandScale(brand, theme)
					const tones = blocks.page.colors.primary.tones
					assert.equal(hex(tones['9']), brand)
					for (const step of ['2', '3', '4', '5', '6', '7', '8', '10', '11', '12']) assert.equal(hex(tones[step]), scale.steps[Number(step) - 1], `${theme} step ${step}`)
					assert.equal(hex(tones.contrast), scale.contrast)
					assert.equal(hex(blocks.page.colors.primary.treatments.solid.backdrop), brand, 'a solid primary button is the brand')
					const { failed, results } = explicitChecks(blocks)
					t.diagnostic(`${engine} ${theme} brand worst: ${worstExplicit(results)}`)
					assert.deepEqual(failed, [])
					// A surface of the brand adapts the other colors to it, and the brand on itself reads.
					const own = blocks['solid-primary']
					assert.equal(hex(own.surface), brand)
					assert.ok(contrast(hex(own.colors.primary.treatments.outline.text), brand) >= 4.5)
					assert.deepEqual(errors, [])
					await page.close()
				})
			}
		})
	}
})

test('a light brand primary in ui.tokens keeps the focus line at 3:1 on the page and the neutral surfaces, in every engine', { timeout: 600_000 }, async (t) => {
	const brand = '#fbbf24'
	const config = { modules: ['@meekojs/ui'], theme: true, viewTransitions: true, server: { adapter: 'static' }, ui: { tokens: { primary: brand } } }
	const { origin } = await createNativeApp(t, { ...files, 'meeko.config.mjs': `export default ${JSON.stringify(config)}\n` })
	// Where the focus is --ui-color-ring: the page, a raised and a neutral surface, and a neutral card.
	const neutral = ['page', 'raised', 'neutral-class', 'surface-neutral', 'nest-neutral', 'sibling-neutral']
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
					const { page, errors } = await open(browser, origin)
					await setTheme(page, theme)
					// The brand on the page is the light yellow itself: only its ring moves.
					assert.equal(await page.evaluate(() => globalThis.getComputedStyle(globalThis.document.documentElement).getPropertyValue('--ui-color-primary-9').trim()), brand)
					const { results } = await page.evaluate(measure, neutral)
					const focus = results.filter((entry) => entry.check === 'token:focus')
					assert.equal(focus.length, neutral.length)
					assert.deepEqual(
						focus.filter((entry) => entry.ratio < 3).map((entry) => `${entry.surface}: ${entry.ratio.toFixed(2)}`),
						[],
						'the focus color',
					)
					const { halos } = await focusLines(page, neutral)
					assert.equal(halos.length, neutral.length)
					t.diagnostic(`${engine} ${theme} line of a focused button with ${brand}: min ${Math.min(...halos.map((halo) => halo.ratio)).toFixed(2)}`)
					assert.deepEqual(
						halos.filter((halo) => halo.style !== 'solid' || halo.ratio < 3).map((halo) => `${halo.surface}: ${halo.style} ${halo.ratio.toFixed(2)}`),
						[],
						'the focus line',
					)
					assert.deepEqual(errors, [])
					await page.close()
				})
			}
		})
	}
})
