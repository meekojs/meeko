// The text an adopted translation was made from, found in the Git history of its original: a fake
// history stands in for `git log`, so no repository is read.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { GitVersionReader, UnknownTranslationOrigin } from '../src/db/translations'

import { findTranslationOrigins } from '../src/db/translations'
import { contentHash } from '../src/sources/overlay'

const oldGuide = '# Guía\n\nTexto antiguo.\n'
const oldApi = '# API\n\nPrimera versión.\n'

/** A history of Git with these texts by file, which records every lookup. */
function fakeHistory(files: Readonly<Record<string, readonly string[]>>): GitVersionReader & { readonly lookups: string[] } {
	const lookups: string[] = []
	const read = (file: string, hash: string) => {
		lookups.push(file)
		const text = files[file]?.find((candidate) => contentHash(candidate) === hash)
		return text === undefined ? null : { commit: contentHash(file + text).slice(0, 40), text }
	}
	return Object.assign(read, { lookups })
}

const unknown = (originalId: number, file: string, text: string): UnknownTranslationOrigin => ({ originalId, file, sourceHash: contentHash(text) })

test('the text a translation was made from is found in the history of its original, and what is not there is reported', () => {
	const history = fakeHistory({ 'docs/guia.md': ['# Guía\n\nTexto nuevo.\n', oldGuide], 'docs/api.md': [oldApi] })
	const result = findTranslationOrigins([unknown(1, 'docs/guia.md', oldGuide), unknown(2, 'docs/api.md', '# API\n\nNunca en Git.\n')], history)

	assert.deepEqual(result.found, [{ ...unknown(1, 'docs/guia.md', oldGuide), markdown: oldGuide, commit: contentHash('docs/guia.md' + oldGuide).slice(0, 40) }])
	assert.deepEqual(result.missing, [unknown(2, 'docs/api.md', '# API\n\nNunca en Git.\n')])
})

test('one version of an original wanted by two translations is looked up once', () => {
	const history = fakeHistory({ 'docs/guia.md': [oldGuide] })
	const result = findTranslationOrigins([unknown(1, 'docs/guia.md', oldGuide), unknown(1, 'docs/guia.md', oldGuide)], history)
	assert.deepEqual([result.found.length, history.lookups], [1, ['docs/guia.md']])
})
