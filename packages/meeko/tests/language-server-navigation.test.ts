import type { TextDocument } from 'vscode-languageserver-textdocument'
import type { DocumentHighlight, Location } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { DocumentHighlightKind } from 'vscode-languageserver/node'

import type { LanguageProject, OpenedComponent } from './language-server-workspace.ts'

import { documentHighlights, implementation, typeDefinition } from '../src/language-server/navigation.ts'
import { languageProject, locateOnDisk } from './language-server-workspace.ts'

const types = `export interface Greeter {
  greet(name: string): string;
}
export class Formal implements Greeter {
  greet(name: string): string {
    return name;
  }
}
`

const page = `<script lang="ts">
import type { Greeter } from "../shared/greeter";
import { Formal } from "../shared/greeter";
let total = 0;
total = total + 1;
const greeter: Greeter = new Formal();
</script>
<script server lang="ts">
export const title = "Hi";
</script>
<template>
  <section class="card"><p>{total} {title}</p></section>
  <output>{greeter.greet("a")}</output>
</template>
<style>
.card { color: red; }
.card:hover { color: blue; }
</style>
`

describe('language server: highlights, type definitions and implementations', () => {
	let workspace: LanguageProject
	let opened: OpenedComponent

	before(async () => {
		workspace = await languageProject('lsp-navigation-', { 'app/shared/greeter.ts': types, 'app/pages/index.meeko': page })
		opened = await workspace.open('app/pages/index.meeko')
	})

	after(async () => {
		await workspace?.dispose()
	})

	/** Each highlight as `line:text`, with `=` before the writes. */
	const highlighted = (highlights: readonly DocumentHighlight[]): string[] => highlights.map(({ range, kind }) => `${kind === DocumentHighlightKind.Write ? '=' : ''}${range.start.line}:${opened.document.getText(range)}`).sort()
	const highlightsAt = (needle: string, delta = 0, from?: string): string[] => highlighted(documentHighlights(opened.document, opened, opened.at(needle, delta, from)))
	/** The text each location points to, with its file. */
	const targets = (locations: readonly Location[] | undefined): string[] =>
		(locations ?? []).map(({ uri, range }) => {
			const file = uri === opened.document.uri ? opened.component.filename : workspace.file('app/shared/greeter.ts')
			const document: TextDocument = locateOnDisk(file)!.document
			return `${uri.slice(uri.lastIndexOf('/') + 1)}:${document.getText(range)}`
		})

	test('highlights tell the writes of a variable from its reads, in the script and the template', () => {
		assert.deepEqual(highlightsAt('{total}', 1), ['11:total', '4:total', '=3:total', '=4:total'])
	})

	test('page data is highlighted in <script server> and in the template', () => {
		const expected = ['11:title', '=8:title']
		assert.deepEqual(highlightsAt('{title}', 1), expected)
		assert.deepEqual(highlightsAt('title =', 1), expected)
	})

	test('a tag of the template highlights its opening and closing names', () => {
		assert.deepEqual(highlightsAt('</section>', 3), ['11:section', '11:section'])
	})

	test('a class of <style> highlights the selectors that name it', () => {
		assert.deepEqual(highlightsAt('.card {', 2), ['16:.card', '=15:.card'])
	})

	test('the type definition of a template value is its interface', () => {
		assert.deepEqual(targets(typeDefinition(opened, opened.at('{greeter', 1))), ['greeter.ts:Greeter'])
	})

	test('the implementations of an interface method are its classes, never virtual code', () => {
		assert.deepEqual(targets(implementation(opened, opened.at('greet("a")', 1))), ['greeter.ts:greet'])
	})
})
