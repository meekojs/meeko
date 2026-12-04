import assert from 'node:assert/strict'
import test from 'node:test'

import { traceStatusTheme, traceTheme } from '../dist/app/components/Trace/theme.js'
import { resolveUIMessages } from '../dist/app/utils/messages.js'
import { traceIconPath, traceIcons, traceStatusText, traceSummary } from '../dist/app/utils/trace.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

/** The page as the browser reads its attributes: `[&>*]` is written `[&amp;&gt;*]` in the markup. */
const unescape = (html) => html.replaceAll('&amp;', '&').replaceAll('&gt;', '>')
const steps = `[
	{ id: 'plan', title: 'Planificar', description: 'Tres pasos', status: 'done', detail: 'Buscar, leer y resumir.' },
	{ id: 'search', title: 'Buscar en la web', status: 'running', href: 'https://example.com/docs', target: '_blank' },
	{ id: 'read', title: 'Leer', status: 'pending' },
	{ id: 'source', title: 'Documentación' }
]`
const render = async (context, attributes = '', body = '', items = steps) => unescape(await renderComponent(context, 'Trace', `<Component bind:items="${items}" ${attributes}>${body}</Component>`))
/** The opening tags of `name`, reading the quoted attributes whole: a class can hold a `>`. */
const tagsOf = (html, name) => [...html.matchAll(new RegExp(`<${name}(?:"[^"]*"|[^">])*>`, 'g'))].map((match) => match[0])
/** The markup of every `<li>` of the list, in order. */
const itemsOf = (html) =>
	html
		.split(/<li\b/)
		.slice(1)
		.map((chunk) => chunk.split('</li>')[0])

test('the summary says the step that fails, the one that runs or that the process is complete, and nothing before it starts', () => {
	const text = resolveUIMessages('es').trace
	assert.equal(traceSummary([], text), '')
	assert.equal(traceSummary([{ title: 'A', status: 'pending' }], text), '')
	assert.equal(traceSummary([{ title: 'A' }, { title: 'B' }], text), '', 'steps without status say nothing')
	assert.equal(
		traceSummary(
			[
				{ title: 'A', status: 'done' },
				{ title: 'B', status: 'running' },
				{ title: 'C', status: 'pending' },
			],
			text,
		),
		'En curso: B, paso 2 de 3',
	)
	assert.equal(
		traceSummary(
			[
				{ title: 'A', status: 'done' },
				{ title: 'B', status: 'error' },
				{ title: 'C', status: 'running' },
			],
			text,
		),
		'Error en B',
		'a failure goes before what runs',
	)
	assert.equal(
		traceSummary(
			[
				{ title: 'A', status: 'done' },
				{ title: 'B', status: 'done' },
			],
			text,
		),
		'Completados los 2 pasos',
	)
	assert.equal(traceSummary([{ title: 'A', status: 'running' }], resolveUIMessages('en').trace), 'In progress: A, step 1 of 1')
})

test('the status of a step is text, and an icon is the name of one of the package or a path', () => {
	const text = resolveUIMessages('es').trace
	assert.equal(traceStatusText('running', text), 'En curso')
	assert.equal(traceStatusText('error', text), 'Error')
	assert.equal(traceStatusText(undefined, text), undefined)
	assert.equal(traceIconPath('globe').startsWith('M8 14.25'), true)
	assert.equal(traceIconPath('M1 1h14'), 'M1 1h14')
	assert.ok(traceIcons.dot && traceIcons.done && traceIcons.error)
})

test('a trace is an ordered list named by label, with one step per item and a line to the next', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'id="trace"')
	assert.match(html, /^<div[^>]*\sid="trace"/)
	const [list] = tagsOf(html, 'ol')
	assert.match(list, /\saria-label="Pasos"/)
	assert.equal(itemsOf(html).length, 4)
	assert.equal(tagsOf(html, 'li').filter((tag) => /group\/step/.test(tag)).length, 4)
	const lines = tagsOf(html, 'span').filter((tag) => /\bbg-ui-border\b/.test(tag))
	assert.equal(lines.length, 4)
	assert.ok(
		lines.every((tag) => /aria-hidden="true"/.test(tag) && /group-last\/step:hidden/.test(tag)),
		'decorative, and the last step has none',
	)
	assert.match(await render(context, 'label="Razonamiento"'), /<ol[^>]*\saria-label="Razonamiento"/)
	const named = await render(context, 'labelledBy="heading"')
	assert.match(named, /<ol[^>]*\saria-labelledby="heading"/)
	assert.doesNotMatch(named, /<ol[^>]*\saria-label=/)
})

test('the status of each step is text for a reader, and only the running step is the current one', { timeout: 30_000 }, async (context) => {
	const [plan, search, read, source] = itemsOf(await render(context))
	assert.match(plan, /<span class="sr-only"[^>]*>, Completado<\/span>/)
	assert.match(search, /<span class="sr-only"[^>]*>, En curso<\/span>/)
	assert.match(read, /<span class="sr-only"[^>]*>, Pendiente<\/span>/)
	assert.doesNotMatch(source, /sr-only/, 'a step without status says none')
	const html = await render(context)
	assert.equal([...html.matchAll(/aria-current="step"/g)].length, 1)
	assert.match(search, /^[^>]*\saria-current="step"/)
	assert.match(await render(context, '', '', `[{ id: 'a', title: 'Falla', status: 'error' }]`), /<span class="sr-only"[^>]*>, Error<\/span>/)
})

test('the marker says the status: a spinner while it runs, a check when done, a cross on error and a dot while it waits', { timeout: 30_000 }, async (context) => {
	const [plan, search, read, source] = itemsOf(await render(context))
	assert.match(plan, /class="[^"]*\btone-success\b[^"]*"[^>]*>\s*<svg[^>]*><path d="m3\.5 8\.5 3 3 6-7"/)
	assert.match(search, /class="[^"]*\btone-primary\b[^"]*"[^>]*><span aria-hidden="true" class="[^"]*\banimate-spin\b[^"]*\bmotion-reduce:animate-none\b/)
	assert.match(read, new RegExp(`<path d="${traceIcons.dot.replaceAll('.', '\\.')}"`))
	assert.match(source, new RegExp(`<path d="${traceIcons.dot.replaceAll('.', '\\.')}"`))
	const error = (await render(context, '', '', `[{ id: 'a', title: 'Falla', status: 'error' }]`)).split('<li')[1]
	assert.match(error, /\btone-danger\b[^"]*"[^>]*>\s*<svg[^>]*><path d="m4\.5 4\.5 7 7M11\.5 4\.5l-7 7"/)
	assert.match(error, /<p class="[^"]*\btext-tone-11\b/, 'the title of a failed step is red')
	assert.match(read, /<p class="[^"]*\btext-ui-muted\b/, 'the title of a waiting step is muted')
})

test('a step with an icon of its own shows it, and pulses instead of turning while it runs', { timeout: 30_000 }, async (context) => {
	const html = await render(context, '', '', `[{ id: 'a', title: 'Buscar', status: 'running', icon: 'globe' }, { id: 'b', title: 'Calcular', status: 'done', icon: 'M2 2h12' }]`)
	const [first, second] = itemsOf(html)
	assert.match(first, /\banimate-pulse\b[^"]*\bmotion-reduce:animate-none\b/)
	assert.match(first, /<path d="M8 14\.25A6\.25/)
	assert.doesNotMatch(first, /animate-spin/)
	assert.match(second, /<path d="M2 2h12"/)
	assert.doesNotMatch(second, /animate-pulse/)
})

test('a step with a detail is a native <details>: its title is the summary, and the detail is its text or the snippet', { timeout: 30_000 }, async (context) => {
	const html = await render(context)
	const [plan] = itemsOf(html)
	assert.match(plan, /<details class="[^"]*"[^>]*><summary class="[^"]*\bcursor-pointer\b[^"]*\blist-none\b/)
	assert.match(plan, /<summary[^>]*>[\s\S]*Planificar[\s\S]*Completado[\s\S]*Tres pasos[\s\S]*<svg[^>]*-rotate-90[^>]*>/, 'the title, its status and its description are the summary, with the chevron')
	assert.match(plan, /<\/summary><div class="[^"]*\bmt-2\b[^"]*"[^>]*>\s*Buscar, leer y resumir\.<\/div>/)
	assert.doesNotMatch(plan, /<details[^>]*\sopen\b/)
	assert.equal([...html.matchAll(/<details\b/g)].length, 1, 'only the step that has a detail folds')
	const open = await render(context, '', '', `[{ id: 'a', title: 'Llamada', detail: 'x', open: true }]`)
	assert.match(open, /<details[^>]*\sopen(?:="[^"]*")?[\s>]/)
	const snippet = await render(context, '', '<snippet name="detail" params="step"><pre data-step="1">{step.id}</pre></snippet>', `[{ id: 'call-1', title: 'Llamada', detail: true }, { id: 'call-2', title: 'Texto', detail: 'Plano' }]`)
	assert.match(snippet, /<pre data-step="1">call-1<\/pre>/)
	assert.doesNotMatch(snippet, /call-2<\/pre>/)
	assert.match(snippet, /Plano/)
})

test('a step with a destination has a link in its title, and a step that folds gets the link as a button beside it', { timeout: 30_000 }, async (context) => {
	const html = await render(context)
	const [, search] = itemsOf(html)
	const links = tagsOf(search, 'a')
	assert.equal(links.length, 1)
	assert.match(links[0], /\shref="https:\/\/example\.com\/docs"/)
	assert.match(links[0], /\srel="noopener noreferrer"/)
	assert.match(links[0], /\starget="_blank"/)
	assert.doesNotMatch(search, /<details|<button/)
	const folded = (await render(context, '', '', `[{ id: 'a', title: 'Llamada', detail: 'x', href: '/log' }, { id: 'b', title: 'Otra', detail: 'y', openable: true }]`)).split('<li')
	const [opener] = tagsOf(folded[1], 'a')
	assert.match(opener, /\shref="\/log"/)
	assert.match(opener, /\saria-label="Abrir Llamada"/)
	assert.match(folded[1], /<\/details><div[^>]*>\s*<a\b/, 'beside the details, not inside them')
	assert.doesNotMatch(folded[1].split('</summary>')[0], /<a\b/, 'nothing interactive in the summary')
	assert.match(folded[2], /<\/details><div[^>]*>\s*<button type="button" aria-label="Abrir Otra"/)
})

test('an openable step is a button in its title', { timeout: 30_000 }, async (context) => {
	const html = await render(context, '', '', `[{ id: 'a', title: 'Abrir resultado', status: 'done', openable: true }]`)
	assert.match(html, /<button type="button" class="[^"]*\bunderline\b[^"]*"[^>]*>\s*Abrir resultado\s*<\/button>/)
	assert.doesNotMatch(html, /<a\b/)
})

test('the region of status holds the summary of the process, and announce=false takes it out', { timeout: 30_000 }, async (context) => {
	assert.match(await render(context), /<p role="status" class="sr-only"[^>]*>En curso: Buscar en la web, paso 2 de 4<\/p>/)
	assert.match(await render(context, '', '', `[{ id: 'a', title: 'Uno', status: 'done' }, { id: 'b', title: 'Dos', status: 'done' }]`), /<p role="status" class="sr-only"[^>]*>Completados los 2 pasos<\/p>/)
	assert.match(await render(context, '', '', `[{ id: 'a', title: 'Uno', status: 'pending' }]`), /<p role="status" class="sr-only"[^>]*><\/p>/, 'it exists, empty, before anything runs')
	assert.doesNotMatch(await render(context, 'bind:announce="false"'), /role="status"/)
	assert.equal([...(await render(context)).matchAll(/role="status"/g)].length, 1, 'one region for the whole list, not one per step')
})

test('class and ui add to the recipe, and the status paints the marker and the title', { timeout: 30_000 }, async (context) => {
	const html = await render(context, "class=\"mine\" bind:ui=\"{ list: 'my-list', marker: 'my-marker', line: 'my-line' }\"")
	assert.match(html, /^<div class="[^"]*\bfont-sans\b[^"]* mine"/)
	assert.match(html, /<ol[^>]*class="[^"]*\blist-none\b[^"]* my-list"/)
	assert.equal([...html.matchAll(/ my-marker"/g)].length, 4)
	assert.equal([...html.matchAll(/ my-line"/g)].length, 4)
	assert.ok(traceTheme().marker().split(' ').includes('size-(--ui-trace-marker-size)'))
	assert.ok(traceStatusTheme({ status: 'running' }).marker().split(' ').includes('tone-primary'))
	assert.ok(traceStatusTheme({ status: 'error' }).title().split(' ').includes('tone-danger'))
	assert.equal(traceStatusTheme({ status: 'done' }).title(), '')
	assert.ok(!('status' in (traceTheme.variants ?? {})), 'the status is not a prop of the list')
})

test('the texts are in the messages, per language, and ui.defaults.trace is validated', () => {
	assert.equal(resolveUIMessages('es').trace.label, 'Pasos')
	assert.equal(resolveUIMessages('en').trace.done, 'Completed')
	assert.equal(resolveUIMessages('pt', { messages: { pt: { trace: { running: 'Em curso' } } } }).trace.running, 'Em curso')
	assert.equal(resolveUIMessages('pt', { messages: { pt: { trace: { running: 'Em curso' } } } }).trace.error, 'Error', 'what is missing falls back to Spanish')
	validateDefaults({ trace: { class: 'app-trace', ui: { marker: 'my-marker' } } })
	assert.throws(() => validateDefaults({ trace: { status: 'done' } }), /trace/)
})
