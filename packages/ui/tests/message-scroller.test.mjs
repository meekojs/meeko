import assert from 'node:assert/strict'
import test from 'node:test'

import { messageScrollerTheme } from '../dist/app/components/MessageScroller/theme.js'
import { messageScrollerArrived, messageScrollerAtEnd, messageScrollerDistance, messageScrollerEnd, messageScrollerFirstVisible, messageScrollerRearm, messageScrollerShift, messageScrollerStart } from '../dist/app/utils/message-scroller.js'
import { resolveUIMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const script = `const messages = [{ id: 'm1', text: 'Hola' }, { id: 'm2', text: 'Qué tal' }, { id: 'm3', text: 'Bien' }]`
const item = `<snippet name="item" params="message, index"><p bind:data-index="index">{message.text}</p></snippet>`
const also = ['IconButton', 'Badge', 'Spinner']
const render = (context, attributes = '', body = item) => renderComponent(context, 'MessageScroller', `<Component bind:items="messages" ${attributes}>${body}</Component>`, { also, script })
/** The opening tag of the first element of the page that mentions `marker`. */
const tagWith = (html, marker) => [...html.matchAll(/<[a-z][^>]*>/g)].map((match) => match[0]).find((tag) => tag.includes(marker))

test('the box is a named log that the keyboard reaches, and paints the history in order', { timeout: 60_000 }, async (context) => {
	const html = await render(context, 'class="h-96" id="chat"')
	const log = tagWith(html, 'role="log"')
	assert.ok(log, 'a role="log"')
	assert.match(log, /\saria-label="Conversación"/, 'the default name is the message')
	assert.match(log, /\saria-live="polite"/)
	assert.match(log, /\stabindex="0"/)
	assert.match(log, /\sdata-position="end"/)
	assert.match(log, /class="[^"]*\bflex-col-reverse\b/, 'at the end: the box whose scroll starts at the end, with no script')
	assert.match(log, /class="[^"]*\boverflow-y-auto\b/, 'the overflow of UIScrollArea')
	assert.match(log, /\[scrollbar-width:thin\]/, 'and its thin scrollbar')
	assert.match(html, /^<div[^>]*\sid="chat"/, 'the attributes go to the root')
	assert.match(html, /^<div[^>]*class="[^"]*\bh-96\b/, 'the class of the instance goes to the root')
	const order = [...html.matchAll(/data-message-id="(\w+)"/g)].map((match) => match[1])
	assert.deepEqual(order, ['m1', 'm2', 'm3'], 'the reading order is the one of the document, oldest first')
	assert.match(html, /<p[^>]*data-index="1"[^>]*>Qué tal<\/p>/)
	assert.match(tagWith(html, 'data-message-id="m1"') ?? '', /^<div/)
	// The list is the single child of the box, and the sentinel does not take part in the reading.
	assert.match(html, /<div[^>]*aria-hidden="true"[^>]*class="[^"]*\babsolute\b/)
	assert.doesNotMatch(html, /data-message-scroller-end|<button/, 'without the script there is no «go to the end» button')
	assert.doesNotMatch(html, /role="status"/, 'nor a loading indicator')
})

test('position="start" begins at the top, labelledBy replaces the label, and the children are the messages', { timeout: 60_000 }, async (context) => {
	const start = await render(context, 'position="start" labelledBy="title"')
	const log = tagWith(start, 'role="log"')
	assert.match(log, /class="[^"]*\bflex-col\b/)
	assert.doesNotMatch(log, /flex-col-reverse/)
	assert.match(log, /\saria-labelledby="title"/)
	assert.doesNotMatch(log, /aria-label=/)
	const children = await renderComponent(context, 'MessageScroller', `<Component label="Soporte"><snippet name="default"><p data-message-id="a">Uno</p><p data-message-id="b">Dos</p></snippet></Component>`, { also })
	assert.match(tagWith(children, 'role="log"'), /\saria-label="Soporte"/)
	assert.deepEqual(
		[...children.matchAll(/data-message-id="(\w+)"/g)].map((match) => match[1]),
		['a', 'b'],
	)
})

test('busy marks the log as busy while a response streams, and an empty snippet fills the box outside the log', { timeout: 60_000 }, async (context) => {
	const busy = await render(context, 'bind:busy="true"')
	assert.match(tagWith(busy, 'role="log"'), /\saria-busy="true"/)
	assert.doesNotMatch(tagWith(await render(context), 'role="log"'), /aria-busy/)
	assert.doesNotMatch(busy, /role="status"/, 'streaming is not the loading of the history')
	const emptyBody = `${item}<snippet name="empty"><p id="hint">Escribe algo</p></snippet>`
	const empty = await renderComponent(context, 'MessageScroller', `<Component bind:items="[]">${emptyBody}</Component>`, { also, script })
	const log = empty.slice(empty.indexOf('role="log"'), empty.indexOf('</div></div>', empty.indexOf('role="log"')))
	assert.doesNotMatch(log, /Escribe algo/, 'the hint is not part of the log: it would be announced as a message')
	assert.match(empty, /<div[^>]*class="[^"]*\binset-0\b[^"]*"[^>]*><p id="hint">Escribe algo<\/p><\/div>/)
	assert.doesNotMatch(await render(context, '', emptyBody), /Escribe algo/, 'with messages it is not painted')
})

test('the key of an item is a property or a function, and loading shows its status', { timeout: 60_000 }, async (context) => {
	const byText = await render(context, 'by="text"')
	assert.deepEqual(
		[...byText.matchAll(/data-message-id="([^"]+)"/g)].map((match) => match[1]),
		['Hola', 'Qué tal', 'Bien'],
	)
	const byFunction = await render(context, `bind:by="(message, index) => 'n' + index"`)
	assert.deepEqual(
		[...byFunction.matchAll(/data-message-id="(\w+)"/g)].map((match) => match[1]),
		['n0', 'n1', 'n2'],
	)
	const loading = await render(context, 'bind:loading="true"')
	assert.match(tagWith(loading, 'role="log"'), /\saria-busy="true"/)
	assert.match(loading, /role="status"[^>]*aria-label="Cargando mensajes anteriores"/)
})

test('the recipe has the box, the list and the tokens', () => {
	const slots = messageScrollerTheme()
	assert.match(slots.scroller(), /\bflex-col-reverse\b/)
	assert.match(slots.list(), /gap-\(--ui-message-scroller-gap\)/)
	assert.match(slots.list(), /py-\(--ui-message-scroller-padding\)/)
	// The sides read their own variable and fall back to the padding of the other sides.
	assert.match(slots.list(), /px-\[var\(--ui-message-scroller-padding-inline,var\(--ui-message-scroller-padding\)\)\]/)
	assert.match(slots.list(), /data-highlighted\]\]:bg-ui-selected/)
	assert.match(messageScrollerTheme({ position: 'start' }).scroller(), /\bflex-col\b/)
	assert.match(messageScrollerTheme({ maxHeight: 'md' }).base(), /max-h-\(--ui-scroll-area-max-height-md\)/)
	assert.match(slots.base(), /\bh-full\b/)
	assert.match(slots.base({ class: 'h-96' }), /\bh-96\b/)
	assert.doesNotMatch(slots.base({ class: 'h-96' }), /\bh-full\b/, 'the class of the instance wins')
})

test('the distance from the end, in a normal box and in a reversed one', () => {
	const normal = { scrollTop: 600, scrollHeight: 1000, clientHeight: 300 }
	assert.equal(messageScrollerDistance(normal, false), 100)
	assert.equal(messageScrollerDistance({ ...normal, scrollTop: 700 }, false), 0)
	assert.equal(messageScrollerDistance({ ...normal, scrollTop: 701 }, false), 0, 'rubber band: never negative')
	const reversed = { scrollTop: -250, scrollHeight: 1000, clientHeight: 300 }
	assert.equal(messageScrollerDistance(reversed, true), 250, 'in a column-reverse box the end is scrollTop 0 and it goes negative upwards')
	assert.equal(messageScrollerDistance({ ...reversed, scrollTop: 0 }, true), 0)
	assert.equal(messageScrollerAtEnd(0), true)
	assert.equal(messageScrollerAtEnd(40), true, 'a few pixels short is the end')
	assert.equal(messageScrollerAtEnd(200), false)
	assert.equal(messageScrollerAtEnd(20, 10), false, 'the tolerance can be given')
	assert.equal(messageScrollerEnd(normal, false), 700)
	assert.equal(messageScrollerEnd(normal, true), 0)
	assert.equal(messageScrollerEnd({ scrollHeight: 200, clientHeight: 300 }, false), 0, 'content that fits has its end at the start')
	assert.equal(messageScrollerStart(normal, false), 0)
	assert.equal(messageScrollerStart(normal, true), -700)
})

test('the first message in view is found by bisection, and a message is put back where it was', () => {
	// Ten messages of a hundred pixels; the top of the box is at 250: the first whose bottom is below it is the third.
	const bottoms = Array.from({ length: 10 }, (_, index) => (index + 1) * 100)
	assert.equal(
		messageScrollerFirstVisible(10, (index) => bottoms[index], 250),
		2,
	)
	assert.equal(
		messageScrollerFirstVisible(10, (index) => bottoms[index], 0),
		0,
	)
	assert.equal(
		messageScrollerFirstVisible(10, (index) => bottoms[index], 1000),
		undefined,
		'every one is above',
	)
	assert.equal(
		messageScrollerFirstVisible(0, () => 0, 0),
		undefined,
		'no messages',
	)
	assert.equal(messageScrollerShift(40, 40), 0)
	assert.equal(messageScrollerShift(40, 40.4), 0, 'under a pixel is rounding')
	assert.equal(messageScrollerShift(40, 340), 300, 'older messages were added above: scroll that much to keep the reader where they were')
	assert.equal(messageScrollerShift(40, 10), -30)
})

for (const [name, before, after, expected] of [
	['older messages were added', 20, 40, true],
	['the load ended without messages (it failed)', 20, 20, false],
	['the list shrank', 20, 10, false],
	['the first page arrived', 0, 20, true],
]) {
	test(`the top is looked at again after a load: ${name} is ${expected}`, () => {
		assert.equal(messageScrollerRearm(before, after), expected)
	})
}

for (const [name, now, before, expected] of [
	['messages after the last one that was there', ['a', 'b', 'c', 'd'], ['a', 'b'], 2],
	['older ones added at the top', ['x', 'y', 'a', 'b'], ['a', 'b'], 0],
	['a list replaced entirely (another conversation)', ['a', 'b'], ['gone'], 0],
	['an empty list that fills in', ['a', 'b'], [], 0],
	['the last message replaced (a typing indicator for the answer)', ['a', 'b', 'answer'], ['a', 'b', 'typing'], 1],
	['the last two replaced and one more added', ['a', 'b', 'x', 'y', 'z'], ['a', 'b', 'c', 'd'], 3],
	['an optimistic message that changed its id', ['a', 'real'], ['a', 'optimistic'], 1],
	['older ones added and the last replaced', ['x', 'a', 'answer'], ['a', 'typing'], 1],
	['a message removed from the middle', ['a', 'c'], ['a', 'b', 'c'], 0],
]) {
	test(`the messages that arrived are the new ones after the last one that stayed: ${name} is ${expected}`, () => {
		assert.equal(messageScrollerArrived(now, before), expected)
	})
}

test('the texts are in Spanish and English, and ui.defaults.messageScroller is validated', () => {
	assert.equal(resolveUIMessages('es').messageScroller.toEnd, 'Ir al final')
	assert.equal(resolveUIMessages('en').messageScroller.toEnd, 'Scroll to latest')
	assert.equal(resolveUIMessages('en').messageScroller.toEndNew, 'Scroll to latest ({count} new)')
	const fr = resolveUIMessages('fr', { messages: { fr: { messageScroller: { toEnd: 'Aller à la fin' } } } }).messageScroller
	assert.equal(fr.toEnd, 'Aller à la fin')
	assert.equal(fr.label, 'Conversación', 'the rest falls back to Spanish')
	validateDefaults({ messageScroller: { class: 'app-chat', position: 'start', maxHeight: 'lg', ui: { list: 'app-list' } } })
	assert.throws(() => validateDefaults({ messageScroller: { position: 'middle' } }), /position/)
	assert.throws(() => validateDefaults({ messageScroller: { ui: { nope: 'x' } } }), /nope/)
})
