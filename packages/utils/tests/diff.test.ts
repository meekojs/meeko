import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

// By its file: what <UIDiff> reads a diff with is not an entry of the package.
import { diffLineKinds } from '../node_modules/@meekojs/ui/dist/app/utils/diff.js'
import { TEXT_DIFF_MAX_CELLS, textDiff } from '../src/helpers/diff'

const NO_NEWLINE = '\\ No newline at end of file'

/** Splits a text into lines that keep their line feed, the way a diff counts them. */
function lineTokens(text: string): string[] {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}

/** Applies a unified diff to `before` as `patch` would, checking each hunk header against its body. */
function applyDiff(before: string, diff: string): string {
	const source = lineTokens(before)
	const lines = diff === '' ? [] : diff.replace(/\n$/, '').split('\n')
	const result: string[] = []
	let position = 0
	for (let index = 0; index < lines.length;) {
		const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@$/.exec(lines[index++]!)
		assert.ok(header, `a hunk header was expected, got ${JSON.stringify(lines[index - 1])}`)
		const [oldStart, oldCount, newCount] = [Number(header[1]), Number(header[2] ?? 1), Number(header[4] ?? 1)]
		const start = oldCount === 0 ? oldStart : oldStart - 1
		result.push(...source.slice(position, start))
		position = start
		let [oldSeen, newSeen] = [0, 0]
		while (oldSeen < oldCount || newSeen < newCount) {
			const line = lines[index++]!
			const text = line.slice(1) + (lines[index] === NO_NEWLINE ? '' : '\n')
			if (lines[index] === NO_NEWLINE) index++
			if (line[0] !== '+') {
				assert.equal(source[position++], text, 'the diff must quote the old text')
				oldSeen++
			}
			if (line[0] !== '-') {
				result.push(text)
				newSeen++
			}
		}
	}
	return [...result, ...source.slice(position)].join('')
}

/** A deterministic random generator, so that a failing case can be repeated. */
function random(seed: number): () => number {
	return () => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
		return seed / 2 ** 32
	}
}

describe('textDiff', () => {
	for (const [name, before, after, options, expected] of [
		['the example of the documentation', 'a\nb\n', 'a\nc\n', undefined, '@@ -1,2 +1,2 @@\n a\n-b\n+c\n'],
		['equal texts as an empty diff', 'a\nb\n', 'a\nb\n', undefined, ''],
		['two empty texts as an empty diff', '', '', undefined, ''],
		['a text written from nothing', '', 'a\nb\n', undefined, '@@ -0,0 +1,2 @@\n+a\n+b\n'],
		['a text erased', 'a\nb\n', '', undefined, '@@ -1,2 +0,0 @@\n-a\n-b\n'],
		['a single line without counts in its header', 'a\n', 'b\n', undefined, '@@ -1 +1 @@\n-a\n+b\n'],
		['a line added after the last one', 'a\n', 'a\nb\n', undefined, '@@ -1 +1,2 @@\n a\n+b\n'],
		['a missing final line feed on both sides', 'a\nb', 'a\nc', undefined, `@@ -1,2 +1,2 @@\n a\n-b\n${NO_NEWLINE}\n+c\n${NO_NEWLINE}\n`],
		['a final line feed that was added', 'a\nb', 'a\nb\n', undefined, `@@ -1,2 +1,2 @@\n a\n-b\n${NO_NEWLINE}\n+b\n`],
		['a final line feed that was removed', 'a\nb\n', 'a\nb', undefined, `@@ -1,2 +1,2 @@\n a\n-b\n+b\n${NO_NEWLINE}\n`],
		['lines that end with CRLF, kept as they are', 'a\r\nb\r\n', 'a\r\nc\r\n', undefined, '@@ -1,2 +1,2 @@\n a\r\n-b\r\n+c\r\n'],
		['CRLF against LF as a change of every line', 'a\r\n', 'a\n', undefined, '@@ -1 +1 @@\n-a\r\n+a\n'],
		['no context around the change', 'a\nb\nc\n', 'a\nx\nc\n', { context: 0 }, '@@ -2 +2 @@\n-b\n+x\n'],
		['one line of context', 'a\nb\nc\nd\ne\n', 'a\nb\nx\nd\ne\n', { context: 1 }, '@@ -2,3 +2,3 @@\n b\n-c\n+x\n d\n'],
		[
			'two changes apart as two blocks',
			'1\n2\n3\n4\n5\n6\n7\n8\n9\n',
			'1\nx\n3\n4\n5\n6\n7\ny\n9\n',
			{ context: 1 },
			'@@ -1,3 +1,3 @@\n 1\n-2\n+x\n 3\n@@ -7,3 +7,3 @@\n 7\n-8\n+y\n 9\n',
		],
		[
			'two changes whose context touches as one block',
			'1\n2\n3\n4\n',
			'x\n2\n3\ny\n',
			{ context: 1 },
			'@@ -1,4 +1,4 @@\n-1\n+x\n 2\n 3\n-4\n+y\n',
		],
	] as const) {
		test(`writes ${name}`, () => {
			assert.equal(textDiff(before, after, options), expected)
		})
	}

	test('rejects a context that is not a non-negative integer', () => {
		for (const context of [-1, 1.5, Number.NaN]) assert.throws(() => textDiff('a\n', 'b\n', { context }), RangeError)
	})

	test('applies back to the new text for any pair of texts and any context', () => {
		const next = random(7)
		const word = () => ['a', 'b', 'c', '-- note', '++i', ''][Math.floor(next() * 6)]!
		for (let round = 0; round < 200; round++) {
			const make = () => Array.from({ length: Math.floor(next() * 12) }, word).join(next() < 0.5 ? '\n' : '\r\n') + (next() < 0.5 ? '\n' : '')
			const [before, after, context] = [make(), make(), Math.floor(next() * 4)]
			assert.equal(applyDiff(before, textDiff(before, after, { context })), after, JSON.stringify({ before, after, context }))
		}
	})

	test('stays correct, with the old and the new block whole, past the limit of its search', () => {
		const side = Math.ceil(Math.sqrt(TEXT_DIFF_MAX_CELLS)) + 1
		const before = Array.from({ length: side }, (_, line) => `old ${line}\n`).join('')
		const after = Array.from({ length: side }, (_, line) => `new ${line}\n`).join('')
		const diff = textDiff(before, after)
		assert.equal(applyDiff(before, diff), after)
		assert.equal(diff.split('\n').filter((line) => line.startsWith('@@')).length, 1)
	})

	test('keeps the lines in common inside a long text that differs in few lines', () => {
		const lines = Array.from({ length: 2000 }, (_, line) => `line ${line}\n`)
		const edited = lines.with(1000, 'edited\n').with(10, 'first\n')
		assert.equal(textDiff(lines.join(''), edited.join(''), { context: 0 }).split('\n').length, 7)
	})

	test('gives <UIDiff> the kind of each line, even for lines that look like file headers', () => {
		const diff = textDiff('-- old\nsame\n', '++i\nsame\n').replace(/\n$/, '')
		assert.deepEqual(diffLineKinds(diff.split('\n')), ['hunk', 'remove', 'add', 'context'])
	})
})
