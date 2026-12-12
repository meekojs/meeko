import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { startDevServer } from '../../../scripts/test-support/dev-server.ts'
import { launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'
import { baselineSkipReason } from './helpers/visual-environment.mjs'

/*
 * Visual regression of the contextual color system, in Chromium only: stable screenshots of the surfaces (every family
 * x every color, custom surfaces, nested and `color="auto"` ones, explicit treatments) and of the static sections of
 * the /colors guide, in light and dark, compared with the baselines of `__screenshots__/color-visual/`.
 *
 *   node --test packages/ui/tests/color-visual.e2e.mjs                      compares (fails on a visible difference)
 *   MEEKO_UPDATE_SCREENSHOTS=1 node --test packages/ui/tests/color-visual.e2e.mjs   rewrites the baselines
 *
 * A failure writes the received image and a diff (changed pixels in red) to `.meeko/color-visual/` and prints the paths.
 *
 * Why only Linux outside WSL: text rasterization (fonts, hinting, subpixel positioning) differs per OS, so the baselines
 * are the ones of Linux Chromium on a CI host and the test skips elsewhere, WSL included (`pnpm ci:local` there would
 * fail on a difference that says nothing about the code); MEEKO_VISUAL_BASELINES=1 compares anyway. The UI browser job of CI runs on Windows, where it is skipped; the
 * contrast numbers of color-context.e2e.mjs are the cross-platform guard and this one catches what the numbers cannot
 * (a changed hue, a lost border, a shifted layout). The live contrast numbers of /colors are replaced by a fixed box.
 */

const baselines = fileURLToPath(new URL('./__screenshots__/color-visual/', import.meta.url))
const received = fileURLToPath(new URL('../../../.meeko/color-visual/', import.meta.url))
const update = process.env.MEEKO_UPDATE_SCREENSHOTS === '1'
/** A pixel differs when any channel moves more than this; the test fails above `maxRatio` of differing pixels. */
const channelTolerance = 10
const maxRatio = 0.0005

const colors = ['neutral', 'primary', 'secondary', 'success', 'info', 'warning', 'danger']
const customs = ['#7c3aed', '#facc15', '#0f172a', '#22c55e', '#ffffff']

const probes = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const props = defineProps<{ id: string }>()
	const text = signal('Texto')
	const on = signal(true)
	const off = signal(false)
</script>

<template>
	<div bind:data-probes="props.id" style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
		<span>Texto</span>
		<span class="text-ui-muted">Secundario</span>
		<UIButton size="sm" color="auto" variant="solid">solid</UIButton>
		<UIButton size="sm" color="auto" variant="soft">soft</UIButton>
		<UIButton size="sm" color="auto" variant="outline">outline</UIButton>
		<UIButton size="sm" color="auto" variant="ghost">ghost</UIButton>
		<UIButton size="sm" color="auto" pressed variant="surface">pressed</UIButton>
		<UIButton size="sm" color="danger" variant="solid">danger</UIButton>
		<UIInput model="text" bind:aria-label="'Campo ' + props.id" />
		<UIBadge color="auto" variant="soft">soft</UIBadge>
		<UIBadge color="auto" variant="solid">solid</UIBadge>
		<UICheckbox model="on" label="Activa" />
		<UICheckbox model="off" label="Inactiva" />
		<UISwitch model="on" label="On" />
	</div>
</template>
`

const treatments = ['solid', 'soft', 'surface', 'outline', 'subtle', 'ghost', 'link']

const page = `<script lang="ts">
	const colors = ${JSON.stringify(colors)} as const
	const customs = ${JSON.stringify(customs)} as const
	const treatments = ${JSON.stringify(treatments)} as const
	const family = (variant: string) => colors.map((color) => ({ id: variant + '-' + color, variant, color }))
	const solid = family('solid')
	const soft = family('soft')
	const subtle = family('subtle')
	const surface = family('surface')
</script>

<template>
	<main style="padding: 16px; display: grid; gap: 16px; width: 1200px;">
		<div data-shot="solid" class="grid">
			<UICard each:of="solid" each:as="card" each:key="card.id" bind:variant="card.variant" bind:color="card.color" bind:title="card.id"><ColorProbes bind:id="card.id" /></UICard>
		</div>
		<div data-shot="soft" class="grid">
			<UICard each:of="soft" each:as="card" each:key="card.id" bind:variant="card.variant" bind:color="card.color" bind:title="card.id"><ColorProbes bind:id="card.id" /></UICard>
		</div>
		<div data-shot="subtle" class="grid">
			<UICard each:of="subtle" each:as="card" each:key="card.id" bind:variant="card.variant" bind:color="card.color" bind:title="card.id"><ColorProbes bind:id="card.id" /></UICard>
		</div>
		<div data-shot="surface" class="grid">
			<UICard each:of="surface" each:as="card" each:key="card.id" bind:variant="card.variant" bind:color="card.color" bind:title="card.id"><ColorProbes bind:id="card.id" /></UICard>
		</div>
		<div data-shot="custom" class="grid">
			<UICard each:of="customs" each:as="source" each:key="source" bind:surface="source" bind:title="source"><ColorProbes bind:id="'custom-' + source" /></UICard>
		</div>
		<div data-shot="nested">
			<UICard variant="solid" color="primary" title="Primario">
				<ColorProbes id="nest-primary" />
				<UICard variant="outline" color="neutral" title="Contorno"><ColorProbes id="nest-outline" /></UICard>
				<UICard variant="solid" color="warning" title="Aviso">
					<ColorProbes id="nest-warning" />
					<UICard variant="soft" color="warning" title="Aviso suave"><ColorProbes id="nest-warning-soft" /></UICard>
					<UICard variant="surface" color="neutral" title="Neutra"><ColorProbes id="nest-neutral" /></UICard>
				</UICard>
			</UICard>
		</div>
		<div data-shot="auto" class="grid">
			<UICard variant="solid" color="primary" title="Sólida">
				<UICard color="auto" variant="solid" title="Auto sólida">Contenido</UICard>
				<UICard color="auto" variant="soft" title="Auto suave">Contenido</UICard>
				<UIAlert color="auto" variant="solid" title="Aviso">Detalle</UIAlert>
				<UILinkCard href="#" color="auto" variant="surface" title="Enlace" description="Descripción" />
			</UICard>
			<UICard variant="soft" color="success" title="Suave">
				<UICard color="auto" variant="solid" title="Auto sólida">Contenido</UICard>
				<UICard color="auto" variant="surface" title="Auto superficie">Contenido</UICard>
				<UIAlert color="auto" variant="soft" title="Aviso">Detalle</UIAlert>
				<UILinkCard href="#" color="auto" variant="solid" title="Enlace" description="Descripción" />
			</UICard>
			<UICard variant="solid" color="danger" title="Hermanas">
				<UICard color="auto" variant="solid" title="A">Contenido</UICard>
				<UICard color="auto" variant="solid" title="B">Contenido</UICard>
			</UICard>
		</div>
		<div data-shot="explicit" style="display: grid; gap: 6px;">
			<div each:of="colors" each:as="color" each:key="color" style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
				<UIButton each:of="treatments" each:as="variant" each:key="variant" size="sm" bind:color="color" bind:variant="variant">{color} {variant}</UIButton>
				<UIBadge bind:color="color" variant="soft">Aa</UIBadge>
				<UIBadge bind:color="color" variant="outline">Aa</UIBadge>
			</div>
		</div>
	</main>
</template>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 12px;
		align-items: start;
	}
</style>
`

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"
const files = { 'app/components/ColorProbes.meeko': probes, 'app/pages/visual.meeko': page, 'app/pages/visual.route.ts': route }

/** Animations and carets off, and the live contrast numbers of /colors swapped for a box that cannot move the layout. */
const still = `*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }
.colors-ratio { display: inline-block !important; width: 6ch; height: 1em; background: currentColor; opacity: .15; }
.colors-ratio > * { display: none !important; }`

const launch = () => launchBrowser()

const settle = (page) => page.evaluate(() => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))))

/** Runs in a blank page: decodes both PNGs on a canvas and counts the pixels that differ, plus a red-on-faded diff image. */
async function compare(helper, expected, actual) {
	return helper.evaluate(
		async ({ expected, actual, tolerance }) => {
			const decode = async (base64) => {
				const bitmap = await globalThis.createImageBitmap(await (await globalThis.fetch(`data:image/png;base64,${base64}`)).blob())
				const canvas = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height)
				const context = canvas.getContext('2d', { willReadFrequently: true })
				context.drawImage(bitmap, 0, 0)
				return context.getImageData(0, 0, bitmap.width, bitmap.height)
			}
			const [a, b] = [await decode(expected), await decode(actual)]
			if (a.width !== b.width || a.height !== b.height) return { size: `${a.width}x${a.height} -> ${b.width}x${b.height}` }
			const diff = new globalThis.ImageData(a.width, a.height)
			let changed = 0
			for (let index = 0; index < a.data.length; index += 4) {
				const delta = Math.max(Math.abs(a.data[index] - b.data[index]), Math.abs(a.data[index + 1] - b.data[index + 1]), Math.abs(a.data[index + 2] - b.data[index + 2]), Math.abs(a.data[index + 3] - b.data[index + 3]))
				if (delta > tolerance) {
					changed++
					diff.data.set([255, 0, 0, 255], index)
				} else diff.data.set([b.data[index], b.data[index + 1], b.data[index + 2], 70], index)
			}
			const canvas = new globalThis.OffscreenCanvas(a.width, a.height)
			canvas.getContext('2d').putImageData(diff, 0, 0)
			const blob = await canvas.convertToBlob({ type: 'image/png' })
			const bytes = new Uint8Array(await blob.arrayBuffer())
			let binary = ''
			for (const byte of bytes) binary += String.fromCharCode(byte)
			return { changed, total: a.width * a.height, diff: globalThis.btoa(binary) }
		},
		{ expected: expected.toString('base64'), actual: actual.toString('base64'), tolerance: channelTolerance },
	)
}

/** Takes a screenshot of the locator and compares it with its baseline (or writes the baseline when updating). */
async function check(helper, locator, name, problems) {
	await locator.scrollIntoViewIfNeeded()
	const actual = await locator.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' })
	const file = join(baselines, `${name}.png`)
	if (update || !existsSync(file)) {
		if (!update) problems.push(`${name}: no baseline (run with MEEKO_UPDATE_SCREENSHOTS=1)`)
		else {
			mkdirSync(baselines, { recursive: true })
			writeFileSync(file, actual)
		}
		return
	}
	const result = await compare(helper, readFileSync(file), actual)
	if (result.size) problems.push(`${name}: size changed ${result.size}`)
	else if (result.changed / result.total > maxRatio) problems.push(`${name}: ${result.changed} of ${result.total} pixels differ (${((100 * result.changed) / result.total).toFixed(3)}%)`)
	else return
	mkdirSync(received, { recursive: true })
	writeFileSync(join(received, `${name}.actual.png`), actual)
	if (result.diff) writeFileSync(join(received, `${name}.diff.png`), Buffer.from(result.diff, 'base64'))
	problems.push(`  baseline ${file}\n  received ${join(received, `${name}.actual.png`)}\n  diff     ${join(received, `${name}.diff.png`)}`)
}

async function open(browser, url, theme) {
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce', locale: 'es-ES', timezoneId: 'UTC' })
	await page.goto(url, { waitUntil: 'networkidle' })
	await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
	await page.addStyleTag({ content: still })
	await page.evaluate((value) => (globalThis.document.documentElement.dataset.theme = value), theme)
	await page.evaluate(() => globalThis.document.fonts.ready)
	await settle(page)
	return page
}

const skip = baselineSkipReason()

test('contextual color: surfaces look as their baselines, in light and dark', { skip, timeout: 600_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launch()
	t.after(() => browser.close())
	const helper = await browser.newPage()
	const problems = []
	for (const theme of ['light', 'dark']) {
		const page = await open(browser, `${origin}/visual`, theme)
		for (const shot of ['solid', 'soft', 'subtle', 'surface', 'custom', 'nested', 'auto', 'explicit']) await check(helper, page.locator(`[data-shot="${shot}"]`), `surfaces-${shot}-${theme}`, problems)
		await page.close()
	}
	assert.deepEqual(problems, [])
})

test('contextual color: the static sections of /colors look as their baselines, in light and dark', { skip, timeout: 300_000 }, async (t) => {
	const demo = fileURLToPath(new URL('../../../apps/ui/', import.meta.url))
	const cli = fileURLToPath(new URL('../../meeko/dist/cli.js', import.meta.url))
	const { origin, stop } = await startDevServer({ root: demo, cli, path: '/colors', startupTimeout: 120_000 })
	t.after(stop)
	const browser = await launch()
	t.after(() => browser.close())
	const helper = await browser.newPage()
	const problems = []
	const sections = {
		'solid-matrix': '.colors-matrix >> nth=0',
		'soft-matrix': '.colors-matrix >> nth=1',
		nested: 'h2#nested ~ section >> nth=0',
		islands: '.colors-islands',
		states: 'h2#states ~ section >> nth=0',
		custom: '.colors-matrix >> nth=2',
	}
	for (const theme of ['light', 'dark']) {
		const page = await open(browser, `${origin}/colors`, theme)
		for (const [name, selector] of Object.entries(sections)) await check(helper, page.locator(selector), `colors-${name}-${theme}`, problems)
		await page.close()
	}
	assert.deepEqual(problems, [])
})
