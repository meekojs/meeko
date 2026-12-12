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
