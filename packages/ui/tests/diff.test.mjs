import assert from 'node:assert/strict'
import test from 'node:test'

import { element, render } from './helpers/render-basic.mjs'

/** The kind `<UIDiff>` gives each line of `diff`, in order. */
async function kinds(context, diff) {
	const html = await render(context, ['Diff'], `<UIDiff label="Cambios" bind:diff="${JSON.stringify(diff).replaceAll('"', "'")}" />`)
	return [...html.matchAll(/data-kind="(\w+)"/g)].map(([, kind]) => kind)
}

const cases = [
	{
		name: 'a removed line that starts with «--» and an added one that starts with «++» inside a hunk',
		diff: ['--- a/query.sql', '+++ b/query.sql', '@@ -1,2 +1,2 @@', '--- old comment', '+++counter', ' select 1'],
		expected: ['file', 'file', 'hunk', 'remove', 'add', 'context'],
	},
	{
		name: 'the headers of a second file after a hunk is complete',
		diff: ['--- a/one', '+++ b/one', '@@ -1 +1 @@', '-a', '+b', '--- a/two', '+++ b/two', '@@ -1 +1 @@', '-c', '+d'],
		expected: ['file', 'file', 'hunk', 'remove', 'add', 'file', 'file', 'hunk', 'remove', 'add'],
	},
	{
		name: 'the lines of a fragment without headers',
		diff: ['-before', '+after', ' same'],
		expected: ['remove', 'add', 'context'],
	},
	{
		name: 'the «no newline» note without counting it as a line of the hunk',
		diff: ['@@ -1 +1 @@', '-a', '\\ No newline at end of file', '+++b'],
		expected: ['hunk', 'remove', 'context', 'add'],
	},
]

for (const { name, diff, expected } of cases) {
	test(`UIDiff classifies ${name}`, async (context) => {
		assert.deepEqual(await kinds(context, diff.join('\n')), expected)
	})
}

// `wrap` is the one of <UICodeBlock>: long lines break instead of scrolling sideways, and the color of a line spans the block.
for (const [attributes, wraps] of [
	['', false],
	['wrap', true],
	['bind:wrap="false"', false],
])
	test(`UIDiff ${attributes || 'by default'} ${wraps ? 'breaks long lines and paints them across the block' : 'keeps each line whole and scrolls sideways'}`, async (context) => {
		const html = await render(context, ['Diff'], `<UIDiff label="Cambios" ${attributes} diff="-antes\n+después" />`)
		const pre = element(html, 'pre')
		const line = /<span class="([^"]*)" data-kind="remove"/.exec(html)[1].split(' ')
		assert.equal(pre.classes.includes('whitespace-pre-wrap'), wraps)
		assert.equal(pre.classes.includes('whitespace-pre'), !wraps, 'one rule for the white space')
		assert.equal(pre.classes.includes('wrap-anywhere'), wraps)
		assert.equal(line.includes('w-full'), wraps)
		assert.equal(line.includes('w-fit'), !wraps)
	})
