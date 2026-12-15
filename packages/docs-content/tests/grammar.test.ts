// The TextMate grammar of the core with the real ones of TypeScript and HTML that Shiki brings: the core has no
// tokenizer to test it with.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createHighlighterCore } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'

import { meekoLanguages } from '../src/content/highlight'
import { readRepositoryFile } from '../src/content/repository'

const highlighter = createHighlighterCore({
	engine: createOnigurumaEngine(import('shiki/wasm')),
	langs: [import('shiki/langs/typescript.mjs'), import('shiki/langs/html.mjs'), import('shiki/langs/css.mjs'), meekoLanguages(await readRepositoryFile('packages/meeko/syntaxes/meeko.tmLanguage.json'))],
	themes: [{ name: 'plain', type: 'dark', settings: [] }],
})

const typeAtTheEnd: ReadonlyArray<readonly [name: string, markup: string]> = [
	['a type assertion', '<UIIcon bind:name="item.icon as IconName" />'],
	['satisfies', '<UIIcon bind:name="item.icon satisfies IconName" />'],
	['single quotes', "<UIIcon bind:name='item.icon as IconName' />"],
	['an HTML tag', '<input model="query as IconName">'],
	['a custom element', '<x-icon bind:name="item.icon as IconName"></x-icon>'],
	['html', '<p html="item.icon as IconName"></p>'],
	['<render>', '<render snippet="icon" args="item.icon as IconName" />'],
	['<MeekoAwait>', '<MeekoAwait for="item.icon as IconName"></MeekoAwait>'],
	['a value over several lines', '<UIIcon\n\tbind:name="pick(\n\t\titem.icon\n\t) as IconName"\n/>'],
]

for (const [name, markup] of typeAtTheEnd) {
	test(`a type at the end of the value of an attribute does not swallow its closing quote: ${name}`, async () => {
		const lines = (await highlighter).codeToTokensBase(`<template>\n${markup}\n<em class="later">after</em>\n</template>`, { lang: 'meeko', theme: 'plain', includeExplanation: true })
		const scopesOf = (text: string): string[] =>
			lines
				.flat()
				.flatMap((token) => token.explanation ?? [])
				.find(({ content }) => content.trim() === text)
				?.scopes.map(({ scopeName }) => scopeName) ?? []
		assert.ok(scopesOf('IconName').includes('entity.name.type.ts'), scopesOf('IconName').join(' '))
		assert.ok(scopesOf('em').includes('entity.name.tag.html'), scopesOf('em').join(' '))
		assert.ok(!scopesOf('after').includes('meta.embedded.inline.typescript'), scopesOf('after').join(' '))
	})
}
