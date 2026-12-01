import * as radix from '@radix-ui/colors'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve as resolvePath } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { compile } from 'tailwindcss'

import { readComponent } from './helpers/ui-source.mjs'

const styles = new URL('../src/app/styles/', import.meta.url)
const components = new URL('../src/app/components/', import.meta.url)
const read = (name) => readFile(new URL(name, styles), 'utf8')

const scales = ['primary', 'surface', 'info', 'success', 'warning', 'danger', 'cyan', 'orange', 'pink']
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

const channel = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
const linear = (hex) => [1, 3, 5].map((start) => channel(parseInt(hex.slice(start, start + 2), 16) / 255))

/** WCAG relative luminance. */
function luminance(hex) {
	const [red, green, blue] = linear(hex)
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** WCAG contrast ratio. */
function contrast(first, second) {
	const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a)
	return (high + 0.05) / (low + 0.05)
}

/** OKLCH lightness, chroma and hue in degrees. */
function oklch(hex) {
	const [red, green, blue] = linear(hex)
	const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
	const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
	const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
	const a = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short
	const b = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short
	return { lightness: 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short, chroma: Math.hypot(a, b), hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }
}

/** The rule of the tokens: white when it reaches 4.5:1, black otherwise. */
const expectedContrast = (solid) => (contrast(WHITE, solid) >= 4.5 ? WHITE : BLACK)

const paletteCss = await read('palette.css')
const tokensCss = await read('tokens.css')
const palette = { light: declarations(block(paletteCss, ':root')), dark: declarations(block(paletteCss, ":root[data-theme='dark']")) }
const tokens = { light: declarations(block(tokensCss, ':root')), dark: declarations(block(tokensCss, ":root[data-theme='dark']")) }
const color = (theme, scale, step) => palette[theme][`--ui-color-${scale}-${step}`]
const primary = (step) => color('dark', 'primary', step)

test('the rules of the prose scope are written from :scope: a class would be read as a nested prose', async () => {
	const prose = await read('prose.css')
	const scope = prose.slice(prose.indexOf('@scope ('))
	assert.ok(scope.includes(':scope h2'))
	assert.ok(!scope.includes('.meeko-ui-prose', scope.indexOf('{')))
})

test('form control borders reach 3:1 against every background and control state they sit on', () => {
	for (const theme of ['light', 'dark']) {
		const step = (tokens[theme]['--ui-color-control-border'] ?? tokens.light['--ui-color-control-border']).match(/surface-(\d+)/)[1]
		for (const background of [1, 2, 3, 4]) {
			const ratio = contrast(color(theme, 'surface', step), color(theme, 'surface', background))
			assert.ok(ratio >= 3, `${theme}: control border on surface ${background} is ${ratio.toFixed(2)}:1`)
		}
	}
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
	// <UIInput>, <UITextarea> and, through `inputControlTheme`, the trigger of <UISelect> and <UICombobox>. Whatever
	// the pair of variant and color of a field, its border is the one of the controls (tests/input-theme.test.mjs).
	const input = await recipe('input')
	assert.match(input, /border-solid border-ui-border-strong /)
	assert.match(input, /!name\.startsWith\('border-'\)/, 'the pairs of the catalog lose their borders')
	assert.match(await recipe('textarea'), /fieldLook/)
	for (const name of ['Select', 'Combobox']) {
		const source = await component(name)
		assert.match(source, /import \{ inputControlTheme \} from '\.\.\/Input\/theme'/, name)
		assert.match(source, /const triggerClass = computed\(\(\) => inputControlTheme\(/, name)
	}
	// A neutral outline button (theme/base/button), and through it the one of <UIIconButton>.
	assert.match(await recipe('button'), /controlBorder = \{ variant: 'outline', color: 'neutral', class: 'border-ui-border-strong /)
	// The box of a checkbox or a radio, the track of a switch and the frame of a segmented group.
	assert.match(await recipe('checkbox'), /const choiceBoxBorder = '[^']*border-solid border-ui-border-strong /)
	assert.match(await recipe('switch'), /'border-\(length:--ui-border-width\) border-solid border-ui-border-strong checked:border-ui-accent aria-\[invalid=true\]:border-ui-invalid'/)
	assert.match(await recipe('radio-group'), /const segmentTrack = '[^']*border-solid border-ui-border-strong /)
	// The track of a slider, in WebKit and Blink and in Firefox.
	const slider = await recipe('slider')
	assert.match(slider, /\[&::-webkit-slider-runnable-track\]:\[background:[^\]]*var\(--ui-border-strong\)/)
	assert.match(slider, /\[&::-moz-range-track\]:bg-ui-border-strong/)
})

/** The value of a token that points to a step, in a theme: `--ui-color-text` becomes a hex. */
function resolve(theme, name) {
	const value = tokens[theme][name] ?? tokens.light[name]
	const step = value?.match(/^var\((--ui-color-[a-z]+-\d+)\)$/)?.[1]
	assert.ok(step, `${name} does not point to a step: ${value}`)
	return palette[theme][step]
}

test('the palette has twelve steps per scale in both themes, with pure white and pure black backgrounds', () => {
	for (const theme of ['light', 'dark']) for (const scale of scales) for (const step of steps) assert.match(color(theme, scale, step) ?? '', /^#[0-9a-f]{6}$/, `${theme} ${scale}-${step}`)
	assert.equal(color('light', 'surface', 1), WHITE)
	assert.equal(color('dark', 'surface', 1), BLACK)
	assert.equal(color('light', 'primary', 9), '#673cdd')
})

test('the dark primary scale is the violet of the light one, not the blue it replaced', () => {
	const { hue } = oklch(color('light', 'primary', 9))
	for (const step of steps) assert.ok(Math.abs(oklch(primary(step)).hue - hue) < 6, `step ${step} has hue ${oklch(primary(step)).hue.toFixed(1)}, not ${hue.toFixed(1)}`)
})

test('the dark primary scale gets lighter at every step, in OKLCH and in luminance', () => {
	for (const step of steps.slice(1)) {
		assert.ok(oklch(primary(step)).lightness > oklch(primary(step - 1)).lightness, `OKLCH lightness of step ${step}`)
		assert.ok(luminance(primary(step)) > luminance(primary(step - 1)), `luminance of step ${step}`)
	}
})

test('dark primary steps 1 to 6 keep the lightness pattern of the other dark scales', () => {
	const others = scales.filter((scale) => !['primary', 'surface'].includes(scale))
	for (const step of steps.slice(0, 6)) {
		const average = others.reduce((sum, scale) => sum + oklch(color('dark', scale, step)).lightness, 0) / others.length
		assert.ok(Math.abs(oklch(primary(step)).lightness - average) < 0.03, `step ${step}`)
	}
})

test('dark primary step 9 is electric: more chroma than any step around it and than the light solid', () => {
	const solid = oklch(primary(9)).chroma
	for (const step of steps.filter((value) => value !== 9)) assert.ok(solid > oklch(primary(step)).chroma, `step ${step}`)
	assert.ok(solid > oklch(color('light', 'primary', 9)).chroma)
})

test('dark primary reaches the contrast each step promises', () => {
	assert.ok(contrast(WHITE, primary(9)) >= 4.5, 'white on step 9')
	assert.ok(contrast(WHITE, primary(10)) >= 4.5, 'white on step 10, its hover')
	assert.ok(contrast(primary(11), color('dark', 'surface', 1)) >= 4.5, 'step 11 on surface-1')
	assert.ok(contrast(primary(12), color('dark', 'surface', 1)) >= 7, 'step 12 on surface-1')
})

test('each official scale reaches 5:1 on its solid and on hover in both themes', () => {
	for (const theme of ['light', 'dark'])
		// The contrast pairs of cyan and orange are the ones of their tones (hues.css), not tokens of this sheet.
		for (const scale of scales.filter((scale) => !['cyan', 'orange'].includes(scale))) {
			for (const [suffix, step] of [
				['contrast', 9],
				['contrast-hover', 10],
			]) {
				const solid = color(theme, scale, step)
				const declared = tokens[theme][`--ui-color-${scale}-${suffix}`]
				assert.equal(declared, expectedContrast(solid), `${theme} ${scale}-${suffix} on ${solid}`)
				assert.ok(contrast(declared, solid) >= 5, `${theme} ${scale}-${suffix}: ${contrast(declared, solid).toFixed(2)}`)
			}
		}
})

test('appearance text stays readable on the official palettes and their interactive backgrounds', () => {
	for (const theme of ['light', 'dark']) {
		const surfaces = [1, 2, 3, 4, 5].map((step) => color(theme, 'surface', step))
		for (const scale of scales) {
			const text = color(theme, scale, 12)
			const backgrounds = [...surfaces, ...[2, 3, 4, 5].map((step) => color(theme, scale, step))]
			for (const background of backgrounds) {
				const ratio = contrast(text, background)
				assert.ok(ratio >= 4.5, `${theme} ${scale} text on ${background}: ${ratio.toFixed(2)}:1`)
			}
		}

		const border = resolve(theme, '--ui-color-control-border')
		const focus = resolve(theme, '--ui-color-ring')
		for (const scale of ['surface', 'primary', 'success', 'danger']) {
			for (const step of [2, 3, 4]) {
				const background = color(theme, scale, step)
				assert.ok(contrast(border, background) >= 3, `${theme} input border on ${scale}-${step}`)
				assert.ok(contrast(focus, background) >= 3, `${theme} input focus on ${scale}-${step}`)
			}
		}
	}
})

test('text, soft text and focus tokens stay readable on every background', () => {
	for (const theme of ['light', 'dark']) {
		const backgrounds = ['--ui-color-bg', '--ui-color-surface', '--ui-color-surface-raised', '--ui-color-control', '--ui-color-control-hover', '--ui-color-control-active'].map((name) => resolve(theme, name))
		for (const background of backgrounds) {
			assert.ok(contrast(resolve(theme, '--ui-color-text'), background) >= 7, `${theme} text on ${background}`)
			assert.ok(contrast(resolve(theme, '--ui-color-text-soft'), background) >= 4.5, `${theme} soft text on ${background}`)
			assert.ok(contrast(resolve(theme, '--ui-color-ring'), background) >= 3, `${theme} focus on ${background}`)
		}
		for (const scale of ['primary', 'info', 'success', 'warning', 'danger']) {
			const soft = resolve(theme, `--ui-color-${scale}-soft`)
			const text = resolve(theme, `--ui-color-${scale}-text`)
			assert.ok(contrast(text, soft) >= 4.5, `${theme} ${scale} text on its soft background: ${contrast(text, soft).toFixed(2)}`)
			assert.ok(contrast(text, resolve(theme, '--ui-color-bg')) >= 4.5, `${theme} ${scale} text on the page`)
		}
	}
})

/** Comments, the prelude of a media query and the sheet's `@font-face` source are not values of a component. */
// A media query, a Tailwind breakpoint and a size of a container query (theme.css) take no var(): their lengths are the only raw ones.
const strip = (css) =>
	css
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/@media[^{]+\{/g, '{')
		.replace(/--breakpoint-[\w-]+:[^;]+;/g, '')
		.replace(/--container-(?:card|stat)-narrow:[^;]+;/g, '')

async function componentSheets() {
	// tones.css is a sheet of tokens too: the scales of the tones, and the one tone-custom synthesises.
	const names = (await readdir(styles)).filter((name) => name.endsWith('.css') && !['hues.css', 'palette.css', 'tokens.css', 'tones.css', 'fonts.css', 'adapted.css'].includes(name))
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
	const { pageTheme: page } = await import('../dist/app/components/Page/theme.js')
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

test('code text contrasts with its background in both themes', () => {
	for (const theme of ['light', 'dark']) {
		const text = color(theme, 'cyan', 12)
		for (const step of [2, 3]) {
			const ratio = contrast(text, color(theme, 'cyan', step))
			assert.ok(ratio >= 4.5, `${theme} code on cyan-${step}: ${ratio.toFixed(2)}:1`)
		}
	}
})

test('every --ui-* variable a component sheet reads is declared', async () => {
	const declared = new Set([...Object.keys(palette.light), ...Object.keys(palette.dark), ...Object.keys(declarations(tokensCss)), ...Object.keys(declarations(await read('tones.css'))), ...Object.keys(declarations(await read('surfaces.css'))), ...Object.keys(declarations(await read('adapted.css')))])
	// Hooks a consumer can set: they always go with a fallback in the sheets.
	const local = new Set(['--ui-button-color', '--ui-container-size', '--ui-container-padding', '--ui-container-max-width', '--ui-container-gutter', '--ui-link-card-padding', '--ui-modal-depth', '--ui-markdown-editor-height'])
	for (const [name, css] of await componentSheets()) {
		// A sheet may declare a token for its own rules (code.css: --ui-code-focus), as long as it declares it.
		const own = new Set(Object.keys(declarations(css)))
		for (const [, variable] of css.matchAll(/var\((--ui-[\w-]+)/g)) assert.ok(declared.has(variable) || local.has(variable) || own.has(variable), `${name} reads ${variable}, which nothing declares`)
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

test('the raw hues and the alpha gray are the values of @radix-ui/colors', async () => {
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
	for (const step of steps) {
		assert.equal(palette.light[`--ui-color-gray-a${step}`], radix.grayA[`grayA${step}`], `gray-a${step}`)
		assert.equal(palette.dark[`--ui-color-gray-a${step}`], radix.grayDarkA[`grayA${step}`], `dark gray-a${step}`)
	}
})

test('the font and its licence ship with the package', async () => {
	const fonts = await readdir(new URL('fonts/', styles))
	assert.deepEqual(fonts.sort(), ['Inter-OFL.txt', 'inter-latin-opsz-normal-2c295d99.woff2'])
	assert.match(await read('fonts.css'), /\/_meeko-ui\/fonts\/inter-latin-opsz-normal-2c295d99\.woff2/)
})

test('the name of the font carries the hash of its content, which is what lets it be cached for a year', async () => {
	const [name] = (await readdir(new URL('fonts/', styles))).filter((file) => file.endsWith('.woff2'))
	const hash = createHash('sha256')
		.update(await readFile(new URL(`fonts/${name}`, styles)))
		.digest('hex')
		.slice(0, 8)
	assert.equal(name, `inter-latin-opsz-normal-${hash}.woff2`, 'rename the font with the new hash and update fonts.css and src/module.ts')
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
		'--ui-navigation-progress-': ['height', 'color', 'delay', 'duration'],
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

test('the navigation progress bar shows only while <html> has data-navigating, after its delay, and respects reduced motion', async () => {
	const css = await read('navigation.css')
	assert.match(css, /:root\[data-navigating\]::before \{[^}]*animation: ui-navigation-progress var\(--ui-navigation-progress-duration\) [^}]*var\(--ui-navigation-progress-delay\) forwards;/)
	// Each declaration on its own: Prettier orders the properties of a rule.
	assert.match(css, /:root::before \{[^}]*block-size: var\(--ui-navigation-progress-height\);/)
	assert.match(css, /:root::before \{[^}]*background: var\(--ui-navigation-progress-color\);/)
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
	assert.equal(page['--ui-invalid'], 'var(--ui-adapt-danger-9, var(--ui-color-danger))', 'an invalid control is danger on the page, as before (adapted.css leaves --ui-adapt-* unset there)')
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
	// A text with a meaning is a semantic tone, adapted to the surface by adapted.css: no token of its own.
	assert.doesNotMatch(css, /--ui-status-text/)
	// An invalid control: danger, adapted to a colored surface, where danger could be the surface itself.
	// On a surface only known in the browser, adapted.css sets --ui-adapt-invalid to its text.
	assert.equal(solid['--ui-invalid'], 'var(--ui-adapt-invalid, var(--ui-adapt-danger-9, var(--ui-color-danger-9)))')
	assert.equal(soft['--ui-invalid'], 'var(--ui-adapt-invalid, var(--ui-adapt-danger-9, var(--ui-color-danger-9)))')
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

test('theme.css keeps no color that duplicates one of the context: the page and the surfaces read --ui-*', async () => {
	const css = await read('theme.css')
	for (const name of ['bg', 'bg-subtle', 'surface', 'surface-raised', 'control', 'control-hover', 'control-active', 'border', 'border-strong', 'control-border', 'text', 'text-soft', 'ring', 'selection', 'autofill', 'primary-soft', 'primary-soft-hover', 'primary-border', 'primary-text', 'primary-hover', 'primary-active', ...['info', 'success', 'warning', 'danger'].flatMap((color) => ['hover', 'soft', 'border', 'text'].map((suffix) => `${color}-${suffix}`))]) assert.doesNotMatch(css, new RegExp(`--color-${name}:`), `--color-${name}`)
	// The scales and the colors of the states, which an app uses, stay.
	for (const name of ['primary', 'primary-9', 'danger', 'danger-11', 'overlay', 'tone-9', 'ui-foreground']) assert.match(css, new RegExp(`--color-${name}:`), `--color-${name}`)
})

test('a tone points at the existing pairs of its scale, and tone-auto at the accent of the context', async () => {
	const css = await read('tones.css')
	for (const color of ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger']) {
		const tone = rulesOf(css, `.tone-${color}`)
		// Each step through the adapted one of a colored surface (adapted.css), unset on the page.
		for (const step of [...steps, 'contrast', 'contrast-hover']) assert.equal(tone[`--ui-tone-${step}`], `var(--ui-adapt-${color}-${step}, var(--ui-color-${color}-${step}))`, `${color}-${step}`)
		assert.ok(tokens.light[`--ui-color-${color}-contrast-hover`] ?? declarations(tokensCss)[`--ui-color-${color}-contrast-hover`], `--ui-color-${color}-contrast-hover is declared`)
	}
	const auto = rulesOf(css, '.tone-auto')
	for (const step of steps) assert.equal(auto[`--ui-tone-${step}`], `var(--ui-accent-${step})`)
	// The custom tone needs contrast-color() or relative color for its text, with a fallback without either.
	assert.match(css, /@supports \(color: contrast-color\(red\)\) \{[^]*--ui-tone-contrast: contrast-color\(var\(--ui-tone-9\)\);/)
	// Without it, white or black by the relative luminance of WCAG 2 (pow() for the sRGB curve), with 0.1791 as the threshold.
	assert.match(css, /@supports \(color: color\(from red srgb calc\(pow\(r, 2\.2\)\) g b\)\) \{[^]*--ui-tone-luminance: color\(from var\(--ui-tone-9\) srgb calc\(0\.2126 \* pow\(clamp\(0, r, 1\), 2\.2\) \+ 0\.7152 \* pow\(clamp\(0, g, 1\), 2\.2\) \+ 0\.0722 \* pow\(clamp\(0, b, 1\), 2\.2\)\) 0 0\);[^]*--ui-tone-contrast: color\(from var\(--ui-tone-luminance\) srgb clamp\(0, \(0\.1791 - r\) \* 10000, 1\)/)
	assert.doesNotMatch(css, /0\.57 - l/, 'no longer the OKLCH lightness')
	assert.match(rulesOf(css, '.tone-custom')['--ui-tone-contrast'], /^var\(--ui-surface-foreground, black\)$/)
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
