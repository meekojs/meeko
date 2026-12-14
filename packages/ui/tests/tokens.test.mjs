import * as radix from '@radix-ui/colors'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve as resolvePath } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { compile } from 'tailwindcss'

import { contrast, fromOklch, toHex, toOklch } from '../dist/color/index.js'
import { readComponent } from './helpers/ui-source.mjs'

const styles = new URL('../src/app/styles/', import.meta.url)
const components = new URL('../src/app/components/', import.meta.url)
const read = (name) => readFile(new URL(name, styles), 'utf8')

// The colors with a source (step 9) per theme, and the ones that have a whole scale. Cyan and orange are for the code
// and the editor: only the steps they read are derived.
const semantic = ['primary', 'secondary', 'info', 'success', 'warning', 'danger']
const sourceColors = [...semantic, 'cyan', 'orange']
const steps = Array.from({ length: 12 }, (_, index) => index + 1)
const WHITE = '#ffffff'
const BLACK = '#000000'

/** The body of the top-level rule whose list of selectors starts with `selector`: `:root` or `:root[data-theme='dark']`. */
function block(css, selector) {
	const match = new RegExp(`(?:^|\\n)${selector.replace(/[[\]()'.]/g, '\\$&')}(?:,\\s*[^{,]+)* \\{`).exec(css)
	assert.ok(match, `no ${selector} block`)
	return css.slice(match.index, css.indexOf('\n}', match.index))
}

function declarations(body) {
	return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]))
}

/** Comments out: what a sheet says in prose is not a value. */
const code = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')

/** `percent` of `first` mixed into `second`, in OKLab like `color-mix(in oklab, …)`, for colors inside sRGB. */
function mix(first, second, percent) {
	const lab = (hex) => {
		const { l, c, h } = toOklch(hex)
		return [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]
	}
	const [a, b] = [lab(first), lab(second)]
	const [l, x, y] = a.map((value, index) => value * (percent / 100) + b[index] * (1 - percent / 100))
	return toHex(fromOklch({ l, c: Math.hypot(x, y), h: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 }))
}

const paletteCss = await read('palette.css')
const tokensCss = await read('tokens.css')
// What each theme declares: only sources. And what `:root, [data-theme]` derives from them, once, for every theme.
const sources = { light: declarations(block(paletteCss, ':root')), dark: declarations(block(paletteCss, ":root[data-theme='dark']")) }
const derived = declarations(paletteCss.slice(paletteCss.indexOf('\n:root,\n[data-theme] {')))
const tokens = { light: declarations(block(tokensCss, ':root')), dark: declarations(block(tokensCss, ":root[data-theme='dark']")) }
const percent = (theme, name) => Number.parseFloat(sources[theme][name])

/** A step of the neutral scale, in a theme: the text mixed into the background, as the browser mixes it. */
function neutral(theme, step) {
	const [background, text] = [sources[theme]['--ui-color-surface-1'], sources[theme]['--ui-color-surface-12']]
	return step === 1 ? background : step === 12 ? text : mix(text, background, percent(theme, `--ui-mix-neutral-${step}`))
}

/**
 * The color a token of tokens.css points at, without a browser: a step of the neutral scale, the source of a color (its
 * step 9) or its text (11, 12: the source at a fixed OKLCH lightness). The tints (1-8) depend on the gamut mapping of
 * the browser: the tests in a real browser measure them.
 */
function resolve(theme, name) {
	const value = tokens[theme][name] ?? tokens.light[name]
	// The ring of a light theme: step 9 of primary, darkened to a maximum OKLCH lightness.
	const [, clamped, max] = value?.match(/^oklch\(from var\(--ui-color-([a-z]+)-9\) min\(l, ([\d.]+)\) c h\)$/) ?? []
	if (clamped) {
		const color = toOklch(sources[theme][`--ui-color-${clamped}-9`])
		return toHex(fromOklch({ ...color, l: Math.min(color.l, Number(max)) }))
	}
	const [, scale, step] = value?.match(/^var\(--ui-color-([a-z]+)-(\d+)\)$/) ?? []
	assert.ok(scale, `${name} does not point to a step: ${value}`)
	if (scale === 'surface') return neutral(theme, Number(step))
	const source = sources[theme][`--ui-color-${scale}-9`]
	if (step === '9') return source
	assert.ok(step === '11' || step === '12', `${name}: step ${step} is only known in a browser`)
	const color = toOklch(source)
	const cap = Number(sources[theme][`--ui-text-c-${step}`])
	return toHex(fromOklch({ ...color, l: Number(sources[theme][`--ui-text-l-${step}`]), c: Number.isFinite(cap) ? Math.min(color.c, cap) : color.c }))
}

test('the rules of the prose scope are written from :scope: a class would be read as a nested prose', async () => {
	const prose = await read('prose.css')
	const scope = prose.slice(prose.indexOf('@scope ('))
	assert.ok(scope.includes(':scope h2'))
	assert.ok(!scope.includes('.meeko-ui-prose', scope.indexOf('{')))
})

test('every form control draws its border from --ui-color-control-border, not from a decorative border', async () => {
	// A recipe is the `theme.ts` of its component, with the classes it shares in `theme/base/`.
	const files = { input: ['components/Input/theme.ts', 'theme/base/field.ts'], textarea: ['components/Textarea/theme.ts'], button: ['theme/base/button.ts'], checkbox: ['theme/base/choice.ts'], switch: ['components/Switch/theme.ts'], 'radio-group': ['components/RadioGroup/theme.ts'], slider: ['components/Slider/theme.ts'] }
	const recipe = async (name) => (await Promise.all(files[name].map((file) => readFile(new URL(`../src/app/${file}`, import.meta.url), 'utf8')))).join('\n')
	const component = (name) => readComponent(name)
	// The recipes are on Tailwind: the border is the strong border of the context (theme.css), which on the page and
	// on the neutral surfaces is --ui-color-control-border (surfaces.css).
	assert.match(await read('theme.css'), /--color-ui-border-strong: var\(--ui-border-strong\);/)
	assert.match(block(await read('surfaces.css'), ':root'), /--ui-border-strong: var\(--ui-color-control-border\);/)
	// <UIInput>, <UITextarea> and, through `inputTheme`, the trigger of <UISelect> and <UICombobox>. Whatever
	// the pair of variant and color of a field, its border is the one of the controls (tests/input-theme.test.mjs).
	const input = await recipe('input')
	assert.match(input, /border-solid border-ui-border-strong /)
	assert.match(input, /!name\.startsWith\('border-'\)/, 'the pairs of the catalog lose their borders')
	assert.match(await recipe('textarea'), /fieldLook/)
	for (const name of ['Select', 'Combobox']) {
		const source = await component(name)
		assert.match(source, /import \{ inputTheme \} from '\.\.\/Input\/theme'/, name)
		assert.match(source, /const triggerClass = computed\(\(\) => inputTheme\(/, name)
	}
	// A neutral outline button (theme/base/button), and through it the one of <UIIconButton>.
	assert.match(await recipe('button'), /controlBorder = \{ variant: 'outline', color: 'neutral', class: 'border-ui-border-strong /)
	// The box of a checkbox or a radio and the track of a switch.
	assert.match(await recipe('checkbox'), /const choiceBoxBorder = '[^']*border-solid border-ui-border-strong /)
	assert.match(await recipe('switch'), /'border-\(length:--ui-border-width\) border-solid border-ui-border-strong checked:border-ui-accent aria-\[invalid=true\]:border-ui-invalid'/)
	// A segmented group is the exception: its track is filled, not framed, and its border only keeps its size.
	assert.match(await recipe('radio-group'), /const segmentTrack = '[^']*border-solid border-transparent bg-\[color-mix\(in_oklab,var\(--ui-control\)/)
	// The track of a slider, in WebKit and Blink and in Firefox.
	const slider = await recipe('slider')
	assert.match(slider, /\[&::-webkit-slider-runnable-track\]:\[background:[^\]]*var\(--ui-border-strong\)/)
	assert.match(slider, /\[&::-moz-range-track\]:bg-ui-border-strong/)
})

test('each theme declares only the sources: the background, the text, step 9 of each color and the shares of its mixes', () => {
	const expected = [
		'--ui-color-surface-1',
		'--ui-color-surface-12',
		...sourceColors.map((color) => `--ui-color-${color}-9`),
		...[1, 2, 3, 4, 5, 6, 7, 8, 10].map((step) => `--ui-mix-${step}`),
		...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((step) => `--ui-mix-neutral-${step}`),
		'--ui-tint-chroma',
		'--ui-text-l-11',
		'--ui-text-l-12',
		'--ui-tint-l',
		'--ui-text-c-11',
		'--ui-text-c-12',
		...steps.map((step) => `--ui-color-gray-a${step}`),
	].sort()
	for (const theme of ['light', 'dark']) {
		const declared = sources[theme]
		assert.deepEqual(Object.keys(declared).sort(), expected, theme)
		for (const name of ['--ui-color-surface-1', '--ui-color-surface-12', ...sourceColors.map((color) => `--ui-color-${color}-9`)]) assert.match(declared[name], /^#[0-9a-f]{6}$/, `${theme} ${name}`)
		// The shares of the mixes grow with the step, and the hover is the farthest one.
		for (const [prefix, list] of [
			['--ui-mix-', [1, 2, 3, 4, 5, 6, 7, 8, 10]],
			['--ui-mix-neutral-', [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
		])
			for (const [index, step] of list.entries()) {
				assert.match(declared[`${prefix}${step}`], /^\d+(?:\.\d+)?%$/, `${theme} ${prefix}${step}`)
				if (index > 0) assert.ok(percent(theme, `${prefix}${step}`) > percent(theme, `${prefix}${list[index - 1]}`), `${theme} ${prefix}${step} is above the step before`)
			}
		assert.match(declared['--ui-tint-chroma'], /^\d+(?:\.\d+)?$/)
		// The text of a color is the source at a fixed OKLCH lightness: dark text in light, light text in dark.
		for (const name of ['--ui-text-l-11', '--ui-text-l-12']) assert.ok(Number(declared[name]) > 0 && Number(declared[name]) < 1, `${theme} ${name}`)
		assert.ok(Number(declared['--ui-text-l-12']) < Number(declared['--ui-text-l-11']) === (theme === 'light'), `${theme}: step 12 is the farthest from the background`)
		// On black the tints mix the source at one lightness and the text keeps the chroma that fits in sRGB; light leaves both unset.
		for (const name of ['--ui-tint-l', '--ui-text-c-11', '--ui-text-c-12']) {
			if (theme === 'light') assert.equal(declared[name], 'initial', `light ${name}`)
			else assert.ok(Number(declared[name]) > 0 && Number(declared[name]) < 1, `dark ${name}`)
		}
	}
	assert.equal(sources.light['--ui-color-surface-1'], WHITE)
	assert.equal(sources.dark['--ui-color-surface-1'], BLACK)
	assert.equal(sources.light['--ui-color-primary-9'], '#673cdd')
	// The warning of the light theme is the vivid amber, on purpose (palette.css): black text, and tints that look yellow.
	assert.equal(sources.light['--ui-color-warning-9'], '#ffc53d')
})

test('every other step is derived in CSS from the sources, once for every theme', () => {
	const expected = {}
	for (const color of semantic) {
		const source = `var(--ui-color-${color}-9)`
		for (const step of steps.slice(0, 8)) expected[`--ui-color-${color}-${step}`] = `oklch(from color-mix(in oklch, oklch(from ${source} var(--ui-tint-l, l) c h) var(--ui-mix-${step}), var(--ui-color-surface-1)) l calc(c * var(--ui-tint-chroma)) h)`
		// The hover of the solid moves away from the text of the solid, so the text keeps its contrast.
		expected[`--ui-color-${color}-10`] = `color-mix(in oklab, ${source} var(--ui-mix-10), oklch(from var(--ui-color-${color}-contrast) calc(1 - l) 0 0))`
		for (const step of [11, 12]) expected[`--ui-color-${color}-${step}`] = `oklch(from ${source} var(--ui-text-l-${step}) min(c, var(--ui-text-c-${step}, 1)) h)`
		expected[`--ui-color-${color}-contrast`] = `contrast-color(${source})`
		expected[`--ui-color-${color}-contrast-hover`] = `var(--ui-color-${color}-contrast)`
	}
	// Cyan and orange only have the steps that the code and the editor read.
	for (const [color, list] of [
		['cyan', [2, 3, 6, 11, 12]],
		['orange', [11]],
	])
		for (const step of list) expected[`--ui-color-${color}-${step}`] = step >= 11 ? `oklch(from var(--ui-color-${color}-9) var(--ui-text-l-${step}) min(c, var(--ui-text-c-${step}, 1)) h)` : `oklch(from color-mix(in oklch, oklch(from var(--ui-color-${color}-9) var(--ui-tint-l, l) c h) var(--ui-mix-${step}), var(--ui-color-surface-1)) l calc(c * var(--ui-tint-chroma)) h)`
	// The neutral scale mixes the text into the background; the scale of neutral is the one of the surface.
	for (const step of steps.slice(1, 11)) expected[`--ui-color-surface-${step}`] = `color-mix(in oklab, var(--ui-color-surface-12) var(--ui-mix-neutral-${step}), var(--ui-color-surface-1))`
	expected['--ui-color-surface-contrast'] = 'contrast-color(var(--ui-color-surface-9))'
	expected['--ui-color-surface-contrast-hover'] = 'var(--ui-color-surface-contrast)'
	for (const step of steps) expected[`--ui-color-neutral-${step}`] = `var(--ui-color-surface-${step})`
	expected['--ui-color-neutral-contrast'] = 'var(--ui-color-surface-contrast)'
	expected['--ui-color-neutral-contrast-hover'] = 'var(--ui-color-surface-contrast)'
	assert.deepEqual(derived, expected)
	// The derivations are declared on `:root` and on every `[data-theme]`, so that a theme inside another resolves them again.
	assert.match(paletteCss, /\n:root,\n\[data-theme\] \{\n\t--ui-color-surface-2:/)
})

test('nothing of the palette is fixed outside its sources: no hex in the derivations, no adaptation, no pink, no fixed contrast', async () => {
	// A hex is a source: step 1 and 12 of the neutral scale, step 9 of a color and the translucent alpha gray; nothing else.
	const sourceNames = new Set(['--ui-color-surface-1', '--ui-color-surface-12', ...sourceColors.map((color) => `--ui-color-${color}-9`), ...steps.map((step) => `--ui-color-gray-a${step}`)])
	for (const theme of ['light', 'dark']) for (const [name, value] of Object.entries(sources[theme])) assert.equal(value.startsWith('#'), sourceNames.has(name), `${theme} ${name}`)
	assert.doesNotMatch(code(paletteCss).replace(/^\t--ui-color-[\w-]+-(?:1|9|12): #[0-9a-f]{6};\n|^\t--ui-color-gray-a\d+: #[0-9a-f]{8};\n/gm, ''), /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i, 'a color that is not a source')
	for (const name of ['tokens.css', 'tones.css', 'surfaces.css']) assert.doesNotMatch(code(await read(name)), /#[0-9a-f]{3,8}\b/i, `${name}: a hex`)
	// What the generator wrote and the adaptation read is gone, in every sheet, recipe and component.
	const root = new URL('../src/', import.meta.url)
	for (const name of await readdir(root, { recursive: true })) {
		if (!/\.(?:css|ts|meeko)$/.test(name)) continue
		const source = await readFile(new URL(name.replaceAll('\\', '/'), root), 'utf8')
		assert.doesNotMatch(source, /--ui-adapt|ui-adapt-|-on-(?:primary|danger|neutral|control)|adapted\.css|brandScale/, name)
	}
	assert.doesNotMatch(paletteCss, /--ui-color-pink-/, 'the pink scale is not a color of the palette')
	// The text of a solid is contrast-color() of its step 9: no white or black written in tokens.css.
	assert.doesNotMatch(code(tokensCss), /--ui-color-[a-z]+-contrast(?:-hover)?:/)
	assert.doesNotMatch(await read('tones.css'), /--ui-tone-luminance|pow\(/, 'no fallback by luminance')
})

test('every source reads on the page, and white or black reads on it: only the vivid amber of light warning misses the 3:1 of a solid', () => {
	// The measured exception, decided in palette.css: its solid and a checked control reach about 1.6:1 against a light page.
	const known = new Map([['light warning', [1.5, 1.7]]])
	for (const theme of ['light', 'dark']) {
		const background = sources[theme]['--ui-color-surface-1']
		for (const color of sourceColors) {
			const source = sources[theme][`--ui-color-${color}-9`]
			// contrast-color() picks white or black: whichever it picks reaches 4.5:1 on the source (it always can: 4.58).
			assert.ok(Math.max(contrast(WHITE, source), contrast(BLACK, source)) >= 4.5, `${theme} ${color}: the text of the solid`)
			const ratio = contrast(source, background)
			const exception = known.get(`${theme} ${color}`)
			if (exception) assert.ok(ratio >= exception[0] && ratio <= exception[1], `${theme} ${color} is ${ratio.toFixed(2)}:1 on the page, not the ${exception.join('–')}:1 of the known exception`)
			else assert.ok(ratio >= 3, `${theme} ${color}: ${ratio.toFixed(2)}:1 on the page`)
		}
	}
})

test('the dark sources are the colors of the light ones, brighter: the hue stays, and the primary is electric', () => {
	for (const color of sourceColors) {
		const [light, dark] = [toOklch(sources.light[`--ui-color-${color}-9`]), toOklch(sources.dark[`--ui-color-${color}-9`])]
		// The dark warning is yellow where the light one is amber (a yellow on black reads, an amber one reads less).
		const tolerance = color === 'warning' ? 20 : 6
		assert.ok(Math.abs(((dark.h - light.h + 540) % 360) - 180) < tolerance, `${color}: hue ${dark.h.toFixed(1)} for ${light.h.toFixed(1)}`)
		assert.ok(dark.l > light.l - 0.05 || color === 'primary', `${color} is lighter on black`)
	}
	assert.ok(toOklch(sources.dark['--ui-color-primary-9']).c > toOklch(sources.light['--ui-color-primary-9']).c, 'the dark primary has more chroma than the light solid')
})

test('the neutral scale, mixed from its sources, reaches the contrast each step promises', () => {
	for (const theme of ['light', 'dark']) {
		const scale = steps.map((step) => neutral(theme, step))
		for (const step of steps.slice(1)) assert.ok(toOklch(scale[step - 1]).l !== toOklch(scale[step - 2]).l, `${theme}: step ${step} differs from the one before`)
		const direction = theme === 'light' ? -1 : 1
		for (const step of steps.slice(1)) assert.ok(Math.sign(toOklch(scale[step - 1]).l - toOklch(scale[step - 2]).l) === direction, `${theme}: step ${step} goes towards the text`)
		// Every background of a control, as the tokens point at them.
		const backgrounds = ['--ui-color-bg', '--ui-color-surface', '--ui-color-surface-raised', '--ui-color-control', '--ui-color-control-hover', '--ui-color-control-active'].map((name) => resolve(theme, name))
		for (const background of backgrounds) {
			assert.ok(contrast(resolve(theme, '--ui-color-text'), background) >= 7, `${theme} text on ${background}`)
			assert.ok(contrast(resolve(theme, '--ui-color-text-soft'), background) >= 4.5, `${theme} soft text on ${background}`)
			assert.ok(contrast(resolve(theme, '--ui-color-ring'), background) >= 3, `${theme} focus on ${background}`)
		}
		// The border of a control, on the five steps a field can sit on.
		for (const background of [1, 2, 3, 4, 5]) assert.ok(contrast(resolve(theme, '--ui-color-control-border'), scale[background - 1]) >= 3, `${theme}: border of a control on step ${background}`)
	}
})

/** Comments, the prelude of a media query and the sheet's `@font-face` source are not values of a component. */
// A media query, a Tailwind breakpoint and a size of a container query (theme.css) take no var(): their lengths are the only raw ones.
const strip = (css) =>
	css
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/@media[^{]+\{/g, '{')
		.replace(/--breakpoint-[\w-]+:[^;]+;/g, '')
		.replace(/--container-(?:blog-medium|blog-wide|card-narrow|stat-narrow|chart-narrow|chart-medium|chart-wide):[^;]+;/g, '')

async function componentSheets() {
	// tones.css is a sheet of tokens too: the scales of the tones, and the one tone-custom synthesises.
	const names = (await readdir(styles)).filter((name) => name.endsWith('.css') && !['hues.css', 'palette.css', 'tokens.css', 'tones.css', 'fonts.css'].includes(name))
	return Promise.all(names.map(async (name) => [name, strip(await read(name))]))
}

test('component sheets and components have no colour, size, time or weight outside the tokens', async () => {
	const sheets = await componentSheets()
	assert.ok(sheets.length >= 7)
	const files = await readdir(components, { recursive: true })
	const meeko = files.filter((name) => name.endsWith('.meeko'))
	// The recipes of the theme, those of each component beside it, and the classes they share.
	const base = new URL('../src/app/theme/base/', import.meta.url)
	const editor = new URL('../src/editor/components/', import.meta.url)
	const recipes = [
		...(await Promise.all((await readdir(base)).filter((name) => name.endsWith('.ts')).map(async (name) => [`base/${name}`, await readFile(new URL(name, base), 'utf8')]))),
		...(await Promise.all(files.filter((name) => name.endsWith('theme.ts')).map(async (name) => [name, await readFile(new URL(name.replaceAll('\\', '/'), components), 'utf8')]))),
		...(await Promise.all((await readdir(editor, { recursive: true })).filter((name) => name.endsWith('theme.ts')).map(async (name) => [`editor/${name}`, await readFile(new URL(name.replaceAll('\\', '/'), editor), 'utf8')]))),
	]
	const sources = [...sheets, ...(await Promise.all(meeko.map(async (name) => [name, await readFile(new URL(name.replaceAll('\\', '/'), components), 'utf8')]))), ...recipes]
	for (const [name, css] of sources) {
		assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b(?![\w-])(?=[\s;,)])/, `${name}: a hex colour`)
		// A relative color (`oklch(from var(--…) …)`) derives from a token: only a literal one is a colour of its own.
		assert.doesNotMatch(css, /\brgba?\(|\bhsla?\(|\boklch\((?!from\b)/, `${name}: a colour function`)
		assert.doesNotMatch(css, /(?<![\w-])\d*\.?\d+(?:px|rem|em|ms|s)\b/, `${name}: a size or a duration`)
		assert.doesNotMatch(css, /\b(?:font-weight|line-height|opacity|letter-spacing):\s*[\d.]/, `${name}: a type or opacity value`)
	}
})

test('no state changes the weight of a text: a heavier label is wider, and the layout would move', async () => {
	const files = (await readdir(components, { recursive: true })).filter((name) => name.endsWith('theme.ts') || name.endsWith('.meeko'))
	// A variant that reads a state (`aria-*`, `data-*`, `has-*`, `[&[aria-current]]`, `checked`…), not a descendant (`[&_strong]`).
	const stateWeight = /(?:\b(?:aria|data|has|group|peer)-[^\s'"`]*|\[&\[[^\s'"`]*|\b(?:checked|open|active|hover|focus|focus-visible|focus-within|disabled|current)):font-(?:thin|light|regular|normal|medium|semibold|bold|extrabold|black|control)\b/
	for (const name of files) assert.doesNotMatch(await readFile(new URL(name.replaceAll('\\', '/'), components), 'utf8'), stateWeight, name)
})

test('what must differ from a surface does not rest on --ui-color-control, which ui.tokens.surface also sets', async () => {
	const { cardTheme } = await import('../dist/app/components/Card/theme.js')
	const { linkCardTheme } = await import('../dist/app/components/LinkCard/theme.js')
	const { tableTheme: table } = await import('../dist/app/components/Table/theme.js')
	assert.match(cardTheme({ variant: 'soft' }).base(), /(^| )bg-ui-control-hover( |$)/)
	assert.match(linkCardTheme().base(), /(^| )not-disabled:hover:bg-ui-control-hover( |$)/)
	assert.match(table().bodyRow(), /(^| )hover:bg-ui-hover( |$)/)
})

test('nothing mentions the removed --meeko-ui-* variables', async () => {
	for (const [name, css] of await componentSheets()) assert.doesNotMatch(css, /--meeko-ui-/, name)
	assert.doesNotMatch(paletteCss + tokensCss, /--meeko-ui-/)
	const source = await readFile(new URL('../src/app/utils/modal-dialog.ts', import.meta.url), 'utf8')
	assert.doesNotMatch(source, /--meeko-ui-/)
})

test('the frame of the page does not depend on how long the page is', async () => {
	assert.match(await read('base.css'), /:root \{[^}]*scrollbar-gutter: stable/, 'a short page and a long one keep the header in place')
	const { layoutDocsTheme: page } = await import('../dist/app/components/Layout/Docs/theme.js')
	const classes = page()
	for (const slot of ['sidebar', 'aside']) assert.match(classes[slot](), /\[scrollbar-gutter:stable\]/, `the ${slot} is as wide with a long navigation as with a short one`)
	const shadows = classes
		.skip()
		.split(' ')
		.filter((name) => /shadow/.test(name))
	assert.ok(shadows.length > 0 && shadows.every((name) => name.startsWith('focus-visible:')), 'the shadow of the hidden skip link would show above the header')
})

test('inline code reads as a chip, so that its padding is not taken for a space before the punctuation', async () => {
	assert.match(await read('prose.css'), /:not\(pre\) > code \{[^}]*background: var\(--ui-color-code-soft\)/)
	const [, inline] = /--ui-prose-code-padding: \S+ (\d*\.?\d+)em/.exec(tokensCss)
	assert.ok(Number(inline) <= 0.2, `${inline}em on each side`)
})

test('every --ui-* variable a component sheet reads is declared', async () => {
	const declared = new Set([...Object.keys(sources.light), ...Object.keys(sources.dark), ...Object.keys(derived), ...Object.keys(declarations(tokensCss)), ...Object.keys(declarations(await read('tones.css'))), ...Object.keys(declarations(await read('surfaces.css')))])
	// Hooks a consumer can set: they always go with a fallback in the sheets.
	const local = new Set(['--ui-button-color', '--ui-container-size', '--ui-container-padding', '--ui-container-max-width', '--ui-container-gutter', '--ui-link-card-padding', '--ui-modal-depth', '--ui-markdown-editor-height'])
	for (const [name, css] of await componentSheets()) {
		// A sheet may declare a token for its own rules (code.css: --ui-code-focus), as long as it declares it.
		const own = new Set(Object.keys(declarations(css)))
		for (const [, variable] of css.matchAll(/var\((--ui-[\w-]+)/g)) {
			assert.ok(declared.has(variable) || local.has(variable) || own.has(variable), `${name} reads ${variable}, which nothing declares`)
		}
	}
})

test('the base goes in a layer, so that any rule of the app wins', async () => {
	const css = await read('base.css')
	const stripped = strip(css).trim()
	// Tailwind's preflight layer (`base`) is declared before ui-base, so an app's reset stays below UI.
	assert.match(stripped, /^@layer base, ui-base;\s*@layer ui-base \{/)
	assert.match(stripped, /\}$/)
	for (const piece of ['color-scheme: dark', 'background: var(--ui-surface)', '::selection', ':focus-visible', 'var(--ui-font-sans)']) assert.ok(css.includes(piece), piece)
})

test("the entry of UI keeps Tailwind's order of layers and its hand-written rules under every utility", async () => {
	const css = strip(await read('main.css'))
	assert.match(css, /^\s*@layer theme, base, components, utilities;/, 'whatever the app imports first, the preflight stays under the components')
	assert.match(css, /@import '\.\/components\.css' layer\(components\);/)
	assert.doesNotMatch(css, /@import ['"]tailwindcss/, 'the app imports Tailwind once, before UI')
	// Published, the components are in dist/; in the workspace, in src/.
	for (const folder of ['../components', '../theme', '../../editor/components', '../../../dist/app/components', '../../../dist/app/theme', '../../../dist/editor/components']) assert.ok(css.includes(`@source '${folder}';`), folder)
})

test('the raw hues and their tones reach the CSS only through their own entry', async () => {
	const main = strip(await read('main.css'))
	const hues = strip(await read('hues.css'))
	// The tones are classes of the sheet, not utilities that Tailwind must find: nothing to scan.
	assert.doesNotMatch(main, /hues/)
	assert.doesNotMatch(hues, /@source/)
	assert.match(hues, /@layer components \{\s*\.tone-gray \{/)
	assert.doesNotMatch(await read('tones.css'), /\.tone-(?:gray|crimson)\b/)
	const { exports } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
	assert.equal(exports['.'].style, './src/app/styles/main.css')
	assert.deepEqual(Object.keys(exports['.']), ['types', 'style', 'default'], 'style goes before default, which matches any condition')
	assert.equal(exports['./hues'], './src/app/styles/hues.css')
})

/** Compiles a sheet of a consumer with the Tailwind of the package, resolving its imports, and builds the candidates. */
async function consumerCss(imports, candidates) {
	const require = createRequire(import.meta.url)
	const entries = {
		tailwindcss: require.resolve('tailwindcss/index.css'),
		'@meekojs/ui': fileURLToPath(new URL('main.css', styles)),
		'@meekojs/ui/hues': fileURLToPath(new URL('hues.css', styles)),
	}
	const loadStylesheet = async (id, base) => {
		const path = entries[id] ?? resolvePath(base, id)
		return { path, base: dirname(path), content: await readFile(path, 'utf8') }
	}
	const css = ['tailwindcss', ...imports].map((id) => `@import '${id}';`).join('\n')
	const compiler = await compile(css, { base: fileURLToPath(styles), loadStylesheet })
	return compiler.build(candidates)
}

/** The declarations of the rule of one class in compiled CSS. */
const rule = (css, name) => css.match(new RegExp(`\\.${name.replace(/[:()]/g, '\\\\$&')} \\{([^}]*)\\}`))?.[1].trim()

test("the consumer keeps Tailwind's default theme next to the one of UI", async () => {
	const css = await consumerCss(['@meekojs/ui'], ['bg-red-500', 'md:flex', 'max-w-7xl', 'text-white', 'bg-primary-9', 'text-control-md'])
	assert.equal(rule(css, 'bg-red-500'), 'background-color: var(--color-red-500);')
	assert.match(css, /--color-red-500: oklch\(/)
	assert.match(css, /@media \(width >= 48rem\) \{\s*\.md\\:flex \{\s*display: flex;/, 'the md: breakpoint of Tailwind')
	assert.ok(rule(css, 'max-w-7xl'))
	assert.ok(rule(css, 'text-white'))
	assert.equal(rule(css, 'bg-primary-9'), 'background-color: var(--ui-color-primary-9);')
})

test('the consumer has the alpha of a tone and the colors of the series of the chart as utilities', async () => {
	const css = await consumerCss(['@meekojs/ui'], ['bg-tone-a3', 'bg-tone-a8', 'bg-ui-chart-1', 'fill-ui-chart-3', 'stroke-ui-chart-8'])
	// The tint of the tone (its mix with the surface, tones.css) over transparent instead of the surface: the same color, translucent.
	assert.match(rule(css, 'bg-tone-a3'), /background-color: color-mix\(in oklab, oklch\(from var\(--ui-tone-9\) var\(--ui-tint-l, l\) calc\(c \* var\(--ui-tint-chroma\)\) h\) var\(--ui-mix-3\), transparent\);/)
	assert.ok(rule(css, 'bg-tone-a8'))
	assert.equal(rule(css, 'bg-ui-chart-1'), 'background-color: var(--ui-chart-1);')
	assert.equal(rule(css, 'fill-ui-chart-3'), 'fill: var(--ui-chart-3);')
	assert.equal(rule(css, 'stroke-ui-chart-8'), 'stroke: var(--ui-chart-8);')
})

test('a border without a color class is the border of its surface, not the color of the text', async () => {
	const css = strip(await read('base.css'))
	assert.match(css, /\*,\s*::before,\s*::after,\s*::backdrop \{\s*border-color: var\(--ui-border\);\s*\}/)
})

test('the consumer keeps the line height of each text-* size and the duration and easing of transition-* of Tailwind', async () => {
	const css = await consumerCss(['@meekojs/ui'], ['text-xs', 'text-sm', 'text-base', 'text-lg', 'text-6xl', 'text-control-sm', 'transition-colors', 'transition'])
	for (const size of ['xs', 'sm', 'lg', '6xl']) {
		assert.equal(rule(css, `text-${size}`), `font-size: var(--ui-font-size-${size});\n    line-height: var(--tw-leading, var(--text-${size}--line-height));`, `text-${size}`)
	}
	assert.equal(rule(css, 'text-base'), 'font-size: var(--ui-font-size-md);\n    line-height: var(--tw-leading, var(--text-base--line-height));')
	// The line heights of Tailwind's theme: a ratio to the size, which UI does not redefine.
	assert.match(css, /--text-xs--line-height: calc\(1 \/ 0\.75\);/)
	assert.match(css, /--text-sm--line-height: calc\(1\.25 \/ 0\.875\);/)
	assert.match(css, /--text-base--line-height: calc\(1\.5 \/ 1\);/)
	assert.match(css, /--text-6xl--line-height: 1;/)
	assert.equal(rule(css, 'text-control-sm'), 'font-size: var(--ui-control-font-size-sm);', 'a size of UI without a line height of Tailwind sets the size alone')
	for (const name of ['transition-colors', 'transition']) {
		assert.match(rule(css, name), /transition-timing-function: var\(--tw-ease, var\(--default-transition-timing-function\)\);/, name)
		assert.match(rule(css, name), /transition-duration: var\(--tw-duration, var\(--default-transition-duration\)\);/, name)
	}
	assert.match(css, /--default-transition-duration: 150ms;/)
	assert.match(css, /--default-transition-timing-function: cubic-bezier\(0\.4, 0, 0\.2, 1\);/)
})

/** Every list of classes of a recipe made with `defineTheme()`: its base or slots, each variant and each compound variant. */
function recipeClassLists(recipe) {
	const lists = []
	const add = (value, where) => {
		if (typeof value === 'string' || Array.isArray(value)) lists.push({ where, classes: [value].flat(Infinity).join(' ').split(/\s+/).filter(Boolean) })
		else if (value && typeof value === 'object') for (const [slot, classes] of Object.entries(value)) add(classes, `${where}.${slot}`)
	}
	add(recipe.base, 'base')
	add(recipe.slots, 'slots')
	for (const [name, values] of Object.entries(recipe.variants ?? {})) for (const [value, classes] of Object.entries(values)) add(classes, `variants.${name}.${value}`)
	for (const [index, compound] of (recipe.compoundVariants ?? []).entries()) add(compound.class ?? compound.className, `compoundVariants[${index}]`)
	return lists
}

/** The variants of a utility (`hover:`, `[&_a]:`…), without splitting inside brackets, and its name. */
function utility(name) {
	let depth = 0
	let end = 0
	for (let index = 0; index < name.length; index++) {
		const char = name[index]
		if (char === '[' || char === '(') depth++
		else if (char === ']' || char === ')') depth--
		else if (char === ':' && depth === 0) end = index + 1
	}
	return { prefix: name.slice(0, end), base: name.slice(end) }
}

test('a text-* or a transition-* of UI does not read the defaults of Tailwind', async () => {
	const theme = await import('../dist/app/theme/index.js')
	// The two choices are buttons: their line height is the leading-tight of the button.
	const exceptions = new Set(['localeSuggestionTheme slots.go', 'localeSuggestionTheme slots.stay'])
	const problems = []
	let checked = 0
	for (const [name, recipe] of Object.entries(theme)) {
		if (typeof recipe !== 'function' || !('variantKeys' in recipe)) continue
		for (const { where, classes } of recipeClassLists(recipe)) {
			if (exceptions.has(`${name} ${where}`)) continue
			const parsed = classes.map(utility)
			const has = (prefix, pattern) => parsed.some((other) => (other.prefix === prefix || other.prefix === '') && pattern.test(other.base))
			for (const { prefix, base } of parsed) {
				// A size of Tailwind with a line height of its own: it keeps the line height of its parent with /[inherit], or takes a leading-*.
				if (/^text-(?:xs|sm|base|lg|[2-6]?xl)$/.test(base)) {
					checked++
					if (!has(prefix, /^leading-/)) problems.push(`${name} ${where}: ${prefix}${base} without a leading-* or /[inherit]`)
				}
				if (/^transition(?:$|-(?!none$|discrete$|normal$))/.test(base)) {
					checked++
					if (!has(prefix, /^duration-/)) problems.push(`${name} ${where}: ${prefix}${base} without a duration-*`)
					if (!has(prefix, /^ease-/)) problems.push(`${name} ${where}: ${prefix}${base} without an ease-*`)
				}
			}
		}
	}
	assert.ok(checked > 30, `checked ${checked} utilities`)
	assert.deepEqual(problems, [])
})

test('the semantic scales, the alpha gray and the five control sizes are utilities of the main entry', async () => {
	const semantic = ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger']
	const candidates = [...semantic.flatMap((color) => [...steps.map((step) => `bg-${color}-${step}`), `text-${color}-contrast`]), ...steps.map((step) => `border-gray-a${step}`), ...['xs', 'sm', 'md', 'lg', 'xl'].map((size) => `text-control-${size}`)]
	const css = await consumerCss(['@meekojs/ui'], candidates)
	for (const color of semantic) {
		for (const step of steps) assert.equal(rule(css, `bg-${color}-${step}`), `background-color: var(--ui-color-${color}-${step});`)
		assert.equal(rule(css, `text-${color}-contrast`), `color: var(--ui-color-${color}-contrast);`)
	}
	for (const step of steps) assert.equal(rule(css, `border-gray-a${step}`), `border-color: var(--ui-color-gray-a${step});`)
	for (const size of ['xs', 'sm', 'lg', 'xl']) assert.equal(rule(css, `text-control-${size}`), `font-size: var(--ui-control-font-size-${size});`)
	for (const size of ['xs', 'sm', 'md', 'lg', 'xl']) for (const token of ['height', 'padding']) assert.ok(tokens.light[`--ui-control-${token}-${size}`], `--ui-control-${token}-${size}`)
	const coarse = tokensCss.slice(tokensCss.indexOf('@media (pointer: coarse)'))
	for (const size of ['xs', 'sm', 'md', 'lg', 'xl']) assert.match(coarse, new RegExp(`--ui-control-height-${size}: `), `a touch screen gets a taller ${size} control`)
})

test('the raw hues reach the CSS only through @meekojs/ui/hues', async () => {
	const candidates = ['bg-crimson-9', 'text-crimson-contrast', 'bg-gray-5', 'bg-sky-9']
	const main = await consumerCss(['@meekojs/ui'], candidates)
	for (const name of candidates) assert.equal(rule(main, name), undefined, name)
	assert.doesNotMatch(main, /--color-(?:crimson|sky)-|--color-gray-\d/)

	const css = await consumerCss(['@meekojs/ui', '@meekojs/ui/hues'], candidates)
	assert.equal(rule(css, 'bg-crimson-9'), 'background-color: var(--color-crimson-9);')
	assert.equal(rule(css, 'text-crimson-contrast'), 'color: var(--color-crimson-contrast);')
	assert.match(css, new RegExp(`--color-crimson-9: ${radix.crimson.crimson9};`))
	const dark = css.slice(css.indexOf(":root[data-theme='dark']"))
	assert.match(dark, new RegExp(`--color-crimson-9: ${radix.crimsonDark.crimson9};`))
})

test('the raw hues are the values of @radix-ui/colors', async () => {
	const hues = await read('hues.css')
	const { hueNames } = await import('@meekojs/ui/theme/hues')
	const light = declarations(hues.slice(hues.indexOf('@theme static {'), hues.indexOf("[data-theme='light'] {")))
	const nested = declarations(hues.slice(hues.indexOf("[data-theme='light'] {"), hues.indexOf(':root[')))
	const dark = declarations(hues.slice(hues.indexOf(":root[data-theme='dark'],\n[data-theme='dark'] {"), hues.indexOf('@layer components')))
	assert.deepEqual(nested, light, 'a light theme inside a dark one has the light hues')
	const darkText = { sky: 'slate', mint: 'sage', lime: 'olive', yellow: 'sand', amber: 'sand' }
	for (const hue of hueNames) {
		for (const step of steps) {
			assert.equal(light[`--color-${hue}-${step}`], radix[hue][`${hue}${step}`], `${hue}-${step}`)
			assert.equal(dark[`--color-${hue}-${step}`], radix[`${hue}Dark`][`${hue}${step}`], `dark ${hue}-${step}`)
		}
		// Dark text on the bright solids of Radix, white on the rest; the same in both themes.
		const text = darkText[hue] ? radix[darkText[hue]][`${darkText[hue]}12`] : WHITE
		assert.equal(light[`--color-${hue}-contrast`], text, `${hue}-contrast`)
		assert.equal(dark[`--color-${hue}-contrast`], text, `dark ${hue}-contrast`)
	}
	assert.equal(Object.keys(light).length, hueNames.length * 13)
	assert.equal(Object.keys(dark).length, hueNames.length * 13)
})

test('the alpha gray is declared in both themes: black over the light one and white over the dark one, translucent', () => {
	for (const step of steps) {
		assert.match(sources.light[`--ui-color-gray-a${step}`] ?? '', /^#000000[0-9a-f]{2}$/, `gray-a${step}`)
		assert.match(sources.dark[`--ui-color-gray-a${step}`] ?? '', /^#ffffff[0-9a-f]{2}$|^#00000000$/, `dark gray-a${step}`)
	}
})

test('the fonts and their licence ship with the package, and fonts.css names each one', async () => {
	const fonts = await readdir(new URL('fonts/', styles))
	assert.deepEqual(
		fonts.sort().map((name) => name.replace(/-[0-9a-f]{8}\.woff2$/, '.woff2')),
		['Geist-OFL.txt', ...['cyrillic-ext-wght', 'cyrillic-wght', 'latin-ext-wght', 'latin-wght', 'symbols2-wght', 'variable', 'vietnamese-wght'].flatMap((subset) => ['geist-mono', 'geist-sans'].map((family) => `${family}-${subset}.woff2`)).filter((name) => name !== 'geist-sans-symbols2-wght.woff2')].sort(),
	)
	const sheet = await read('fonts.css')
	for (const name of fonts.filter((file) => file.endsWith('.woff2'))) assert.ok(sheet.includes(`url('/_meeko-ui/fonts/${name}')`), name)
})

test('every script the full font covers keeps being served: the full file is the first face, with no unicode-range, and each subset keeps wght 100-900', async () => {
	const sheet = await read('fonts.css')
	for (const family of ['Geist Variable', 'Geist Mono Variable']) {
		const faces = [...sheet.matchAll(/@font-face \{[^}]*\}/g)].map(([face]) => face).filter((face) => face.includes(`font-family: '${family}'`))
		assert.ok(faces.length > 1, family)
		assert.match(faces[0], /-variable-[0-9a-f]{8}\.woff2/, 'the full file goes first, so that a subset wins where it covers')
		assert.doesNotMatch(faces[0], /unicode-range/)
		for (const face of faces) assert.match(face, /font-weight: 100 900;/)
		for (const face of faces.slice(1)) assert.match(face, /unicode-range: U\+/)
		assert.ok(
			faces.some((face) => /-cyrillic-wght-/.test(face)),
			`${family} keeps Cyrillic`,
		)
	}
})

test('the name of each font carries the hash of its content, which is what lets it be cached for a year', async () => {
	for (const name of (await readdir(new URL('fonts/', styles))).filter((file) => file.endsWith('.woff2'))) {
		const hash = createHash('sha256')
			.update(await readFile(new URL(`fonts/${name}`, styles)))
			.digest('hex')
			.slice(0, 8)
		assert.match(name, new RegExp(`-${hash}\\.woff2$`), 'rename the font with the new hash and update fonts.css and src/module.ts')
	}
})

test('Geist is the interface font and Geist Mono the monospaced one, each before the fonts of the system', async () => {
	const tokens = await read('tokens.css')
	assert.match(tokens, /--ui-font-sans: 'Geist Variable', Geist, system-ui,[^;]*, sans-serif;/)
	assert.match(tokens, /--ui-font-mono: 'Geist Mono Variable', 'Geist Mono', ui-monospace,[^;]*, monospace;/)
	assert.match(tokens, /--ui-font-display: var\(--ui-font-sans\);/, 'the display font follows the interface font')
})

test('a kbd and highlighted code look the same anywhere in an application', async () => {
	assert.match(await read('base.css'), /:where\(kbd\) \{[^}]*var\(--ui-border\)[^}]*var\(--ui-panel\)/)
	const code = await read('code.css')
	assert.match(code, /^\.shiki span \{\s*color: var\(--shiki-light\);/m)
	assert.match(code, /:root\[data-theme='dark'\] \.shiki span \{\s*color: var\(--shiki-dark\);/)
})

test('a plain link of an application reads the tokens, in the base layer so that any rule wins', async () => {
	const base = await read('base.css')
	assert.match(base, /:where\(a\) \{[^}]*color: var\(--ui-accent-11\);/)
	assert.match(base, /:where\(a\):hover \{[^}]*text-decoration-color: currentColor;/)
})

test('each new family of component tokens is declared and falls back to the global tokens', () => {
	const families = {
		'--ui-progress-': ['height', 'radius', 'track', 'color', 'indeterminate-width', 'duration'],
		'--ui-meter-': ['height', 'radius', 'track', 'optimum-color', 'suboptimum-color', 'even-less-good-color'],
		'--ui-file-': ['color', 'gap', 'button-height', 'button-padding', 'button-radius', 'button-bg', 'button-bg-hover', 'button-border', 'button-color'],
		'--ui-navigation-progress-': ['height', 'color', 'error-color', 'delay', 'duration'],
	}
	for (const [prefix, names] of Object.entries(families))
		for (const name of names) {
			const value = tokens.light[prefix + name]
			assert.ok(value, `${prefix + name} is declared`)
			// A color reads a token of use: the dark theme and ui.tokens change it without a rule of its own.
			if (/color|track|bg|border/.test(name)) assert.match(value, /^var\(--ui-color-[a-z-]+\)$/, `${prefix + name}: ${value}`)
		}
	assert.equal(tokens.light['--ui-navigation-progress-delay'], 'var(--ui-duration-fast)', 'a fast navigation never shows the bar')
})

test('native <progress>, <meter> and file inputs get the tokens at zero specificity, in the base layer', async () => {
	const base = strip(await read('base.css'))
	const selectors = [...base.matchAll(/^\s*([^{}@\n][^{}]*)\{/gm)].map(([, selector]) => selector.trim()).filter((selector) => !selector.startsWith('@') && /progress|meter|file/.test(selector))
	assert.ok(selectors.length >= 15, selectors.join('\n'))
	// Only :where() and the pseudo-elements of the element: any rule of the app wins.
	for (const selector of selectors) for (const part of selector.split(',')) assert.match(part.trim(), /^:where\([^)]*(?:\([^)]*\))?[^)]*\)(?:::[\w-]+)?$/, part)
	for (const piece of ['var(--ui-progress-track)', 'var(--ui-progress-color)', ':where(progress:indeterminate)', 'var(--ui-meter-optimum-color)', '::-webkit-meter-suboptimum-value', ':-moz-meter-sub-sub-optimum', '::file-selector-button', 'var(--ui-file-button-bg-hover)']) assert.ok(base.includes(piece), piece)
	assert.match(await read('base.css'), /prefers-reduced-motion: reduce\) \{[^]*:where\(progress:indeterminate\) \{[^}]*animation: none/)
})

test('the navigation progress bar shows only while the router navigates, after its delay, and respects reduced motion', async () => {
	const css = await read('navigation.css')
	// Without the module the sheet follows the router by itself; with it, the script moves the bar.
	assert.match(css, /:root\[data-navigating\]:not\(\[data-meeko-ui-navigation-progress\]\)::before \{[^}]*animation: ui-navigation-progress var\(--ui-navigation-progress-duration\) [^}]*var\(--ui-navigation-progress-delay\) forwards;/)
	// Each declaration on its own: Prettier orders the properties of a rule.
	assert.match(css, /:root::before \{[^}]*block-size: var\(--ui-navigation-progress-height\);/)
	assert.match(css, /:root::before \{[^}]*background-color: var\(--ui-navigation-progress-color\);/)
	assert.match(css, /\[data-meeko-ui-navigation-progress='loading'\]::before \{[^}]*var\(--ui-navigation-progress-delay\) forwards;/)
	assert.match(css, /\[data-meeko-ui-navigation-progress='error'\]::before \{[^}]*background-color: var\(--ui-navigation-progress-error-color\);/)
	// Invisible when idle: its base state is hidden, so the delay shows nothing.
	assert.match(css, /:root::before \{[^}]*opacity: var\(--ui-opacity-hidden\);/)
	assert.match(css, /prefers-reduced-motion: reduce\) \{[^]*animation-name: ui-navigation-progress-still;/)
	// In the sheet of the module, so every app with @meekojs/ui gets it.
	assert.match(await read('components.css'), /@import '\.\/navigation\.css';/)
})

/** The colors of the context that the page and every surface declare (surfaces.css). */
const contextual = ['surface', 'foreground', 'foreground-muted', 'foreground-subtle', 'placeholder', 'border', 'border-strong', 'control', 'control-hover', 'control-active', 'panel', 'hover', 'active', 'selected', 'focus', ...steps.map((step) => `accent-${step}`), 'accent-contrast', 'accent-contrast-hover'].map((name) => `--ui-${name}`)

/** The declarations of every top-level rule of a sheet whose list of selectors includes `selector`, merged in order. */
function rulesOf(css, selector) {
	const found = {}
	const topLevel = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(?:media|supports)[^{]+\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '')
	for (const [, selectors, body] of topLevel.matchAll(/(?:^|\n)\t?([^{}@\n][^{}]*?)\s*\{([^{}]*)\}/g)) {
		if (selectors.split(',').some((part) => part.trim() === selector)) Object.assign(found, declarations(body))
	}
	return found
}

test('the page and the neutral surfaces read the semantic tokens: a page without colored surfaces looks as before', async () => {
	const css = await read('surfaces.css')
	const page = rulesOf(css, ':root')
	for (const selector of ['[data-theme]', '.ui-surface-neutral', '.ui-surface-raised']) for (const name of contextual) assert.equal(rulesOf(css, selector)[name] !== undefined, true, `${selector} declares ${name}`)
	assert.deepEqual(Object.fromEntries(['--ui-surface', '--ui-foreground', '--ui-foreground-muted', '--ui-placeholder', '--ui-border', '--ui-border-strong', '--ui-control', '--ui-control-hover', '--ui-control-active', '--ui-hover', '--ui-focus', '--ui-accent-2', '--ui-accent-9', '--ui-accent-contrast'].map((name) => [name, page[name]])), {
		'--ui-surface': 'var(--ui-color-bg)',
		'--ui-foreground': 'var(--ui-color-text)',
		'--ui-foreground-muted': 'var(--ui-color-text-soft)',
		'--ui-placeholder': 'var(--ui-color-text-soft)',
		'--ui-border': 'var(--ui-color-border)',
		'--ui-border-strong': 'var(--ui-color-control-border)',
		'--ui-control': 'var(--ui-color-control)',
		'--ui-control-hover': 'var(--ui-color-control-hover)',
		'--ui-control-active': 'var(--ui-color-control-active)',
		'--ui-hover': 'var(--ui-color-control-hover)',
		'--ui-focus': 'var(--ui-color-ring)',
		'--ui-accent-2': 'var(--ui-color-primary-2)',
		'--ui-accent-9': 'var(--ui-color-primary-9)',
		'--ui-accent-contrast': 'var(--ui-color-primary-contrast)',
	})
	// The panel (a quote, a table header, a keycap) is the old fill of the page: the same color, now a token of the context.
	assert.equal(page['--ui-panel'], 'var(--ui-color-bg-subtle)')
	assert.equal(rulesOf(css, '.ui-surface-neutral')['--ui-surface'], 'var(--ui-color-surface)')
	assert.equal(rulesOf(css, '.ui-surface-raised')['--ui-surface'], 'var(--ui-color-surface-raised)')
	// The focus indicator is the solid color of the focus (3:1) and a halo of it at 25 %, and the autofill tint keeps
	// the value of the old token of :root, now on every context.
	assert.equal(page['--ui-focus-ring'], 'var(--ui-focus-ring-width) solid var(--ui-focus)')
	assert.equal(page['--ui-focus-halo-color'], 'color-mix(in oklab, var(--ui-focus) 25%, transparent)')
	assert.equal(page['--ui-focus-halo'], '0 0 0 var(--ui-focus-halo-spread) var(--ui-focus-halo-color)')
	assert.equal(page['--ui-autofill'], 'var(--ui-accent-2)')
	assert.equal(page['--ui-invalid'], 'var(--ui-color-danger)', 'an invalid control is danger on the page')
	assert.match(tokensCss, /--ui-focus-ring-width: 2px;/)
	assert.doesNotMatch(tokensCss, /--ui-color-autofill:/, 'the autofill tint is the one of the context')
	assert.doesNotMatch(tokensCss, /--ui-focus-ring-color:|--ui-focus-ring:|--ui-focus-halo-color:|--ui-focus-halo:|--ui-option-active-ring:/, 'they would freeze at :root inside a colored surface')
})

test('every surface declares again the whole context, and what derives from it, for what is inside it', async () => {
	const css = await read('surfaces.css')
	const derived = ['--ui-autofill', '--ui-focus-ring', '--ui-focus-halo-color', '--ui-focus-halo', '--ui-option-active-ring', '--ui-invalid']
	for (const selector of [':root', '[data-theme]', '.ui-surface', '.ui-surface-solid', '.ui-surface-soft', '.ui-surface-subtle', '.ui-surface-neutral', '.ui-surface-raised', '.ui-context-solid', '.ui-context-soft', '.ui-context-subtle']) {
		const declared = rulesOf(css, selector)
		for (const name of [...contextual, ...derived]) assert.ok(declared[name], `${selector} declares ${name}`)
	}
	// The context of a colored root is declared inside it with the same declarations as its family, which a ui-paint-*
	// class does not: it only paints the root with its tone, so that `tone-auto` there reads the accent of the parent.
	for (const family of ['solid', 'soft', 'subtle']) {
		assert.deepEqual(rulesOf(css, `.ui-context-${family}`), rulesOf(css, `.ui-surface-${family}`), `ui-context-${family} is the context of ui-surface-${family}`)
		assert.deepEqual(rulesOf(css, `.ui-paint-${family}`), {}, `ui-paint-${family} declares no token`)
	}
	for (const [family, background, text] of [
		['solid', 9, 'contrast'],
		['soft', 3, 12],
		['subtle', 2, 12],
	]) {
		assert.match(css, new RegExp(`\\n\\.ui-paint-${family} \\{\\s*background-color: var\\(--ui-tone-${background}\\);\\s*color: var\\(--ui-tone-${text}\\);\\s*\\}`), `ui-paint-${family} paints with its tone`)
	}
	// A solid inverts its accent: color="auto" is the contrast color, written on with the solid.
	const solid = rulesOf(css, '.ui-surface-solid')
	assert.equal(solid['--ui-surface'], 'var(--ui-tone-9)')
	assert.equal(solid['--ui-foreground'], 'var(--ui-tone-contrast)')
	assert.equal(solid['--ui-accent-9'], 'var(--ui-tone-contrast)')
	assert.equal(solid['--ui-accent-contrast'], 'var(--ui-tone-9)')
	assert.equal(solid['--ui-focus'], 'var(--ui-tone-contrast)')
	// A solid and its contrast are a pair of about 4.6:1 at worst: its secondary text is the text itself.
	assert.equal(solid['--ui-foreground-muted'], 'var(--ui-tone-contrast)')
	// Its fills mix the shade, which without relative color is the contrast and with it moves away from the text.
	assert.equal(solid['--ui-surface-shade'], 'var(--ui-tone-contrast)')
	for (const name of ['--ui-control', '--ui-control-hover', '--ui-hover', '--ui-accent-2', '--ui-accent-3', '--ui-accent-4']) assert.match(solid[name], /^color-mix\(in oklab, var\(--ui-surface-shade\) \d+%, var\(--ui-tone-9\)\)$/, name)
	assert.match(css, /@supports \(color: oklch\(from red l c h\)\) \{\s*\.ui-surface-solid,\s*\.ui-surface,\s*\.ui-context-solid \{\s*--ui-surface-side: oklch\(from color-mix\(in oklab, var\(--ui-tone-9\) 50%, oklch\(from var\(--ui-tone-contrast\) calc\(1 - l\) 0 0\)\)/)
	assert.deepEqual(rulesOf(css, '.ui-surface'), { ...solid, ...rulesOf(css, '.ui-surface'), '--ui-surface': solid['--ui-surface'] }, 'the custom surface is a solid one')
	// A soft one keeps the scale of its tone as its accent, moved off the steps of its background.
	const soft = rulesOf(css, '.ui-surface-soft')
	assert.equal(soft['--ui-surface'], 'var(--ui-tone-3)')
	// The fill of a checked control goes a little towards step 12, to reach 3:1 on step 3 in the dark scales, and the
	// text of the accent a third of the way, to reach 4.5:1 on the fills above step 3.
	assert.equal(soft['--ui-accent-9'], 'color-mix(in oklab, var(--ui-tone-9) 96%, var(--ui-tone-12))')
	assert.equal(rulesOf(css, '.ui-surface-subtle')['--ui-accent-9'], 'var(--ui-tone-9)')
	assert.equal(soft['--ui-accent-11'], 'color-mix(in oklab, var(--ui-tone-11) 65%, var(--ui-tone-12))')
	// A text with a meaning is a semantic tone, which mixes with the context of the surface: no token of its own.
	assert.doesNotMatch(css, /--ui-status-text|--ui-adapt/)
	// An invalid control: danger mixed towards the text of the surface, so that on a red solid it is a lighter or a darker
	// red (20 % of danger on a solid, 65 % on a soft or subtle surface, whose text is far from it).
	assert.equal(solid['--ui-invalid'], 'color-mix(in oklab, var(--ui-color-danger-9) 20%, var(--ui-foreground))')
	assert.equal(soft['--ui-invalid'], 'color-mix(in oklab, var(--ui-color-danger-9) 65%, var(--ui-foreground))')
	assert.equal(rulesOf(css, '.ui-surface-subtle')['--ui-invalid'], soft['--ui-invalid'])
	assert.notEqual(soft['--ui-accent-3'], soft['--ui-surface'])
	assert.equal(rulesOf(css, '.ui-surface-subtle')['--ui-surface'], 'var(--ui-tone-2)')
	// The panel is never the surface itself, so that a quote or a keycap shows on every one of them.
	for (const selector of ['.ui-surface-neutral', '.ui-surface-raised', '.ui-surface-solid', '.ui-surface-soft', '.ui-surface-subtle', '.ui-surface']) assert.notEqual(rulesOf(css, selector)['--ui-panel'], rulesOf(css, selector)['--ui-surface'], `${selector}: the panel differs from the surface`)
	assert.match(rulesOf(css, '.ui-surface-solid')['--ui-panel'], /^color-mix\(in oklab, var\(--ui-surface-shade\) \d+%, var\(--ui-tone-9\)\)$/)
	// The accent of the native controls and the caret follow the nearest surface too, so they go on every one.
	const native = css.match(/:root,\n\[data-theme\],\n\.ui-surface,\n[^{]*\{[^}]*accent-color: var\(--ui-accent-9\);[^}]*caret-color: var\(--ui-accent-11\);/)
	assert.ok(native && ['.ui-surface-solid', '.ui-surface-soft', '.ui-surface-subtle', '.ui-surface-neutral', '.ui-surface-raised'].every((selector) => native[0].includes(`${selector},\n`) || native[0].includes(`${selector} {`)), 'every context sets accent-color and caret-color')
	assert.doesNotMatch(await read('base.css'), /accent-color|caret-color/, 'not only on :root: they would freeze there')
	// A theme inside another is painted, so that the island is seen; the root one is the page.
	assert.match(css, /\n\[data-theme\]:not\(:root\) \{\s*background-color: var\(--ui-surface\);\s*color: var\(--ui-foreground\);/)
	// Every surface paints itself; more contrast turns the separators strong (the line of the focus already reaches 3:1).
	assert.match(css, /\.ui-surface-raised \{\s*background-color: var\(--ui-surface\);\s*color: var\(--ui-foreground\);/)
	assert.match(css, /@media \(prefers-contrast: more\) \{[^]*\.ui-context-subtle \{\s*--ui-border: var\(--ui-border-strong\);\s*\}/)
	assert.match(await read('main.css'), /@import '\.\/tones\.css' layer\(components\);\n@import '\.\/surfaces\.css' layer\(components\);/)
})

test('the panel is a token of the context that the keycaps, the quote and the table header read', async () => {
	assert.match(await read('theme.css'), /--color-ui-panel: var\(--ui-panel\);/)
	assert.match(await read('base.css'), /:where\(kbd\) \{[^}]*background: var\(--ui-panel\);/)
	const prose = await read('prose.css')
	assert.match(prose, /:scope blockquote \{[^}]*background: var\(--ui-panel\);/)
	assert.match(prose, /:scope th \{[^}]*background: var\(--ui-panel\);/)
	const palette = await readFile(new URL('../src/app/components/CommandPalette/theme.ts', import.meta.url), 'utf8')
	assert.match(palette, /\[&_kbd\]:bg-ui-panel/)
	assert.doesNotMatch(palette, /color-mix/, 'no approximation of the panel')
})

test('theme.css exposes the 12 steps of the accent as colors of Tailwind, like those of a tone', async () => {
	const css = await read('theme.css')
	for (const step of steps) assert.match(css, new RegExp(`--color-ui-accent-${step}: var\\(--ui-accent-${step}\\);`), `--color-ui-accent-${step}`)
})

test('theme.css keeps no color that duplicates one of the context: the page and the surfaces read --ui-*', async () => {
	const css = await read('theme.css')
	for (const name of ['bg', 'bg-subtle', 'surface', 'surface-raised', 'control', 'control-hover', 'control-active', 'border', 'border-strong', 'control-border', 'text', 'text-soft', 'ring', 'selection', 'autofill', 'primary-soft', 'primary-soft-hover', 'primary-border', 'primary-text', 'primary-hover', 'primary-active', ...['info', 'success', 'warning', 'danger'].flatMap((color) => ['hover', 'soft', 'border', 'text'].map((suffix) => `${color}-${suffix}`))]) assert.doesNotMatch(css, new RegExp(`--color-${name}:`), `--color-${name}`)
	// The scales and the colors of the states, which an app uses, stay.
	for (const name of ['primary', 'primary-9', 'danger', 'danger-11', 'overlay', 'tone-9', 'ui-foreground']) assert.match(css, new RegExp(`--color-${name}:`), `--color-${name}`)
})

test('a tone is its source, and one generic rule derives its scale from the background and the text of its context', async () => {
	const css = await read('tones.css')
	// The rules of a tone on its own surface list their selectors inside :is(), which a split by commas would take apart.
	const flat = css.replace(/\n[^\n{]*:is\([^{]*\{[^}]*\}/g, '')
	const colors = ['primary', 'secondary', 'success', 'info', 'warning', 'danger']
	// A color class only fixes its source: its steps are not written per color.
	for (const color of colors) assert.deepEqual(rulesOf(flat, `.tone-${color}`)['--ui-tone-source'], `var(--ui-color-${color}-9)`, `.tone-${color} fixes its source`)
	assert.equal(css.match(/--ui-tone-source:/g).length, colors.length + 1, 'the six colors and the custom surface')
	assert.equal(rulesOf(flat, '.ui-surface')['--ui-tone-source'], 'var(--ui-surface-source)')
	// The generic rule is the same for the six colors, the custom tone and the custom surface.
	const generic = rulesOf(flat, '.tone-primary')
	for (const selector of [...colors.map((color) => `.tone-${color}`), '.tone-custom', '.ui-surface']) {
		const rule = rulesOf(flat, selector)
		for (const step of steps) assert.equal(rule[`--ui-tone-${step}`], generic[`--ui-tone-${step}`], `${selector} derives step ${step} as the others`)
		for (const name of ['--ui-tone-contrast', '--ui-tone-contrast-hover']) assert.equal(rule[name], generic[name], `${selector} ${name}`)
	}
	// The fills and the borders (1-8) mix step 9 of the tone into the background of its context, and the text (11, 12) is
	// the source at a fixed lightness: or they are what the surface around gives them (--ui-tone-on-N, surfaces.css).
	for (const step of steps.slice(0, 8)) assert.equal(generic[`--ui-tone-${step}`], `var(--ui-tone-on-${step}, oklch(from color-mix(in oklch, oklch(from var(--ui-tone-9) var(--ui-tint-l, l) c h) var(--ui-mix-${step}), var(--ui-surface)) l calc(c * var(--ui-tint-chroma)) h))`, `step ${step}`)
	for (const step of [11, 12]) assert.equal(generic[`--ui-tone-${step}`], `var(--ui-tone-on-${step}, oklch(from var(--ui-tone-9) var(--ui-text-l-${step}) min(c, var(--ui-text-c-${step}, 1)) h))`, `step ${step}`)
	// The solid is the source, moved towards the text of the context where a surface asks for it (--ui-solid-9); the hover
	// moves away from the text of the solid; the text of the solid is contrast-color().
	assert.equal(generic['--ui-tone-9'], 'color-mix(in oklab, var(--ui-tone-source, var(--ui-color-primary-9)) var(--ui-solid-9, 100%), var(--ui-foreground))')
	assert.equal(generic['--ui-tone-10'], 'color-mix(in oklab, var(--ui-tone-9) var(--ui-mix-10), oklch(from var(--ui-tone-contrast) calc(1 - l) 0 0))')
	assert.equal(generic['--ui-tone-contrast'], 'contrast-color(var(--ui-tone-9))')
	assert.equal(generic['--ui-tone-contrast-hover'], 'var(--ui-tone-contrast)')
	// On its own surface, or painting one, a tone has the palette of the page: it cannot mix with what it declares itself.
	const own = /\n:is\(\.tone-primary[^{]*\):is\(\.ui-surface, \.ui-surface-solid, \.ui-surface-soft, \.ui-surface-subtle, \.ui-paint-solid, \.ui-paint-soft, \.ui-paint-subtle\) \{([^}]*)\}/.exec(css)
	assert.ok(own, 'the rule of a tone on its own surface')
	const page = declarations(own[1])
	assert.equal(page['--ui-tone-9'], 'var(--ui-tone-source, var(--ui-color-primary-9))')
	for (const step of steps.slice(0, 8)) assert.equal(page[`--ui-tone-${step}`], `oklch(from color-mix(in oklch, oklch(from var(--ui-tone-9) var(--ui-tint-l, l) c h) var(--ui-mix-${step}), var(--ui-color-surface-1)) l calc(c * var(--ui-tint-chroma)) h)`, `page step ${step}`)
	for (const step of [11, 12]) assert.equal(page[`--ui-tone-${step}`], `oklch(from var(--ui-tone-9) var(--ui-text-l-${step}) min(c, var(--ui-text-c-${step}, 1)) h)`, `page step ${step}`)
	// Neutral is the context: the fields, borders and texts of its surface, and the neutral scale on its own surface.
	const neutral = rulesOf(flat, '.tone-neutral')
	assert.deepEqual(
		steps.filter((step) => step !== 10).map((step) => neutral[`--ui-tone-${step}`]),
		['var(--ui-surface)', 'var(--ui-panel)', 'var(--ui-control)', 'var(--ui-control-hover)', 'var(--ui-control-active)', 'var(--ui-border)', 'color-mix(in oklab, var(--ui-border) 50%, var(--ui-border-strong))', 'var(--ui-border-strong)', 'color-mix(in oklab, var(--ui-foreground) var(--ui-mix-neutral-9), var(--ui-surface))', 'var(--ui-foreground-muted)', 'var(--ui-foreground)'],
	)
	assert.equal(neutral['--ui-tone-contrast'], 'contrast-color(var(--ui-tone-9))')
	const neutralOwn = declarations(/\n\.tone-neutral:is\(\.ui-surface, [^{]*\{([^}]*)\}/.exec(css)[1])
	for (const step of steps.filter((step) => step !== 10)) assert.equal(neutralOwn[`--ui-tone-${step}`], `var(--ui-color-neutral-${step})`, `neutral step ${step} on its own surface`)
	const auto = rulesOf(flat, '.tone-auto')
	for (const step of steps) assert.equal(auto[`--ui-tone-${step}`], `var(--ui-accent-${step})`)
	assert.equal(auto['--ui-tone-contrast'], 'var(--ui-accent-contrast)')
	assert.doesNotMatch(css, /--ui-adapt|@supports|--ui-tone-luminance|\.tone-(?:gray|crimson)\b/, 'no adapted color, no fallback by luminance')
	// What a colored surface gives to the tones inside it (--ui-tone-on-N) is its own context; the page and the neutral
	// surfaces give nothing, so a tone there is the palette.
	const surfaces = await read('surfaces.css')
	const given = { 1: 'surface', 2: 'panel', 3: 'control', 4: 'control-hover', 5: 'control-active', 6: 'border', 7: 'border-strong', 8: 'border-strong', 11: 'foreground', 12: 'foreground' }
	for (const selector of ['.ui-surface', '.ui-surface-solid', '.ui-surface-soft', '.ui-surface-subtle', '.ui-context-solid', '.ui-context-soft', '.ui-context-subtle']) for (const [step, token] of Object.entries(given)) assert.equal(rulesOf(surfaces, selector)[`--ui-tone-on-${step}`], `var(--ui-${token})`, `${selector} gives step ${step}`)
	for (const selector of [':root', '[data-theme]', '.ui-surface-neutral', '.ui-surface-raised']) {
		for (const step of Object.keys(given)) assert.equal(rulesOf(surfaces, selector)[`--ui-tone-on-${step}`], 'initial', `${selector} gives nothing at step ${step}`)
		assert.equal(rulesOf(surfaces, selector)['--ui-solid-9'], 'initial')
	}
	// A solid surface moves the solid of another color most of the way to its text: its edge stands out from the surface.
	for (const selector of ['.ui-surface', '.ui-surface-solid', '.ui-context-solid']) assert.equal(rulesOf(surfaces, selector)['--ui-solid-9'], '33%', selector)
	for (const selector of ['.ui-surface-soft', '.ui-surface-subtle', '.ui-context-soft', '.ui-context-subtle']) assert.equal(rulesOf(surfaces, selector)['--ui-solid-9'], 'initial', selector)
})

test('a theme works inside the other: the palettes and the tokens also go on any element with data-theme', async () => {
	assert.match(paletteCss, /^:root,\n\[data-theme='light'\] \{/m)
	assert.match(paletteCss, /^:root\[data-theme='dark'\],\n\[data-theme='dark'\] \{/m)
	assert.match(tokensCss, /^:root,\n\[data-theme\] \{/m)
	assert.match(tokensCss, /^:root\[data-theme='dark'\],\n\[data-theme='dark'\] \{/m)
	assert.match(tokensCss, /\[data-theme='dark'\]:not\(:root\) \{\s*color-scheme: dark;/)
	const hues = await read('hues.css')
	assert.match(hues, /^\[data-theme='light'\] \{/m)
	assert.match(hues, /^:root\[data-theme='dark'\],\n\[data-theme='dark'\] \{/m)
})
