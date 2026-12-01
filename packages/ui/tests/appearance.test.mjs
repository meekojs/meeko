import { appearance, buttonTheme, cardTheme, defineTheme, iconButtonTheme, mergeClasses, variants } from '@meekojs/ui/theme'
import { hueNames, hues } from '@meekojs/ui/theme/hues'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { templates } from '../scripts/build-appearance.mjs'

const semantic = ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger']
const colors = [...semantic, 'auto']
const treatments = ['solid', 'soft', 'outline', 'ghost', 'surface', 'subtle', 'link', 'plain', 'glass']

test('the catalog names the colors, the treatments and the control sizes', () => {
	assert.deepEqual(Object.keys(variants.color), colors)
	assert.deepEqual(Object.keys(variants.variant), treatments)
	assert.deepEqual(Object.keys(variants.size), ['xs', 'sm', 'md', 'lg', 'xl'])
	// A color is the class of its tone, and nothing else.
	for (const color of colors) assert.equal(variants.color[color], `tone-${color}`)
	assert.equal(variants.size.lg, 'min-h-(--ui-control-height-lg) p-(--ui-control-padding-lg) text-control-lg')
	// Solo utilidades de Tailwind y clases de tono: nada de clases propias ui-<color> ni de las variables --ui-1…12.
	const catalog = JSON.stringify(variants)
	assert.doesNotMatch(catalog, /\bui-(?:primary|neutral|gray|rose)\b|--ui-\d|--ui-contrast|--ui-gradient/)
})

test('each treatment paints with the tone of its element: one literal list, no pair of color and treatment', () => {
	for (const variant of treatments) assert.equal(variants.variant[variant], templates[variant].replaceAll('{c}', 'tone'), variant)
	assert.equal(variants.variant.plain, '')
	assert.equal(variants.variant.solid, 'border-transparent bg-tone-9 text-tone-contrast not-disabled:hover:bg-tone-10 not-disabled:hover:text-tone-contrast-hover not-disabled:active:bg-tone-10')
	assert.match(variants.variant.glass, /\bbg-gray-a3\b.*\btext-tone-11\b/)
	// No treatment names a color: the tone does.
	for (const classes of Object.values(variants.variant)) assert.doesNotMatch(classes, /-(?:primary|secondary|neutral|success|info|warning|danger)-/)
})

test('the raw hues are the Radix Colors scales, opt-in by their names, and stay apart from the semantic colors', () => {
	assert.deepEqual(hueNames, ['gray', 'mauve', 'slate', 'sage', 'olive', 'sand', 'tomato', 'red', 'ruby', 'crimson', 'pink', 'plum', 'purple', 'violet', 'iris', 'indigo', 'blue', 'cyan', 'teal', 'jade', 'green', 'grass', 'brown', 'bronze', 'gold', 'sky', 'mint', 'lime', 'yellow', 'amber', 'orange'])
	assert.deepEqual(hues, { names: hueNames }, 'the palette is the names: the tones are classes of @meekojs/ui/hues')
	assert.deepEqual(
		colors.filter((color) => hueNames.includes(color)),
		[],
	)
})

test('every tone step a treatment reads is a color of the main sheet, and every tone class is declared', async () => {
	const sheet = (name) => readFile(new URL(`../src/app/styles/${name}`, import.meta.url), 'utf8')
	const declared = (css) => new Set([...css.matchAll(/(--color-[\w-]+):/g)].map(([, name]) => name))
	const main = declared(await sheet('theme.css'))
	const raw = declared(await sheet('hues.css'))
	const used = new Set(Object.values(variants.variant).flatMap((className) => [...className.matchAll(/(?:^|[\s:])(?:bg|text|border)-([a-z]+-(?:a?\d+|contrast(?:-hover)?))\b/g)].map(([, token]) => `--color-${token}`)))
	for (const token of used) assert.ok(main.has(token), `theme.css declares ${token}`)
	for (const name of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'contrast', 'contrast-hover']) assert.ok(main.has(`--color-tone-${name}`), `tone-${name}`)
	// The alpha gray is always there, in the main entry; the raw gray only with the hues.
	for (const step of Array.from({ length: 12 }, (_, index) => index + 1)) {
		assert.ok(main.has(`--color-gray-a${step}`) && !raw.has(`--color-gray-a${step}`), `gray-a${step}`)
		assert.ok(raw.has(`--color-gray-${step}`) && !main.has(`--color-gray-${step}`), `gray-${step}`)
	}
	const tones = await sheet('tones.css')
	for (const color of colors) assert.match(tones, new RegExp(`^\\.tone-${color} \\{`, 'm'), `tones.css declares tone-${color}`)
	assert.match(tones, /^\.tone-auto \{[^}]*--ui-tone-9: var\(--ui-accent-9\);[^}]*--ui-tone-contrast: var\(--ui-accent-contrast\);/m, 'tone-auto is the accent of the context')
	const hueSheet = await sheet('hues.css')
	for (const hue of hueNames) assert.match(hueSheet, new RegExp(`\\.tone-${hue} \\{\\s*--ui-tone-1: var\\(--color-${hue}-1\\);`), `hues.css declares tone-${hue}`)
})

test('appearance selects only requested keys and returns independent records, and never a pair of color and treatment', () => {
	const selection = appearance({ color: ['neutral', 'info'], radius: true, size: false }).variants
	assert.deepEqual(selection, { color: { neutral: 'tone-neutral', info: 'tone-info' }, radius: variants.radius })
	delete selection.radius.md
	assert.equal(variants.radius.md, 'rounded-md')
	assert.deepEqual(appearance({}), { variants: {}, compoundVariants: [] })
	assert.deepEqual(appearance({ color: [] }).variants, { color: {} })
	assert.deepEqual(appearance({ color: ['rose'] }).variants, { color: {} }, 'an unknown value is ignored at runtime too')
	for (const options of [
		{ variant: true, color: true },
		{ variant: ['soft', 'plain'], color: ['primary', 'auto'] },
	])
		assert.deepEqual(appearance(options).compoundVariants, [], 'color and treatment are independent axes')
	const { variants: chosen } = appearance({ variant: ['soft', 'outline', 'plain'], color: ['primary', 'auto'] })
	assert.deepEqual(chosen, { variant: { soft: variants.variant.soft, outline: variants.variant.outline, plain: '' }, color: { primary: 'tone-primary', auto: 'tone-auto' } })
})

test('the raw hues are opt-in through the palette, as the classes of their tones', () => {
	assert.deepEqual(Object.keys(appearance({ color: true }).variants.color), colors)
	const withHues = appearance({ color: true, variant: ['solid'] }, { hues })
	assert.deepEqual(Object.keys(withHues.variants.color), [...colors, ...hueNames])
	assert.equal(withHues.variants.color.crimson, 'tone-crimson')
	assert.deepEqual(withHues.compoundVariants, [])

	const tag = defineTheme({ ...appearance({ variant: ['soft'], color: ['primary', 'crimson'] }, { hues }) })
	assert.equal(tag({ variant: 'soft', color: 'crimson' }), `${variants.variant.soft} tone-crimson`)
	assert.match(tag({ variant: 'soft', color: 'primary' }), /\btone-primary\b/)
})

test('appearance sends its classes to the chosen slot of a recipe with slots', () => {
	const selection = appearance({ variant: ['outline'], color: ['success'], size: ['sm'] }, { slot: 'trigger' })
	assert.deepEqual(selection.variants.size, { sm: { trigger: variants.size.sm } })
	assert.deepEqual(selection.variants.color, { success: { trigger: 'tone-success' } })
	assert.deepEqual(selection.variants.variant, { outline: { trigger: variants.variant.outline } })

	const select = defineTheme({
		slots: { base: 'relative', trigger: 'flex' },
		...selection,
		compoundVariants: [...selection.compoundVariants, { color: 'success', size: 'sm', class: { trigger: 'rounded-sm' } }],
	})
	const slots = select({ variant: 'outline', color: 'success', size: 'sm' })
	assert.equal(slots.base(), 'relative')
	assert.match(slots.trigger(), /^flex border-\(length:--ui-border-width\) border-tone-7 text-tone-11 .*tone-success min-h-\(--ui-control-height-sm\) p-\(--ui-control-padding-sm\) text-control-sm rounded-sm$/)

	const root = defineTheme({ slots: { base: 'relative', icon: 'size-4' }, ...appearance({ variant: ['solid'], color: ['info'] }) })({ variant: 'solid', color: 'info' })
	assert.match(root.base(), /^relative .*bg-tone-9.* tone-info$/)
	assert.equal(root.icon(), 'size-4')
})

test('defineTheme merges the theme utilities with Tailwind Merge', () => {
	const recipe = defineTheme({ ...appearance({ variant: ['solid'], color: ['primary'], size: true }) })
	const classes = recipe({ variant: 'solid', color: 'primary', size: 'sm' }).split(' ')
	// text-control-sm es tamaño de fuente y text-tone-contrast es color: conviven.
	assert.ok(classes.includes('text-control-sm'))
	assert.ok(classes.includes('text-tone-contrast'))
	// La clase del consumidor gana a la de la receta.
	const custom = recipe({ variant: 'solid', color: 'primary', class: 'bg-red-9' }).split(' ')
	assert.ok(custom.includes('bg-red-9'))
	assert.ok(!custom.includes('bg-tone-9'))
	assert.ok(custom.includes('not-disabled:hover:bg-tone-10'), 'a different modifier is another property')
	// Dos colores de fondo se resuelven al último, también con pasos alfa, tonos y colores del contexto.
	assert.equal(defineTheme({ base: 'bg-primary-9 bg-gray-a3' })(), 'bg-gray-a3')
	assert.equal(defineTheme({ base: 'bg-gray-a3 bg-danger-2' })(), 'bg-danger-2')
	assert.equal(defineTheme({ base: 'bg-tone-9 bg-ui-surface' })(), 'bg-ui-surface')
	// Dos tamaños de fuente o dos colores de texto se resuelven al último.
	assert.equal(defineTheme({ base: 'text-xs text-control-lg' })(), 'text-control-lg')
	assert.equal(defineTheme({ base: 'text-control-sm text-info-11 text-tone-contrast' })(), 'text-control-sm text-tone-contrast')
	// Pesos e interletrados propios de theme.css.
	assert.equal(defineTheme({ base: 'font-sans font-control font-bold' })(), 'font-sans font-bold')
	assert.equal(defineTheme({ base: 'tracking-snug tracking-display' })(), 'tracking-display')
	assert.equal(defineTheme({ base: 'max-w-4k max-w-sm' })(), 'max-w-sm')
	assert.match(buttonTheme({ color: 'danger', variant: 'solid', radius: '3xl', class: 'rounded-none' }), /rounded-none/)
	assert.doesNotMatch(buttonTheme({ color: 'danger', variant: 'solid', radius: '3xl', class: 'rounded-none' }), /rounded-3xl/)
})

test('a tone replaces another tone, a surface family, a paint or a context another one, and the custom surface and the others replace each other', () => {
	assert.equal(mergeClasses('tone-primary bg-tone-9', 'tone-danger'), 'bg-tone-9 tone-danger')
	assert.equal(mergeClasses('tone-neutral', 'tone-auto'), 'tone-auto')
	assert.equal(mergeClasses('tone-neutral', 'tone-crimson'), 'tone-crimson')
	assert.equal(mergeClasses('ui-surface-solid tone-primary', 'ui-surface-neutral'), 'tone-primary ui-surface-neutral')
	assert.equal(mergeClasses('tone-primary ui-surface-soft bg-tone-3', 'ui-surface'), 'bg-tone-3 ui-surface')
	// Symmetric: whichever comes last wins, the custom surface or a tone, a family or a paint.
	assert.equal(mergeClasses('ui-surface bg-ui-surface', 'tone-danger'), 'bg-ui-surface tone-danger')
	assert.equal(mergeClasses('ui-surface', 'ui-surface-soft'), 'ui-surface-soft')
	assert.equal(mergeClasses('ui-surface', 'ui-paint-solid'), 'ui-paint-solid')
	assert.equal(mergeClasses('ui-paint-solid', 'ui-surface'), 'ui-surface')
	// A paint and a family are the two ways of being a colored root; a context goes inside it.
	assert.equal(mergeClasses('ui-paint-soft', 'ui-surface-neutral'), 'ui-surface-neutral')
	assert.equal(mergeClasses('ui-surface-neutral', 'ui-paint-solid'), 'ui-paint-solid')
	assert.equal(mergeClasses('ui-paint-solid', 'ui-paint-soft'), 'ui-paint-soft')
	assert.equal(mergeClasses('ui-context-solid', 'ui-context-subtle'), 'ui-context-subtle')
	assert.equal(mergeClasses('tone-primary ui-paint-solid', 'ui-context-solid'), 'tone-primary ui-paint-solid ui-context-solid')
	// A tone and a surface family are different things: a solid primary card has both, on its root and its body.
	assert.equal(mergeClasses('tone-primary', 'ui-surface-solid'), 'tone-primary ui-surface-solid')
	const card = cardTheme({ variant: 'solid', color: 'primary' })
	assert.ok(card.base().split(' ').includes('tone-primary') && card.base().split(' ').includes('ui-paint-solid'))
	assert.ok(card.body().split(' ').includes('ui-context-solid'))
})

test('the recipes keep the colors and the shared catalog', () => {
	assert.deepEqual(Object.keys(buttonTheme.variants.color), colors)
	assert.deepEqual(Object.keys(buttonTheme.variants.size), ['xs', 'sm', 'md', 'lg', 'xl'])
	assert.deepEqual(Object.keys(buttonTheme.variants.variant), ['solid', 'soft', 'surface', 'outline', 'subtle', 'ghost', 'link'])
	assert.deepEqual(Object.keys(iconButtonTheme.variants.variant), ['solid', 'soft', 'surface', 'outline', 'subtle', 'ghost'])
	assert.equal(buttonTheme(), buttonTheme({ variant: 'solid', color: 'primary', size: 'md', radius: 'md' }))
	assert.match(buttonTheme({ color: 'danger', variant: 'ghost', radius: 'full' }), /text-tone-11.*tone-danger.*rounded-full/)
})

test('the published types constrain the recipes to the selected keys and values', { timeout: 60_000 }, async () => {
	const compiler = fileURLToPath(new URL('./node_modules/typescript/bin/tsc', new URL('../', import.meta.url)))
	const fixture = fileURLToPath(new URL('./appearance.types.ts', import.meta.url))
	await promisify(execFile)(process.execPath, [compiler, '--ignoreConfig', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--target', 'es2022', '--strict', '--skipLibCheck', '--noEmit', fixture], { timeout: 55_000 })
})
