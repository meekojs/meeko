import assert from 'node:assert/strict'
import test from 'node:test'

import { formatConversationTime } from '../dist/app/utils/message-time.js'
import { attribute, classes, hydrateGroup, renderGroup, tag, tags } from './helpers/group-render.mjs'

const items = [
	{ value: 'ana', label: 'Ana Pérez', preview: '¿Nos vemos a las cinco?', time: '2026-12-04T14:03:00Z', unread: 2 },
	{ value: 'equipo', label: 'Equipo de diseño', preview: 'Subí los márgenes', unread: 120, muted: true, pinned: true },
	{ value: 'luis', label: 'Luis', preview: 'Hasta mañana', typing: true, online: true },
]
const list = (attributes = '', snippets = '') => `<UIConversations bind:items='${JSON.stringify(items).replaceAll("'", '&#39;')}' ${attributes}>${snippets}</UIConversations>`
/** The text of each row, as a screen reader joins it. */
const rows = (html) =>
	[...html.matchAll(/<li\b[\s\S]*?<\/li>/g)].map(([row]) =>
		row
			.replace(/<span aria-hidden="true"[^>]*>[\s\S]*?<\/span>/g, '')
			.replace(/<[^>]+>/g, ' ')
			.replace(/\s+/g, ' ')
			.trim(),
	)

test('UIConversations: each row says who it is, when, the last message and what its marks mean', async (context) => {
	const html = await renderGroup(context, ['Conversations'], list('model="current"'), { script: "const current = signal('ana')" })
	assert.equal(attribute(tag(html, /^<ul\b/), 'aria-label'), 'Conversaciones')
	const [ana, team, luis] = rows(html)
	assert.match(ana, /Ana Pérez .*¿Nos vemos a las cinco\? .*2 mensajes sin leer$/)
	assert.match(team, /Silenciada .*Fijada .*120 mensajes sin leer$/)
	assert.match(luis, /Luis En línea .*Escribiendo…$/)
	assert.ok(!luis.includes('Hasta mañana'), 'who is writing hides the last message')
	assert.ok(html.includes('99+'), 'the count that is seen has a limit')
	assert.deepEqual(
		tags(html, /^<button\b/).map((button) => attribute(button, 'aria-current')),
		['true', undefined, undefined],
	)
})

test('UIConversations: a conversation with a destination is a link', async (context) => {
	const html = await renderGroup(context, ['Conversations'], `<UIConversations model="current" bind:items="[{ value: 'ana', label: 'Ana', href: '/chats/ana' }]" />`, { script: "const current = signal('ana')" })
	const link = tag(html, /^<a\b/)
	assert.equal(attribute(link, 'href'), '/chats/ana')
	assert.equal(attribute(link, 'aria-current'), 'true')
	assert.equal(tags(html, /^<button\b/).length, 0)
})

for (const [name, filter, manual, expected] of [
	['the name, without accents or case', 'PEREZ', false, ['Ana Pérez']],
	['the last message', 'margenes', false, ['Equipo de diseño']],
	['nothing with `manual`, which leaves it to the application', 'perez', true, ['Ana Pérez', 'Equipo de diseño', 'Luis']],
]) {
	test(`UIConversations: the search looks in ${name}`, async (context) => {
		const html = await renderGroup(context, ['Conversations'], list(`filterable model:filter="filter" ${manual ? 'manual' : ''}`), { script: `const filter = signal('${filter}')` })
		assert.equal(attribute(tag(html, /^<input\b/), 'type'), 'search')
		const found = rows(html)
		assert.equal(found.length, expected.length)
		for (const [index, label] of expected.entries()) assert.ok(found[index].includes(label))
	})
}

for (const [name, attributes, snippets, pattern] of [
	['no conversations', 'bind:items="[]"', '', /role="status"[^>]*>No hay conversaciones\./],
	['a search with no results', 'bind:items="[]" model:filter="filter"', '', /role="status"[^>]*>Ninguna conversación coincide\./],
	['a text of its own', 'bind:items="[]" emptyText="Sin chats"', '', />Sin chats</],
	['the empty snippet', 'bind:items="[]"', '<snippet name="empty"><em>Nada</em></snippet>', /<em>Nada<\/em>/],
	['a load in progress', 'loading bind:items="[]"', '', /role="status" aria-label="Cargando/],
]) {
	test(`UIConversations: without rows it shows ${name}`, async (context) => {
		const html = await renderGroup(context, ['Conversations'], `<UIConversations ${attributes}>${snippets}</UIConversations>`, { script: "const filter = signal('zzz')" })
		assert.match(html, pattern)
		assert.equal(tags(html, /^<ul\b/).length, 0)
	})
}

test('UIConversations: choosing a row sets the model and emits `select`, also for the one already chosen', async (context) => {
	const { root, release } = await hydrateGroup(context, ['Conversations'], `<div><output>{log.value}</output>${list('model="current" on:select="(item) => (log.value += item.value + \';\')"')}</div>`, { script: "const current = signal(''); const log = signal('')" })
	const luis = root.querySelectorAll('button')[2]
	luis.click()
	luis.click()
	assert.equal(root.querySelector('output').textContent, 'luis;luis;')
	assert.equal(luis.getAttribute('aria-current'), 'true')
	release()
})

test('UIConversations: class and ui reach their slots', async (context) => {
	const html = await renderGroup(context, ['Conversations'], list(`id="chats" class="mine" bind:ui="{ row: 'my-row', name: 'my-name' }"`))
	const root = tag(html, /^<div\b/)
	assert.equal(attribute(root, 'id'), 'chats')
	assert.ok(classes(root).includes('mine'))
	assert.equal(tags(html, /my-row/).length, items.length)
	assert.equal(tags(html, /my-name/).length, items.length)
})

const actionsSnippet = `<snippet name="actions" params="item"><button type="button" data-action="rename" on:click="() => (log.value += item.value + ';')">Renombrar {item.label}</button></snippet>`
const linkedItems = `[{ value: 'ana', label: 'Ana Pérez', href: '/chats/ana' }, { value: 'luis', label: 'Luis', href: '/chats/luis' }]`

test('UIConversations: without actions nor `hidePicture` a row keeps its markup and classes', async (context) => {
	const html = await renderGroup(context, ['Conversations'], list())
	const [item] = tags(html, /^<li\b/)
	assert.deepEqual(classes(item), ['flex', 'flex-none', '[contain-intrinsic-block-size:auto_4rem]', '[content-visibility:auto]'])
	const row = tag(html, /^<button\b/)
	assert.ok(!classes(row).some((name) => name.includes('conversation')), 'the row does not know about actions')
	assert.equal(tags(html, /data-conversation-actions/).length, 0)
	assert.equal([...html.matchAll(/<li\b[\s\S]*?<\/li>/g)].filter(([row]) => row.includes('Ana Pérez')).length, 1)
	assert.ok(html.includes('AP'), 'the initials of the picture are painted')
})

for (const [name, source] of [
	['a button', list(`model="current"`, actionsSnippet)],
	['a link', `<UIConversations bind:items="${linkedItems}">${actionsSnippet}</UIConversations>`],
]) {
	test(`UIConversations: the actions of a row of ${name} are beside its control, never inside`, async (context) => {
		const { root, release } = await hydrateGroup(context, ['Conversations'], `<div>${source}</div>`, { script: "const current = signal(''); const log = signal('')" })
		const rows = [...root.querySelectorAll('li')]
		assert.ok(rows.length >= 2)
		for (const row of rows) {
			const [control, actions, ...rest] = row.children
			assert.equal(rest.length, 0)
			assert.ok(['A', 'BUTTON'].includes(control.tagName), 'the control of the row comes first')
			assert.ok(actions.hasAttribute('data-conversation-actions'))
			assert.equal(control.querySelectorAll('a, button, input, select, textarea, [tabindex]').length, 0, 'nothing interactive inside the control')
			assert.equal(actions.querySelectorAll('button').length, 1)
			assert.equal(actions.closest('a, button'), null)
		}
		assert.match(rows[0].querySelector('[data-action]').textContent, /Renombrar Ana Pérez/)
		release()
	})
}

test('UIConversations: the actions show with the pointer, with the focus inside and always on a touch screen', async (context) => {
	const html = await renderGroup(context, ['Conversations'], list('', actionsSnippet), { script: "const log = signal('')" })
	const actions = classes(tag(html, /data-conversation-actions/))
	for (const name of ['opacity-0', 'group-hover/conversation:opacity-100', 'group-focus-within/conversation:opacity-100', 'pointer-coarse:opacity-100', 'motion-reduce:transition-none']) assert.ok(actions.includes(name), name)
	assert.ok(classes(tag(html, /^<li\b/)).includes('group/conversation'))
})

test('UIConversations: using an action does not choose the conversation nor emit `select`', async (context) => {
	const { root, release } = await hydrateGroup(context, ['Conversations'], `<div><output>{current.value}|{log.value}</output>${list(`model="current" on:select="(item) => (log.value += 'select ' + item.value + ';')"`, actionsSnippet)}</div>`, { script: "const current = signal(''); const log = signal('')" })
	root.querySelector('[data-action]').click()
	assert.equal(root.querySelector('output').textContent, '|ana;')
	release()
})

test('UIConversations: an action that is a link of its own does not count as choosing the row', async (context) => {
	const { root, release } = await hydrateGroup(context, ['Conversations'], `<div><output>{log.value}</output><UIConversations bind:items="${linkedItems}" on:select="(item) => (log.value += item.value + ';')"><snippet name="actions" params="item"><a href="/editar" data-action="edit">Editar</a></snippet></UIConversations></div>`, { script: "const log = signal('')" })
	// `followsLink` reads the global `Element`, which a browser has.
	const { Element, MouseEvent } = root.ownerDocument.defaultView
	globalThis.Element = Element
	context.after(() => delete globalThis.Element)
	const click = (element) => element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
	click(root.querySelector('[data-action]'))
	assert.equal(root.querySelector('output').textContent, '')
	click(root.querySelector('li > a'))
	assert.equal(root.querySelector('output').textContent, 'ana;')
	release()
})

test('UIConversations: `hidePicture` leaves out the picture and the dot, and the row keeps its name and its marks', async (context) => {
	const html = await renderGroup(context, ['Conversations'], list('hidePicture'))
	assert.ok(!html.includes('AP</span>'), 'no initials')
	assert.equal(tags(html, /class="[^"]*\brelative\b[^"]*\bflex-none\b/).length, 0, 'no box of the picture')
	const [ana, , luis] = rows(html)
	assert.match(ana, /^Ana Pérez .*2 mensajes sin leer$/)
	assert.match(luis, /^Luis En línea .*Escribiendo…$/, 'who is online is still said to a screen reader')
})

test('UIConversations: `hidePicture` also leaves the picture out of the loading rows', async (context) => {
	const shown = await renderGroup(context, ['Conversations'], `<UIConversations loading bind:items="[]" />`)
	const hidden = await renderGroup(context, ['Conversations'], `<UIConversations loading hidePicture bind:items="[]" />`)
	assert.ok(shown.length > hidden.length)
	assert.ok(shown.includes('rounded-full') && !hidden.includes('rounded-full'))
})

const now = Date.parse('2026-12-12T18:00:00Z')
for (const [name, value, timeZone, expected] of [
	['the hour today', '2026-12-12T14:03:00Z', 'UTC', '14:03'],
	['«ayer» yesterday, even a few hours ago', '2026-12-11T23:50:00Z', 'UTC', 'ayer'],
	['the day of the zone and not the one of UTC', '2026-12-12T03:00:00Z', 'America/Santo_Domingo', 'ayer'],
	['the weekday in the last six days', '2026-12-07T10:00:00Z', 'UTC', 'lunes'],
	['the date before that', '2026-12-05T10:00:00Z', 'UTC', '5/12/26'],
	['the date of something in the future', '2026-12-14T10:00:00Z', 'UTC', '14/12/26'],
	['the value as it came when it is not a date', 'pronto', 'UTC', 'pronto'],
]) {
	test(`formatConversationTime writes ${name}`, () => assert.equal(formatConversationTime(value, 'es', timeZone, now), expected))
}
