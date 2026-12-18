import assert from 'node:assert/strict'
import test from 'node:test'

import { splitViewTheme } from '../dist/app/theme/index.js'
import { builtinMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, tag, tags } from './helpers/group-render.mjs'
import { renderComponent } from './helpers/render-ssr.mjs'

const snippets = `
	<snippet name="listHeader"><h2>Bandeja</h2></snippet>
	<snippet name="list"><ul><li>Ana</li></ul></snippet>
	<snippet name="detailHeader"><h3>Ana Pérez</h3></snippet>
	<snippet name="detail"><p>Hola</p></snippet>
	<snippet name="detailFooter"><form>Responder</form></snippet>
	<snippet name="empty"><p>Elige una conversación</p></snippet>
`
const view = (attributes, content = snippets) => `<Component listLabel="Conversaciones" detailLabel="Conversación" ${attributes}>${content}</Component>`
const pane = (html, id) => tag(html, new RegExp(`^<section[^>]*id="[^"]*-${id}"`))

test('UISplitView paints a card with two named sections, the list and the detail', async (context) => {
	const html = await renderComponent(context, 'SplitView', view(''))
	const card = tag(html, /^<section\b/)
	assert.ok(classes(card).includes('overflow-hidden'), 'the root is the card, which clips its panes')
	const list = pane(html, 'list')
	const detail = pane(html, 'detail')
	assert.equal(attribute(list, 'aria-label'), 'Conversaciones')
	assert.equal(attribute(detail, 'aria-label'), 'Conversación')
	// Both panes take the focus from code: the one that appears on a narrow screen receives it.
	assert.equal(attribute(list, 'tabindex'), '-1')
	assert.equal(attribute(detail, 'tabindex'), '-1')
	assert.equal(attribute(detail, 'aria-busy'), undefined)
	for (const text of ['Bandeja', 'Ana', 'Ana Pérez', 'Hola', 'Responder']) assert.match(html, new RegExp(`>${text}<`))
	assert.doesNotMatch(html, /Elige una conversación/, 'with something chosen, the detail is not empty')
})

test('UISplitView shows one pane below lg: the list by default, the detail with model:detail', async (context) => {
	const listed = await renderComponent(context, 'SplitView', view(''))
	assert.ok(classes(pane(listed, 'list')).includes('flex'))
	assert.ok(classes(pane(listed, 'detail')).includes('hidden'))
	assert.ok(classes(pane(listed, 'detail')).includes('lg:flex'), 'side by side from lg')
	const shown = await renderComponent(context, 'SplitView', view('model:detail="open"'), { script: 'const open = signal(true)' })
	assert.ok(classes(pane(shown, 'list')).includes('hidden'))
	assert.ok(classes(pane(shown, 'list')).includes('lg:flex'))
	assert.ok(classes(pane(shown, 'detail')).includes('flex'))
	// The button that goes back to the list: only where one pane is shown, and it controls the list.
	const back = tag(shown, /aria-controls="[^"]*-list"/)
	assert.match(shown, new RegExp(`<span[^>]*>${builtinMessages.es.splitView.back}</span></button>`))
	assert.ok(classes(back).includes('lg:hidden'))
})

test('UISplitView `selected`, `loading` and their snippets decide what the detail shows', async (context) => {
	const empty = await renderComponent(context, 'SplitView', view('bind:selected="false"'))
	assert.match(empty, /Elige una conversación/)
	assert.doesNotMatch(empty, />Hola</)
	assert.doesNotMatch(empty, />Ana Pérez</, 'without something chosen the detail has no header of its own')
	assert.ok(tags(empty, /class="[^"]*\blg:hidden\b/).length >= 2, 'its strip stays only for the button that goes back')
	const loading = await renderComponent(context, 'SplitView', view('bind:loading="true"'))
	assert.equal(attribute(pane(loading, 'detail'), 'aria-busy'), 'true')
	assert.match(loading, /role="status"/, 'the markers of UISkeleton announce the loading')
	assert.doesNotMatch(loading, />Hola</)
	const own = await renderComponent(context, 'SplitView', view('bind:loading="true"', `${snippets}<snippet name="loading"><p>Cargando la conversación</p></snippet>`))
	assert.match(own, /Cargando la conversación/)
	assert.doesNotMatch(own, /role="status"/)
})

test('UISplitView `columns`, `padding`, `backLabel` and `ui` reach the card and the panes', async (context) => {
	const html = await renderComponent(context, 'SplitView', view(`columns="balanced" padding="sm" backLabel="Volver a la bandeja" class="h-96" bind:ui="{ body: 'lg:grid-cols-[1fr_2fr]', detailBody: 'p-0', list: 'my-list' }"`))
	const card = tag(html, /^<section\b/)
	assert.ok(classes(card).includes('h-96'))
	assert.ok(classes(card).includes('[--card-padding:var(--ui-card-padding,var(--ui-space-3))]'), 'padding is the one of the card')
	const body = tag(html, /class="[^"]*\bgrid-rows-\[minmax\(0,1fr\)\]/)
	assert.ok(classes(body).includes('lg:grid-cols-[1fr_2fr]'), 'the columns of the app win')
	assert.ok(!classes(body).some((name) => name.startsWith('lg:grid-cols-[minmax')))
	assert.ok(classes(body).includes('p-0'))
	assert.ok(classes(pane(html, 'list')).includes('my-list'))
	assert.ok(tags(html, /class="[^"]*\boverflow-y-auto\b[^"]*\bp-0\b/).length >= 1, 'the body of the detail loses its padding')
	assert.match(html, /Volver a la bandeja<\/span><\/button>/)
})

test('UISplitView: ui.defaults, the recipe and the messages', async () => {
	assert.doesNotThrow(() => validateDefaults({ splitView: { class: 'x', ui: { list: 'y' } } }))
	assert.ok(splitViewTheme().body().includes('lg:grid-cols-[minmax(var(--ui-split-view-list-min-width),0.78fr)_minmax(var(--ui-split-view-detail-min-width),1.22fr)]'))
	assert.ok(splitViewTheme({ columns: 'list-wide' }).body().includes('1.22fr)_minmax'))
	assert.ok(splitViewTheme({ detail: true }).list().includes('hidden'))
	assert.ok(splitViewTheme({ headed: false }).detailHeader().includes('lg:hidden'))
	assert.equal(builtinMessages.es.splitView.back, 'Volver')
	assert.equal(builtinMessages.en.splitView.back, 'Back')
})

test('UISplitView: backIconOnly keeps only the arrow of the button that goes back, named by backLabel', async (context) => {
	const attributes = 'model:detail="open" backLabel="Volver a los chats"'
	const options = { script: 'const open = signal(true)' }
	const full = await renderComponent(context, 'SplitView', view(attributes), options)
	assert.match(full, /<span[^>]*>Volver a los chats<\/span><\/button>/)
	const only = await renderComponent(context, 'SplitView', view(attributes + ' backIconOnly'), options)
	const back = tag(only, /aria-controls="[^"]*-list"/)
	assert.equal(attribute(back, 'aria-label'), 'Volver a los chats')
	assert.equal(attribute(back, 'title'), 'Volver a los chats')
	assert.doesNotMatch(only, />Volver a los chats</, 'no visible text')
	assert.ok(classes(back).includes('lg:hidden') && classes(back).some((value) => value.startsWith('min-w-(--ui-control-height')), 'it is a square icon button')
})
