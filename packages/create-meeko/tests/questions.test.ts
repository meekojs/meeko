import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { askChoices, type GivenChoices } from '../src/questions.ts'

/** A terminal that types the next answer each time something ending in a colon is written. */
function terminal(answers: readonly string[]) {
	const input = new PassThrough()
	const output = Object.assign(new PassThrough(), { isTTY: true })
	const pending = [...answers]
	let written = ''
	output.on('data', (chunk: Buffer) => {
		written += chunk.toString()
		if (!/: $/.test(chunk.toString())) return
		const answer = pending.shift()
		if (answer !== undefined) setImmediate(() => input.write(answer))
	})
	return { input, output, written: () => written }
}

const ask = (given: GivenChoices, answers: readonly string[]) => {
	const streams = terminal(answers)
	return { ...streams, choices: askChoices(given, streams, async () => undefined) }
}

test('asks what the arguments did not say and takes Enter as the default shown', async () => {
	const cases: readonly { name: string; given: GivenChoices; answers: string[]; expected: object; asked: number }[] = [
		{ name: 'everything, with Enter', given: {}, answers: ['\r', '\r', '\r', '\r'], expected: { directory: 'meeko-app', ui: false, i18n: false, docker: false }, asked: 4 },
		{ name: 'yes in Spanish and English', given: {}, answers: ['mi-app\r', 's\r', 'Sí\r', 'y\r'], expected: { directory: 'mi-app', ui: true, i18n: true, docker: true }, asked: 4 },
		{ name: 'only what is missing', given: { directory: 'web', ui: true, docker: true }, answers: ['n\r'], expected: { directory: 'web', ui: true, i18n: false, docker: true }, asked: 1 },
		{ name: 'again after another answer', given: { directory: 'web', ui: false, docker: false }, answers: ['quizá\r', 's\r'], expected: { directory: 'web', ui: false, i18n: true, docker: false }, asked: 2 },
	]
	for (const { name, given, answers, expected, asked } of cases) {
		const { choices, written } = ask(given, answers)

		assert.deepEqual(await choices, expected, name)
		assert.equal(written().match(/\((?:meeko-app|s\/N)\): /g)!.length, asked, name)
	}
})

test('Ctrl+C at any question cancels without choosing anything', async () => {
	for (const answers of [['\x03'], ['mi-app\r', 's\r', '\x03']]) assert.equal(await ask({}, answers).choices, undefined, answers.join(' '))
})

test('a directory that cannot hold the project is rejected before the other questions', async () => {
	const streams = terminal(['ocupado\r'])

	await assert.rejects(
		askChoices({}, streams, async () => Promise.reject(new Error('El destino no está vacío'))),
		/no está vacío/,
	)

	assert.doesNotMatch(streams.written(), /s\/N/)
})
