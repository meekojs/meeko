import assert from 'node:assert/strict'
import test from 'node:test'

import { sparklineTheme as sparkline } from '../dist/app/components/Sparkline/theme.js'
import { statTheme as stat } from '../dist/app/components/Stat/theme.js'
import { icons } from '../dist/app/utils/icons.js'
import { sparklinePoints, sparklineShape } from '../dist/app/utils/sparkline.js'
import { statChange, statTone } from '../dist/app/utils/stat.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderGroup } from './helpers/group-render.mjs'

const components = ['Popover', 'Tooltip', 'Hint', 'Sparkline', 'Stat']

/** Renders in SSR a page that uses the real components, with the given contexts and without the whitespace between the tags. */
const render = async (context, template, options) => (await renderGroup(context, components, template, options)).replace(/>\s+</g, '><').trim()

/** The opening tag of the first element that matches `pattern`, and its attributes. */
function element(html, pattern) {
	const tag = html.match(new RegExp(`<${pattern}(?:\\s[^>]*)?>`))?.[0]
	assert.ok(tag, `no <${pattern}> in ${html}`)
	const attributes = Object.fromEntries([...tag.matchAll(/\s([\w:-]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name, value ?? '']))
	return { tag, attributes, classes: (attributes.class ?? '').split(' ') }
}

/** The text of an element, without tags and with its whitespace collapsed. */
const textOf = (html) =>
	html
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()

/** The <dd> elements of a stat, with their classes and content. */
const definitions = (html) => [...html.matchAll(/<dd class="([^"]*)">([\s\S]*?)<\/dd>/g)].map(([, classes, content]) => ({ classes: classes.split(' '), content }))

test('UIStat without the props of a key figure keeps its markup and its classes', async (context) => {
	// The classes of 1.10: the look of a stat does not change for the apps that already use it. `/[inherit]` keeps
	// the line height of the list, which the size of 1.10 inherited: Tailwind's text-* now brings one of its own.
	assert.deepEqual(
		{ base: stat().base(), label: stat().label(), value: stat().value(), detail: stat().detail() },
		{
			base: 'm-0 grid min-w-0 font-sans text-md leading-normal font-regular text-ui-foreground [overflow-wrap:anywhere] content-start gap-[var(--ui-stat-gap,var(--ui-space-1))]',
			label: 'text-ui-muted text-[length:var(--ui-stat-label-size,var(--ui-font-size-sm))]',
			value: 'm-0 tabular-nums text-[length:var(--ui-stat-value-size,var(--ui-font-size-2xl))]/[inherit] font-[var(--ui-stat-value-weight,var(--ui-font-weight-semibold))] tracking-tight',
			detail: 'm-0 tabular-nums text-ui-muted text-[length:var(--ui-stat-detail-size,var(--ui-font-size-sm))]',
		},
	)
	const html = await render(context, '<UIStat label="Visitas" bind:value="1400" detail="Esta semana" />')
	assert.equal(html, `<dl class="${stat().base()}"><dt class="${stat().label()}">Visitas</dt><dd class="${stat().value()}">1400</dd><dd class="${stat().detail()}">Esta semana</dd></dl>`)
	assert.doesNotMatch(html, /@container|svg|<a\b/)
})

test('UIStat with a change formats it in the locale, with its arrow, its tone and a sentence for screen readers', async (context) => {
	const html = await render(context, '<UIStat label="Ingresos" value="12 400 €" bind:change="12.5" period="frente a los 30 días anteriores" />')
	const root = element(html, 'dl')
	assert.ok(root.classes.includes('@container'), 'a key figure is the container of its compact mode')
	assert.ok(root.classes.includes('[contain-intrinsic-inline-size:var(--ui-stat-intrinsic-width)]'))
	assert.ok(!root.classes.includes('grid-cols-[minmax(0,1fr)_auto]'), 'one column without a trend')
	const [, change] = definitions(html)
	assert.ok(change.classes.includes('text-sm/[inherit]'))
	assert.match(change.content, /<span class="(?=[^"]*\btone-success\b)[^"]*\btext-tone-11\b[^"]*">/, 'up is good by default: step 11 of its tone, adapted on a colored surface')
	assert.doesNotMatch(change.content, /--ui-status-text/, 'no token of its own: the tone is adapted to the surface')
	assert.match(change.content, new RegExp(`<path d="${icons.arrowUp}"`))
	assert.match(change.content, /<span aria-hidden="true">\+12,5\u00a0%<\/span>/)
	assert.match(change.content, /<span class="sr-only">Sube 12,5\u00a0%<\/span>/)
	assert.match(change.content, /<span>frente a los 30 días anteriores<\/span>/, 'the period, without a class of its own')

	// Down is bad, unless down is good; zero is neutral, with the arrow to the end of the line.
	const down = await render(context, '<UIStat label="Conversión" value="3 %" bind:change="-3" />')
	assert.match(down, /tone-danger[^"]*\btext-tone-11\b/)
	assert.match(down, new RegExp(`<path d="${icons.arrowDown}"`))
	assert.match(down, /<span aria-hidden="true">-3\u00a0%<\/span><span class="sr-only">Baja 3\u00a0%<\/span>/)
	const faster = await render(context, '<UIStat label="Tiempo de respuesta" value="180 ms" bind:change="-12" good="down" changeFormat="number" />')
	assert.match(faster, /tone-success[^"]*\btext-tone-11\b/)
	assert.match(faster, /<span aria-hidden="true">-12<\/span><span class="sr-only">Baja 12<\/span>/)
	const flat = await render(context, '<UIStat label="Errores" value="0" bind:change="0" />')
	assert.match(flat, /<span class="[^"]*text-ui-foreground[ "]/)
	assert.match(flat, new RegExp(`<svg[^>]*class="[^"]*rtl:\\[scale:-1_1\\][^"]*"[^>]*><path d="${icons.arrowEnd}"`))
	assert.match(flat, /<span aria-hidden="true">0\u00a0%<\/span><span class="sr-only">Sin cambios<\/span>/)

	// In English, the texts and the numbers of English.
	const english = await render(context, '<UIStat label="Revenue" value="$12,400" bind:change="1234.5" changeFormat="number" />', { locale: 'en' })
	assert.match(english, /<span aria-hidden="true">\+1,234\.5<\/span><span class="sr-only">Up 1,234\.5<\/span>/)
})

test('UIStat with a null change says there is nothing to compare with: a dash with no arrow or tone, and a neutral trend', async (context) => {
	const html = await render(context, '<UIStat label="Ventas" value="0" bind:change="null" period="frente al mes anterior" bind:trend="[1, 2]" />')
	assert.ok(element(html, 'dl').classes.includes('@container'), 'it is a key figure, like any other change')
	const [, change] = definitions(html)
	assert.match(change.content, /<span aria-hidden="true">—<\/span><span class="sr-only">Sin base de comparación<\/span>/)
	assert.match(change.content, /<span>frente al mes anterior<\/span>/)
	assert.doesNotMatch(change.content, /<svg|tone-(?:success|danger)/, 'no arrow, no good or bad tone')
	assert.ok(element(html, 'svg role="img"').classes.includes('text-ui-muted'), 'the muted text of its context')
	// A change without a value, or an empty one, shows none; a label of its own and English change the dash and the sentence.
	assert.doesNotMatch(await render(context, '<UIStat label="Ventas" value="0" bind:change="undefined" />'), /—/)
	const own = await render(context, '<UIStat label="Ventas" value="0" bind:change="null" noChangeLabel="n/d" />')
	assert.match(own, /<span aria-hidden="true">n\/d<\/span><span class="sr-only">Sin base de comparación<\/span>/)
	const english = await render(context, '<UIStat label="Sales" value="0" bind:change="null" />', { locale: 'en' })
	assert.match(english, /<span class="sr-only">No basis for comparison<\/span>/)
})

test('UIStat takes a change already formatted, whose sign gives the direction, and changeDirection when it does not', async (context) => {
	const html = await render(context, '<UIStat label="Pedidos" value="320" change="−8 pedidos" />')
	assert.match(html, /tone-danger[^"]*\btext-tone-11\b/)
	assert.match(html, /<span aria-hidden="true">−8 pedidos<\/span><span class="sr-only">Baja 8 pedidos<\/span>/)
	const unsigned = await render(context, '<UIStat label="Puesto" value="3.º" change="2 puestos" changeDirection="down" good="down" />')
	assert.match(unsigned, /tone-success[^"]*\btext-tone-11\b/)
	assert.match(unsigned, /<span class="sr-only">Baja 2 puestos<\/span>/)
})

test('UIStat links its detail with a text of its own, named with the label, and keeps the links of its snippets apart', async (context) => {
	const html = await render(context, '<UIStat label="Visitas" bind:value="1400" href="/visitas" target="_blank" />')
	const link = element(html, 'a')
	assert.equal(link.attributes.href, '/visitas')
	assert.equal(link.attributes.rel, 'noopener noreferrer')
	assert.equal(link.attributes['aria-label'], 'Ver detalle: Visitas', 'the default text says nothing alone in a list of links')
	assert.ok(link.classes.includes('focus-visible:outline-solid'))
	assert.equal(textOf(html.slice(html.indexOf('<a'))), 'Ver detalle')
	assert.ok(element(html, 'dl').classes.includes('@container'), 'a link alone makes it a key figure')
	// Only the link is a link: the <dl> keeps its terms and the snippets can hold links of their own.
	assert.equal(html.match(/<a\b/g).length, 1)
	assert.ok(html.indexOf('<a') > html.indexOf('</dt>'))

	const own = await render(context, '<UIStat label="Visitas" bind:value="1400" href="/visitas" linkLabel="Ver todas las visitas" rel="external" />')
	assert.equal(element(own, 'a').attributes['aria-label'], undefined, 'an own text is the name as it is')
	assert.equal(element(own, 'a').attributes.rel, 'external')
	assert.match(own, />\s*Ver todas las visitas\s*<\/a>/)
	const english = await render(context, '<UIStat label="Visits" bind:value="1400" href="/visits" />', { locale: 'en' })
	assert.equal(element(english, 'a').attributes['aria-label'], 'View details: Visits')
})

test('UIStat draws its trend with a sparkline beside the value, in the tone of the change, and stacks it in a narrow container', async (context) => {
	const html = await render(context, '<UIStat label="Visitas" bind:value="1400" bind:change="-4" bind:trend="[3, 5, 4, 8]" />')
	const root = element(html, 'dl')
	assert.ok(root.classes.includes('grid-cols-[minmax(0,1fr)_auto]'))
	const trend = definitions(html).find(({ content }) => content.includes('<svg role="img"'))
	assert.ok(trend.classes.includes('col-[2]') && trend.classes.includes('w-(--ui-stat-trend-width)'))
	assert.ok(trend.classes.includes('@max-stat-narrow:col-span-full'), 'below the narrow size of the container, a row of its own')
	const svg = element(html, 'svg role="img"')
	assert.ok(svg.classes.includes('tone-danger') && svg.classes.includes('text-tone-11'), 'the color of the change')
	assert.equal(svg.attributes['aria-label'], 'Tendencia: mínimo 3, máximo 8, último 8')
	assert.match(html, /<path d="M[^"]+Z" class="[^"]*fill-current/, 'the area under the line')
	assert.ok(element(html, 'dd').classes.includes('@max-stat-narrow:text-xl/[inherit]'), 'a smaller value in compact mode')
	// Without a change, the accent; with trendLabel, a name of its own.
	const accent = await render(context, '<UIStat label="Visitas" bind:value="1400" bind:trend="[1, 2]" trendLabel="Visitas de la semana, al alza" />')
	assert.ok(element(accent, 'svg role="img"').classes.includes('tone-primary') && element(accent, 'svg role="img"').classes.includes('text-tone-11'))
	assert.equal(element(accent, 'svg role="img"').attributes['aria-label'], 'Visitas de la semana, al alza')
})

test('UISparkline is an image named by a summary of its series, as wide as its container and as tall as its token', async (context) => {
	const html = await render(context, '<UISparkline bind:values="[1200, 900.5, 1500]" bind:format="{ style: \'currency\', currency: \'EUR\', maximumFractionDigits: 0 }" />', { locale: 'en' })
	const svg = element(html, 'svg')
	assert.equal(svg.attributes.role, 'img')
	assert.equal(svg.attributes['aria-label'], 'Trend: minimum €901, maximum €1,500, latest €1,500')
	assert.equal(svg.attributes.viewBox, '0 0 100 32')
	assert.equal(svg.attributes.preserveAspectRatio, 'none')
	assert.deepEqual(svg.classes, sparkline().base().split(' '))
	assert.ok(svg.classes.includes('w-full') && svg.classes.includes('h-(--ui-sparkline-height)'), 'its size comes from CSS')
	const line = element(html, 'path')
	assert.equal(line.attributes.d, sparklineShape([1200, 900.5, 1500]).line)
	assert.ok(line.classes.includes('[vector-effect:non-scaling-stroke]'), 'the stroke keeps its width when the box stretches')
	assert.ok(svg.classes.includes('motion-reduce:animate-none'), 'no animation with reduced motion')
	assert.equal(html.match(/<path/g).length, 1, 'no area by default')

	const custom = await render(context, '<UISparkline bind:values="[]" label="Sin visitas todavía" color="success" area class="mine" bind:ui="{ line: \'my-line\' }" />')
	assert.equal(element(custom, 'svg').attributes['aria-label'], 'Sin visitas todavía')
	assert.ok(element(custom, 'svg').classes.includes('tone-success') && element(custom, 'svg').classes.includes('text-tone-11') && element(custom, 'svg').classes.includes('mine'))
	assert.doesNotMatch(custom, /<path/, 'no paths without values')
	assert.equal(element(await render(context, '<UISparkline bind:values="[]" />'), 'svg').attributes['aria-label'], 'Sin datos')
	const styled = await render(context, '<UISparkline bind:values="[1, 2]" area bind:ui="{ line: \'my-line\' }" />', { defaults: { sparkline: { class: 'app-spark', ui: { area: 'app-area' } } } })
	assert.ok(element(styled, 'svg').classes.includes('app-spark'))
	assert.match(styled, /<path d="[^"]+" class="[^"]*app-area"/)
	assert.match(styled, /<path d="[^"]+" class="[^"]*my-line"/)
})

test('UISparkline interactive holds its svg in a frame that names the image, and the class and ui.base go to the root', async (context) => {
	const html = await render(context, '<UISparkline interactive area color="success" class="mine" bind:values="[3, 5, 4]" bind:ui="{ base: \'my-base\', frame: \'my-frame\' }" />')
	const root = element(html, 'span')
	assert.ok(root.classes.includes('mine') && root.classes.includes('my-base') && root.classes.includes('relative') && root.classes.includes('tone-success'))
	const frame = element(html, 'span role="img"')
	assert.equal(frame.attributes['aria-label'], 'Tendencia: mínimo 3, máximo 5, último 4')
	assert.ok(frame.classes.includes('my-frame'))
	assert.equal(frame.attributes.tabindex, undefined, 'the stop of Tab comes with the JavaScript that moves the point')
	const svg = element(html, 'svg')
	assert.equal(svg.attributes['aria-hidden'], 'true')
	assert.equal(svg.attributes.role, undefined, 'the frame is the image')
	assert.equal(html.match(/<path/g).length, 2, 'the area and the line')
	assert.match(html, /aria-live="polite"/)
	assert.doesNotMatch(html, /absolute/, 'no dot or tooltip until a point is marked')
	assert.doesNotMatch(await render(context, '<UISparkline bind:values="[3, 5, 4]" />'), /<span|aria-live/, 'without interactive it is the svg of always')
})

test('the points of a sparkline are in percent of its box, skip what is not finite and remember their place in the series', () => {
	assert.deepEqual(sparklinePoints([0, 10]), [
		{ index: 0, value: 0, x: 0, y: 93.75 },
		{ index: 1, value: 10, x: 100, y: 6.25 },
	])
	assert.deepEqual(
		sparklinePoints([1, Number.NaN, 3]).map(({ index, x }) => [index, x]),
		[
			[0, 0],
			[2, 100],
		],
		'the label of the third value is the third, not the second',
	)
	assert.deepEqual(sparklinePoints([5]), [{ index: 0, value: 5, x: 50, y: 50 }], 'one value sits in the middle of its flat line')
	assert.deepEqual(sparklinePoints([]), [])
	assert.deepEqual(sparklinePoints([Number.NaN]), [])
	assert.equal(sparklinePoints([5, 10], { min: 0, max: 20 })[0].y, 71.88, 'the same scale as the line (23 of 32)')
})

test('the geometry of a sparkline fills its box, scales between its bounds and keeps a flat series in the middle', () => {
	assert.deepEqual(sparklineShape([0, 10]), { line: 'M0,30L100,2', area: 'M0,30L100,2L100,32L0,32Z', summary: { min: 0, max: 10, last: 10 } })
	assert.equal(sparklineShape([5]).line, 'M0,16L100,16', 'one value is a flat line across')
	assert.equal(sparklineShape([4, 4, 4]).line, 'M0,16L50,16L100,16')
	assert.equal(sparklineShape([1, Number.NaN, 3, Infinity]).line, 'M0,30L100,2', 'values that are not finite are left out')
	assert.equal(sparklineShape([5, 10], { min: 0, max: 20 }).line, 'M0,23L100,16')
	assert.equal(sparklineShape([-5, 30], { min: 0, max: 20 }).line, 'M0,30L100,2', 'outside its bounds, a value stays in the box')
	assert.deepEqual(sparklineShape([]), { line: '', area: '', summary: undefined })
})

test('the change of a stat: its direction, its signed text and its magnitude', () => {
	assert.deepEqual(statChange(12.5, { locale: 'es' }), { direction: 'up', shown: '+12,5\u00a0%', magnitude: '12,5\u00a0%' })
	assert.deepEqual(statChange(0.01, { locale: 'es' }), { direction: 'flat', shown: '0\u00a0%', magnitude: '0\u00a0%' }, 'a change that rounds to zero is flat')
	assert.deepEqual(statChange(-3, { locale: 'en', format: 'number' }), { direction: 'down', shown: '-3', magnitude: '3' })
	assert.deepEqual(statChange('+4 pts', { locale: 'es' }), { direction: 'up', shown: '+4 pts', magnitude: '4 pts' })
	assert.equal(statChange('0 pts', { locale: 'es' }).direction, 'flat')
	assert.equal(statChange(5, { locale: 'es', direction: 'down' }).direction, 'down')
	assert.equal(statTone('up'), 'success')
	assert.equal(statTone('up', 'down'), 'danger')
	assert.equal(statTone('down', 'down'), 'success')
	assert.equal(statTone('flat', 'down'), 'neutral')
})

test('ui.defaults validates the slots of a key figure and of a sparkline', async (context) => {
	assert.doesNotThrow(() => validateDefaults({ stat: { ui: { change: 'a', delta: 'b', trend: 'c', link: 'd' } }, sparkline: { class: 'e', ui: { line: 'f' } } }))
	assert.throws(() => validateDefaults({ sparkline: { ui: { halo: 'x' } } }), /unknown slot halo in defaults\.sparkline\.ui; its slots are base, frame, svg, dot, tooltip, area, line/)
	assert.throws(() => validateDefaults({ stat: { tone: 'success' } }), /unknown option defaults\.stat\.tone/)
	const html = await render(context, '<UIStat label="Visitas" bind:value="1" bind:change="2" bind:ui="{ delta: \'mine\' }" />', { defaults: { stat: { ui: { change: 'app-change', delta: 'app-delta' } } } })
	assert.match(html, /<dd class="[^"]*app-change">/)
	assert.match(html, /<span class="[^"]*app-delta mine">/)
})

test('UIStat puts a UIHint after its label with hint, and the label snippet replaces the text of the term', async (context) => {
	const html = await render(context, '<UIStat label="Ingresos" hint="Ventas cobradas, sin impuestos" value="12 400 €" bind:ui="{ hint: \'my-hint\' }" />')
	const term = html.match(/<dt[^>]*>([\s\S]*?)<\/dt>/)?.[1] ?? ''
	assert.match(term, /^Ingresos<button/, 'the label first, with no line break before its hint')
	assert.match(term, /<button[^>]*aria-label="Más información"/, 'the hint is a UIHint, named by its default text')
	assert.match(term, /class="[^"]*ms-1[^"]* my-hint/, 'a space away from the label, with ui.hint')
	assert.match(term, /Ventas cobradas, sin impuestos/)
	const custom = await render(context, '<UIStat label="Ingresos" value="12 400 €"><snippet name="label"><strong>Ingresos</strong> netos</snippet></UIStat>')
	assert.match(custom, /<dt[^>]*><strong>Ingresos<\/strong> netos<\/dt>/)
	const plain = await render(context, '<UIStat label="Visitas" bind:value="1400" />')
	assert.match(plain, /<dt class="[^"]*">Visitas<\/dt>/, 'without hint nor snippet, the term is its text alone')
})
