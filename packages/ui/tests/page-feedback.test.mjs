import assert from 'node:assert/strict'
import test from 'node:test'

import { hydrateGroup, renderGroup } from './helpers/group-render.mjs'

/** Lets the promises of a click and the effects they cause settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

/** A hydrated <UIPageFeedback> whose `send` records each answer and returns the next of `results`. */
async function answering(context, results) {
	const sent = []
	globalThis.__feedback = (feedback) => {
		sent.push(feedback)
		return results.shift()
	}
	context.after(() => delete globalThis.__feedback)
	const { root } = await hydrateGroup(context, ['PageFeedback'], '<UIPageFeedback bind:send="send" />', { script: 'const send = (feedback) => globalThis.__feedback(feedback)', attach: true })
	await settle()
	return { root, sent, button: (label) => [...root.querySelectorAll('button')].find((candidate) => candidate.textContent.trim() === label) }
}

test('UIPageFeedback asks in the language of the document and waits for the hydration with its buttons disabled', async (context) => {
	const spanish = await renderGroup(context, ['PageFeedback'], '<UIPageFeedback />')
	const english = await renderGroup(context, ['PageFeedback'], '<UIPageFeedback bind:comment="false" />', { locale: 'en' })

	assert.match(spanish, /¿Te ha sido útil\?/)
	assert.match(english, /Was this helpful\?/)
	assert.equal(spanish.match(/<button[^>]*\sdisabled/g)?.length, 2)
	assert.match(spanish, /<textarea/)
	assert.doesNotMatch(english, /<textarea/)
})

test('an answer travels with the comment and the thanks replace the question’s buttons', async (context) => {
	const { root, sent, button } = await answering(context, [true])
	const textarea = root.querySelector('textarea')
	textarea.value = '  Falta un ejemplo '
	textarea.dispatchEvent(new root.ownerDocument.defaultView.Event('input', { bubbles: true }))

	button('No').click()
	await settle()

	assert.deepEqual(sent, [{ helpful: false, comment: 'Falta un ejemplo' }])
	assert.match(root.querySelector('[role="status"]').textContent, /Gracias por tu respuesta/)
	assert.equal(button('No'), undefined)
})

test('an answer that could not be sent says so and can be sent again', async (context) => {
	const { root, sent, button } = await answering(context, [false, true])

	button('Sí').click()
	await settle()
	assert.match(root.querySelector('[role="status"]').textContent, /No se pudo enviar/)

	button('Sí').click()
	await settle()
	assert.deepEqual(sent, [{ helpful: true }, { helpful: true }])
	assert.match(root.querySelector('[role="status"]').textContent, /Gracias/)
})
