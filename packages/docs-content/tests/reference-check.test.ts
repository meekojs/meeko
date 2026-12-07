// The rules of the written pages of the reference, checked over documents as the database holds
// them: what the health report and the gate of the agent run, with small fixture pages.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { autoImportNames, pageSections } from '../src/content/reference'
import { exampleAutoImports, pageExamples, pageOutline, referenceProblems, sectionOrderProblem } from '../src/content/reference-check'
import { createSourceContext, withSourceContext } from '../src/content/repository'
import { fixtureDocuments } from './support/database'

const signal = 'docs/reference/reactivity/signal.md'
const page = fixtureDocuments().get(signal)!

/** The problems of the reference with `changes` over the fixture documents. */
const problemsOf = (changes: Readonly<Record<string, string | null>>) => withSourceContext(createSourceContext(fixtureDocuments(changes)), () => referenceProblems())

/** The problems that are not the taxonomy's wait for the pages the fixture does not have. */
const ownProblems = async (changes: Readonly<Record<string, string | null>> = {}) => (await problemsOf(changes)).filter((problem) => problem.file !== 'packages/docs-content/src/content/reference-taxonomy.json')

test('the sections of the template are the ones a page may write', () => {
	const required = pageSections.filter((section) => !('generated' in section && section.generated))
	const titles = required.map((section) => section.titles[0]!)
	const cases = [
		['the template itself', titles, null],
		['a topic between template sections', [...titles.slice(0, 3), 'Por prop y evento', ...titles.slice(3)], null],
		['a topic before the second section', [...titles.slice(0, 2), 'Por prop y evento', ...titles.slice(3)], /duplicated or out of order|between template sections/],
		['a missing section', titles.slice(0, -1), /sections must include/],
		['a repeated section', [...titles.slice(0, 3), titles[1]!, ...titles.slice(3)], /duplicated or out of order/],
		['a reordered section', [titles[0]!, 'Por prop y evento', titles[2]!, titles[1]!, ...titles.slice(3)], /duplicated or out of order/],
		['a generated section', [titles[0]!, 'Tipo', ...titles.slice(1)], /generated section/],
		['a repeated topic', [...titles.slice(0, 3), 'Por prop y evento', 'Por prop y evento', ...titles.slice(3)], /duplicated or out of order/],
	] as const
	for (const [name, given, expected] of cases) {
		const problem = sectionOrderProblem(given)
		if (expected === null) assert.equal(problem, null, name)
		else assert.match(problem ?? '', expected, name)
	}
})

test('the outline of a page ignores headings and fences inside code blocks', () => {
	const { intro, sections } = pageOutline('Intro.\n\n## Uso\n\n```md\n## No es sección\n```\n\n### Caso\n\n```ts bad\nx\n```\n')
	assert.equal(intro, 'Intro.')
	assert.deepEqual(
		sections.map((section) => [section.title, section.subsections.map((item) => [item.title, item.fences])]),
		[['Uso', [['Caso', ['ts bad']]]]],
	)
})

test('the examples that must compile are the ts fences that are not bad nor marked', () => {
	const body = ['```ts', 'one()', '```', '', '```ts bad', 'two()', '```', '', '<!-- no-check -->', '', '```ts', 'three()', '```', '', '```html', '<p>four</p>', '```', '', '```typescript', 'five()', '```'].join('\n')
	const examples = pageExamples({ body } as Parameters<typeof pageExamples>[0])
	assert.deepEqual(
		examples.map((example) => [example.line, example.code]),
		[
			[2, 'one()'],
			[20, 'five()'],
		],
	)
})

test('a page that follows the template and the taxonomy has no problem', { timeout: 120_000 }, async () => {
	assert.deepEqual(await ownProblems(), [])
})

const rules = [
	['a page outside the folder of its entry', { [signal]: null, 'docs/reference/utils/signal.md': page }, /belongs to no entry of the taxonomy/],
	['a page whose first symbol is another entry', { [signal]: page.replace('"@meekojs/meeko#signal"', '"@meekojs/meeko#computed"') }, /the first symbol must be the one of its entry|belongs to no entry/],
	['a version that is not one', { [signal]: page.replace('since: 1.0.0', 'since: pronto') }, /since must be a version/],
	['a description with a link', { [signal]: page.replace(/^description: .*$/m, 'description: Mira [esto](/docs).') }, /description is one line without links/],
	['a symbol the package does not have', { [signal]: page.replace('"@meekojs/meeko#signal"', '"@meekojs/meeko#noExiste"') }, /noExiste/],
	['a related symbol the package does not have', { [signal]: page.replace('---\n\n', 'related:\n  - "@meekojs/meeko#noExiste"\n---\n\n') }, /related @meekojs\/meeko#noExiste is not a symbol/],
	['a page without its introduction', { [signal]: page.replace('Describe el símbolo en una frase para las pruebas.\n\n', '') }, /starts with its description/],
	['a missing section', { [signal]: page.replace('## Notas\n\nUna nota.\n', '') }, /sections must include/],
	['a generated section written by hand', { [signal]: page.replace('## Notas', '## Tipo\n\nA mano.\n\n## Notas') }, /generated section "Tipo" must not be written/],
	['a mistake without its bad block', { [signal]: page.replace('```ts bad', '```ts') }, /needs a ``` bad block/],
	['a mistake without its good block', { [signal]: page.replace('```ts good', '```ts') }, /needs a ``` good block/],
	['examples without code', { [signal]: page.replace(/```ts\nimport[\s\S]*?```\n/, 'Sin código.\n') }, /"Ejemplos" needs code/],
	['an example that does not compile', { [signal]: page.replace('count.value++;', 'count.value = "texto";') }, /ts example at line \d+: TS2322/],
] as const

for (const [name, changes, expected] of rules) {
	test(`the reference rejects ${name}`, { timeout: 120_000 }, async () => {
		const problems = (await ownProblems(changes)).map((problem) => problem.message)
		assert.ok(
			problems.some((message) => expected.test(message)),
			`${expected}: ${JSON.stringify(problems)}`,
		)
	})
}

test('an example marked no-check is not compiled, and only the pages asked for are checked', { timeout: 120_000 }, async () => {
	const marked = page.replace('```ts\nimport', '<!-- no-check -->\n\n```ts\nimport').replace('count.value++;', 'count.value = "texto";')
	assert.deepEqual(await ownProblems({ [signal]: marked }), [])
	const problems = await withSourceContext(createSourceContext(fixtureDocuments({ [signal]: page.replace('since: 1.0.0', 'since: pronto') })), () => referenceProblems({ files: ['docs/reference/reactivity/computed.md'] }))
	assert.deepEqual(
		problems.filter((problem) => problem.file === signal),
		[],
	)
})

test('the names the examples use without importing them are auto-imported by the package', async () => {
	const names = await autoImportNames()
	for (const name of Object.values(exampleAutoImports).flat()) assert.ok(names.has(name), `${name} is no longer auto-imported: remove it from exampleAutoImports`)
})
