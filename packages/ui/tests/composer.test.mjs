import assert from 'node:assert/strict'
import test from 'node:test'

import { composerTheme } from '../dist/app/components/Composer/theme.js'
import { builtinMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))
const classes = (markup) => (attribute(markup, 'class') ?? '').split(' ')
const flag = (markup, name) => new RegExp(`\\s${name}(?:=""|[\\s>/])`).test(markup)

const render = (context, attributes = '', body = '', script = 'const draft = signal("Hola")') => renderComponent(context, 'Composer', `<Component ${attributes}>${body}</Component>`, { also: ['IconButton'], script })

test('SSR: <UIComposer> is a form with a named textarea of one row and the text of its model', async (context) => {
	const html = await render(context, 'model="draft"')
	const form = tags(html, /^<form/)[0]
	assert.ok(form, 'a form')
	const area = tags(html, /^<textarea/)[0]
	assert.equal(attribute(area, 'aria-label'), 'Mensaje')
	assert.equal(attribute(area, 'rows'), '1')
	assert.match(html, /<textarea[^>]*>Hola<\/textarea>/)
	// The box grows with its text, from the rows to the maximum, and the area does not resize by hand.
	for (const name of ['field-sizing-content', 'resize-none']) assert.ok(classes(area).includes(name), name)
	assert.match(attribute(area, 'class'), /min-h-\[calc\(var\(--ui-composer-rows,1\)\*1lh_\+_var\(--ui-composer-pad-y\)\*2\)\]/)
	assert.match(attribute(area, 'class'), /max-h-\[calc\(var\(--ui-composer-max-rows,8\)\*1lh_\+_var\(--ui-composer-pad-y\)\*2\)\]/)
	// The field is the box of a <UIInputGroup>: its border and focus ring, and the area gives up its own.
	const box = tags(html, /^<div/)[0]
	assert.ok(classes(box).includes('border-ui-border-strong') && classes(box).includes('grid'))
	assert.equal(attribute(box, 'style'), '--ui-composer-rows: 1; --ui-composer-max-rows: 8')
	assert.ok(classes(area).includes('border-0') && classes(area).includes('focus-visible:outline-none'))
})

test('SSR: rows and maxRows set the limits of the growth, and a maximum below the minimum is the minimum', async (context) => {
	const grown = await render(context, 'bind:rows="3" bind:maxRows="12"')
	assert.equal(attribute(tags(grown, /^<textarea/)[0], 'rows'), '3')
	assert.equal(attribute(tags(grown, /^<div/)[0], 'style'), '--ui-composer-rows: 3; --ui-composer-max-rows: 12')
	const inverted = await render(context, 'bind:rows="5" bind:maxRows="2"')
	assert.equal(attribute(tags(inverted, /^<div/)[0], 'style'), '--ui-composer-rows: 5; --ui-composer-max-rows: 5')
})

test('SSR: name, placeholder, maxlength, minlength, required, readonly and disabled go to the textarea, the rest to the form', async (context) => {
	const html = await render(context, 'name="message" placeholder="Escribe" bind:maxlength="500" bind:minlength="2" required readonly disabled label="Tu mensaje" action="/send" method="post" id="composer" data-chat="1"')
	const area = tags(html, /^<textarea/)[0]
	assert.equal(attribute(area, 'name'), 'message')
	assert.equal(attribute(area, 'placeholder'), 'Escribe')
	assert.equal(attribute(area, 'maxlength'), '500')
	assert.equal(attribute(area, 'minlength'), '2')
	assert.equal(attribute(area, 'aria-label'), 'Tu mensaje')
	for (const name of ['required', 'readonly', 'disabled']) assert.ok(flag(area, name), name)
	const form = tags(html, /^<form/)[0]
	for (const [name, value] of [
		['action', '/send'],
		['method', 'post'],
		['id', 'composer'],
		['data-chat', '1'],
	]) {
		assert.equal(attribute(form, name), value, name)
		assert.equal(attribute(area, name), undefined, `${name} is not on the textarea`)
	}
	assert.equal(attribute(form, 'name'), undefined, 'the name is the one of the field')
})

test('SSR: the send button is a named submit button, active before hydration, and disabled with the composer', async (context) => {
	const html = await render(context, '')
	const button = tags(html, /^<button/)[0]
	assert.equal(attribute(button, 'type'), 'submit')
	assert.equal(attribute(button, 'aria-label'), 'Enviar')
	assert.ok(!flag(button, 'disabled'), 'without the script the form must be able to send')
	assert.match(html, /<path d="M8 13V3M4 7l4-4 4 4"/)
	assert.ok(flag(tags(await render(context, 'disabled'), /^<button/)[0], 'disabled'))
	const custom = tags(await render(context, 'sendLabel="Mandar"'), /^<button/)[0]
	assert.equal(attribute(custom, 'aria-label'), 'Mandar')
})

test('SSR: while loading, the button stops the reply and is not a submit button', async (context) => {
	const html = await render(context, 'loading')
	assert.equal(tags(html, /^<button/).length, 1)
	const button = tags(html, /^<button/)[0]
	assert.equal(attribute(button, 'type'), 'button')
	assert.equal(attribute(button, 'aria-label'), 'Detener')
	assert.ok(!flag(button, 'disabled'))
	assert.match(html, /<path d="M5\.25 5\.25h5\.5v5\.5h-5\.5Z"/)
	assert.equal(attribute(tags(await render(context, 'loading stopLabel="Parar"'), /^<button/)[0], 'aria-label'), 'Parar')
	// The field stays editable to write the next message.
	assert.ok(!flag(tags(html, /^<textarea/)[0], 'disabled'))
})

test('SSR: attachments, actions, submit and footer are in their place and absent without them', async (context) => {
	const bare = await render(context, '')
	for (const marker of ['ATTACHED', 'ACTION', 'FOOTER']) assert.ok(!bare.includes(marker), marker)
	assert.ok(!bare.includes('aria-describedby'), 'no hint, no description')
	const body = '<snippet name="attachments"><i>ATTACHED</i></snippet><snippet name="actions"><b>ACTION</b></snippet><snippet name="footer">FOOTER</snippet>'
	const html = await render(context, '', body)
	const order = ['ATTACHED', '<textarea', 'ACTION', '<button', 'FOOTER'].map((text) => html.indexOf(text))
	assert.ok(
		order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])),
		`the zones keep their order: ${order}`,
	)
	// The footer is outside the box and is the description of the field.
	const footer = tags(html, /^<div[^>]*\sid="[^"]*-footer"/)[0]
	assert.ok(footer, 'the footer has an id')
	assert.equal(attribute(tags(html, /^<textarea/)[0], 'aria-describedby'), attribute(footer, 'id'))
	assert.ok(html.indexOf('</textarea>') < html.indexOf('FOOTER') && html.lastIndexOf('</div>', html.indexOf('FOOTER')) > html.indexOf('<button'))
})

test('SSR: the submit snippet replaces the button and receives the state', async (context) => {
	const body = '<snippet name="submit" params="state"><em>{state.loading ? "L" : "-"}{state.canSubmit ? "Y" : "N"}</em></snippet>'
	assert.match(await render(context, 'model="draft"', body), /<em>-Y<\/em>/)
	assert.match(await render(context, 'model="draft" loading', body), /<em>LN<\/em>/)
	assert.match(await render(context, '', body, 'const draft = signal("")'), /<em>-N<\/em>/)
	assert.equal(tags(await render(context, 'model="draft"', body), /^<button/).length, 0, 'the default button is gone')
})

test('SSR: class and ui go to the root and the slots, and size and radius change the box', async (context) => {
	const ui = "{ base: 'my-base', field: 'my-field', attachments: 'my-attachments', input: 'my-input', toolbar: 'my-toolbar', actions: 'my-actions', submit: 'my-submit', footer: 'my-footer' }"
	const body = '<snippet name="attachments">A</snippet><snippet name="actions">B</snippet><snippet name="footer">C</snippet>'
	const html = await render(context, `class="mine" bind:ui="${ui}" size="lg" radius="full"`, body)
	assert.ok(classes(tags(html, /^<form/)[0]).includes('mine'))
	const slots = tags(html, /^<(form|div|textarea)/)
	for (const name of ['base', 'field', 'attachments', 'input', 'toolbar', 'actions', 'submit', 'footer'])
		assert.ok(
			slots.some((markup) => classes(markup).includes(`my-${name}`)),
			name,
		)
	const box = tags(html, /^<div/)[0]
	assert.ok(classes(box).includes('rounded-full') && classes(box).includes('min-h-(--ui-control-height-lg)'))
	assert.ok(classes(box).includes('[--ui-composer-pad-y:var(--ui-space-3)]'))
	assert.ok(classes(tags(await render(context, ''), /^<div/)[0]).includes('rounded-lg'), 'the radius is large by default')
	for (const size of ['sm', 'md', 'lg']) assert.ok(composerTheme({ size }).field().includes('--ui-composer-pad-y'), size)
})

test('the texts of the composer are in every language of the package', () => {
	assert.deepEqual(builtinMessages.es.composer, { label: 'Mensaje', send: 'Enviar', stop: 'Detener' })
	assert.deepEqual(builtinMessages.en.composer, { label: 'Message', send: 'Send', stop: 'Stop' })
})

test('ui.defaults.composer gives class, ui, size and radius, and is validated', () => {
	assert.doesNotThrow(() => validateDefaults({ composer: { class: 'mine', size: 'sm', radius: 'xl', ui: { footer: 'mine' } } }))
	assert.throws(() => validateDefaults({ composer: { size: 'xl' } }), /invalid defaults\.composer\.size/)
	assert.throws(() => validateDefaults({ composer: { variant: 'soft' } }), /unknown option defaults\.composer\.variant/)
})
