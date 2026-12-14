// The code blocks of a translation must be those of its original: the check of the gate of the
// agent and of the health report, with no database.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { addedCodeBlockProblems, codeBlockProblems, codeBlocks, translationCodeProblems } from '../src/content/code-blocks'

const fence = '```'
const block = (code: string, info = 'ts') => `${fence}${info}\n${code}\n${fence}`
const page = (...parts: string[]) => `# Title\n\n${parts.join('\n\nText between blocks.\n\n')}\n`

describe('codeBlockProblems', () => {
	const cases: ReadonlyArray<{ name: string; original: string; translation: string; problems: readonly RegExp[] }> = [
		{ name: 'identical blocks with translated prose pass', original: page(block('const a = 1')), translation: '# Título\n\nOtro texto.\n\n' + block('const a = 1') + '\n', problems: [] },
		{ name: 'a page without code passes', original: '# A\n\nText.\n', translation: '# B\n\nTexto.\n', problems: [] },
		{ name: 'a block of the original that the translation drops is reported', original: page(block('a()'), block('b()')), translation: page(block('a()')), problems: [/has 1 code blocks and the original 2/] },
		{ name: 'a block that the translation adds is reported', original: page(block('a()')), translation: page(block('a()'), block('b()')), problems: [/has 2 code blocks and the original 1/] },
		{ name: 'a translated string is reported with its line', original: page(block("const a = 1\nlog('Hello')")), translation: page(block("const a = 1\nlog('Hola')")), problems: [/^Code block 1 \(line 3\) differs from the original: line 2 of the block is "log\('Hola'\)" and the original's is "log\('Hello'\)"$/] },
		{ name: 'a translated comment is reported too: the comparison is strict', original: page(block('const a = 1 // one')), translation: page(block('const a = 1 // uno')), problems: [/^Code block 1 .* "const a = 1 \/\/ uno" .* "const a = 1 \/\/ one"$/] },
		{ name: 'a block that the translation shortens is reported', original: page(block('a()\nb()')), translation: page(block('a()')), problems: [/line 2 of the block is "" and the original's is "b\(\)"/] },
		{ name: 'a changed language is reported', original: page(block('a()', 'ts')), translation: page(block('a()', 'js')), problems: [/the language is "js" and the original's is "ts"/] },
		{ name: 'every differing block is reported, the equal one is not', original: page(block('a()'), block('b()'), block('c()')), translation: page(block('a()'), block('x()'), block('y()')), problems: [/^Code block 2 /, /^Code block 3 /] },
		{ name: 'blocks inside a list are compared', original: `- Step:\n\n  ${fence}sh\n  pnpm install\n  ${fence}\n`, translation: `- Paso:\n\n  ${fence}sh\n  pnpm add\n  ${fence}\n`, problems: [/^Code block 1 /] },
		{ name: 'a tilde fence is a block, and an indented code block is not', original: '~~~ts\na()\n~~~\n\n    indented()\n', translation: '~~~ts\na()\n~~~\n\n    sangrado()\n', problems: [] },
	]

	for (const { name, original, translation, problems } of cases) {
		test(name, () => {
			const found = codeBlockProblems(original, translation)

			assert.equal(found.length, problems.length, found.join('\n'))
			for (const [index, pattern] of problems.entries()) assert.match(found[index]!, pattern)
		})
	}
})

describe('addedCodeBlockProblems', () => {
	const original = page(block('say("Hola")'), block('b()'))
	const translated = page(block('say("Hello")'), block('b()'))
	const newBlock = page(block('say("Hola")'), block('b()'), block('c()'))
	const cases: ReadonlyArray<{ name: string; before?: string; after: { original: string; translation: string }; problems: readonly RegExp[] }> = [
		{ name: 'code that was already translated does not count against an edit of the prose', after: { original, translation: `${translated}\nMore.\n` }, problems: [] },
		{ name: 'a block that the edit translates is reported', after: { original, translation: page(block('say("Hello")'), block('b() // two')) }, problems: [/^Code block 2 \(line \d+\) differs from the original/] },
		{ name: 'a block that changed in the original must reach the translation', after: { original: page(block('say("Hola", 1)'), block('b()')), translation: translated }, problems: [/^Code block 1 of the original .* changed since it was translated/] },
		{ name: 'a new block of the original that the translation copies passes', after: { original: newBlock, translation: page(block('say("Hello")'), block('b()'), block('c()')) }, problems: [] },
		{ name: 'a new block of the original that the translation lacks is reported', after: { original: newBlock, translation: translated }, problems: [/has 2 code blocks and the original 3/] },
		{ name: 'a translation that already lacked a block may be edited', before: page(block('b()')), after: { original, translation: `${page(block('b()'))}\nMore.\n` }, problems: [] },
		{ name: 'a translation that drops a block is reported', after: { original, translation: page(block('b()')) }, problems: [/has 1 code blocks and the original 2/] },
	]

	for (const { name, before = translated, after, problems } of cases) {
		test(name, () => {
			const found = addedCodeBlockProblems({ original, translation: before }, after)

			assert.equal(found.length, problems.length, found.join('\n'))
			for (const [index, pattern] of problems.entries()) assert.match(found[index]!, pattern)
		})
	}
})

test('codeBlocks reads the language and the line of each fence', () => {
	assert.deepEqual(codeBlocks(`# T\n\n${block('a()', 'ts')}\n\n${block('b', '')}\n`), [
		{ info: 'ts', content: 'a()\n', line: 3 },
		{ info: '', content: 'b\n', line: 7 },
	])
})

test('translationCodeProblems checks each English document against its Spanish original and skips what has none', () => {
	const documents = new Map([
		['docs/a.md', page(block('a()'))],
		['docs/en/a.md', page(block('b()'))],
		['docs/b.md', page(block('a()'))],
		['docs/en/b.md', page(block('a()'))],
		['docs/en/orphan.md', page(block('a()'))],
	])

	assert.deepEqual(
		translationCodeProblems(documents).map((problem) => problem.file),
		['docs/en/a.md'],
	)
})
