import assert from 'node:assert/strict'
import test from 'node:test'

import { brokenLinks, DOCS_URL, entriesInReleasedSections, fixRetiredLinks, parseHunks, versionAt } from './changelog-check.ts'

const changelog = ['# Cambios', '', '## 2.0.0 — 2026-12-12', '', '- Nueva entrada.', '- Otra nueva.', '', '## 1.18.0 — 2026-12-12', '', '- Vieja entrada, con errata.', '- Entrada tardía.', '', '## Fuentes', '', '- Sin versión.'].join('\n')
const released = new Set(['1.18.0'])
const diffOf = (...hunks: [string, ...string[]][]) => hunks.map(([header, ...lines]) => [header, ...lines].join('\n')).join('\n')

test('parses the added lines with their number in the new file and counts the removed ones', () => {
	const hunks = parseHunks(diffOf(['@@ -9 +9,2 @@', '-- Vieja entrada.', '+- Vieja entrada, con errata.', '+- Entrada tardía.']))
	assert.deepEqual(hunks, [
		{
			added: [
				{ line: 9, text: '- Vieja entrada, con errata.' },
				{ line: 10, text: '- Entrada tardía.' },
			],
			removed: 1,
		},
	])
})

test('the section of a line is the last release heading before it, and a heading without a version closes it', () => {
	assert.equal(versionAt(changelog, 5), '2.0.0')
	assert.equal(versionAt(changelog, 10), '1.18.0')
	assert.equal(versionAt(changelog, 15), undefined)
	assert.equal(versionAt(changelog, 1), undefined)
})

const cases: [string, [string, ...string[]], number[]][] = [
	['an entry added to the version being prepared passes', ['@@ -6,0 +6 @@', '+- Otra nueva.'], []],
	['an entry added under a published version fails', ['@@ -10,0 +11 @@', '+- Entrada tardía.'], [11]],
	['a line rewritten under a published version (a typo, a link) passes', ['@@ -10 +10 @@', '-- Vieja entrada.', '+- Vieja entrada, con errata.'], []],
	['a new blank line under a published version passes', ['@@ -10,0 +11 @@', '+'], []],
	['lines added under a heading without a version pass', ['@@ -14,0 +15 @@', '+- Otra fuente.'], []],
]
for (const [name, hunk, lines] of cases) {
	test(`changelog: ${name}`, () => {
		assert.deepEqual(
			entriesInReleasedSections(changelog, parseHunks(diffOf(hunk)), released).map(({ line }) => line),
			lines,
		)
	})
}

test('changelog: the notes of a version released from another branch pass only if its tag has them in that section', () => {
	const hunks = parseHunks(diffOf(['@@ -7,0 +8,4 @@', '+## 1.18.0 — 2026-12-12', '+', '+- Vieja entrada, con errata.', '+- Entrada tardía.']))
	const tagged = ['## 1.18.0 — 2026-12-12', '', '- Vieja entrada, con errata.', '', '## 1.17.0 — 2026-12-10', '', '- Entrada tardía.'].join('\n')
	assert.deepEqual(
		entriesInReleasedSections(changelog, hunks, released, () => tagged).map(({ line }) => line),
		[11],
	)
})

test('a link added to a file that does not exist is reported with its line, and an existing one is not', () => {
	const hunks = parseHunks(diffOf(['@@ -1,0 +1,2 @@', '+Ver [la guía](../../docs/stability.md#a) y [el ejemplo](./existe.md).', '+Ver [la web](https://meekojs.com/docs/stability).']))
	assert.deepEqual(
		brokenLinks(hunks, '/repo/packages/meeko', (path) => path.endsWith('existe.md')),
		[{ line: 1, target: '../../docs/stability.md' }],
	)
})

test('the links to retired docs pages become public URLs and the rest stays as it was', () => {
	const text = 'a [x](../../docs/stability.md#excepciones), [y](../../docs/reference/composables/useform.md), [z](https://example.com/docs/a.md), [w](../../docs/vivo.md)'
	const { text: fixed, fixed: count } = fixRetiredLinks(text, (path) => path.endsWith('vivo.md'), '/repo')
	assert.equal(count, 1)
	assert.equal(fixed, `a [x](${DOCS_URL}stability#excepciones), [y](../../docs/reference/composables/useform.md), [z](https://example.com/docs/a.md), [w](../../docs/vivo.md)`)
})
