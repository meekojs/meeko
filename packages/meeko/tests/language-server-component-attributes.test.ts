import type { MarkupContent } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { LanguageProject, OpenedComponent } from './language-server-workspace.ts'

import { definition, hover } from '../src/language-server/features.ts'
import { sourceRange } from '../src/language-server/locations.ts'
import { references } from '../src/language-server/rename.ts'
import { languageProject } from './language-server-workspace.ts'

const card = `<script lang="ts">
const props = defineProps<{ title: string; 'aria-label'?: string }>();
</script>
<template><p>{props.title}{props['aria-label']}</p></template>
`

const page = `<script lang="ts">
import * as Card from "../components/Card.meeko";
const label = "a";
const users = [{ id: "a" }];
const snippets = defineSnippets<{ row: [name: string] }>();
</script>
<template>
  <Card bind:aria-label="label" bind:title="label" />
  <p>{label}</p>
  <Card each:of="users" each:as="user" each:key="user.id + label" title="a" />
  <render each:of="users" each:as="row" each:key="row.id" snippet="snippets.row" args="row.id" />
</template>
`

describe('language server: attributes of a component tag', () => {
	let workspace: LanguageProject
	let opened: OpenedComponent

	before(async () => {
		workspace = await languageProject('lsp-component-attributes-', { 'app/components/Card.meeko': card, 'app/pages/index.meeko': page })
		opened = await workspace.open('app/pages/index.meeko')
	})
	after(() => workspace.dispose())

	const textAt = (range: Parameters<OpenedComponent['document']['getText']>[0]): string => opened.document.getText(range)

	for (const { name, needle, delta, info, text } of [
		{ name: 'a prop with a hyphen', needle: 'bind:aria-label', delta: 7, info: "(property) 'aria-label'?: string", text: 'aria-label' },
		{ name: 'the item in the key of a list', needle: 'user.id', delta: 1, info: 'const user: {', text: 'user' },
		{ name: 'the item in the key of a list of `<render>`', needle: 'each:key="row.id', delta: 10, info: 'const row: {', text: 'row' },
	]) {
		test(`hover on ${name}`, () => {
			const found = hover(opened, opened.at(needle, delta))
			assert.ok((found?.contents as MarkupContent).value.includes(info), JSON.stringify(found))
			assert.equal(textAt(found!.range), text)
		})
	}

	test('a prop with a hyphen leaves the rest of the template with its types', () => {
		const { service } = workspace.project
		assert.deepEqual(service.getSyntacticDiagnostics(opened.component.virtualFilename), [])
		assert.equal(definition(opened, opened.at('{label}', 1))?.length, 1)
	})

	test('a value of the wrong type marks the name of the prop with a hyphen', async () => {
		const wrong = await workspace.open('app/pages/index.meeko', page.replace('bind:aria-label="label"', 'bind:aria-label="5"'))
		try {
			const [found] = workspace.project.service.getSemanticDiagnostics(wrong.component.virtualFilename)
			assert.equal(found?.code, 2322)
			assert.deepEqual(sourceRange(wrong.component, found.start!, found.length!), [wrong.offset('aria-label'), wrong.offset('aria-label', 'aria-label'.length)])
		} finally {
			opened = await workspace.open('app/pages/index.meeko')
		}
	})

	test('the key of a list of components takes part in definition and references', () => {
		assert.deepEqual(
			definition(opened, opened.at('user.id', 1))?.map(({ range }) => range.start),
			[opened.at('each:as="user"', 9)],
		)
		assert.deepEqual(
			references(opened, opened.at('const label', 7), false)?.map(({ range }) => range.start),
			['aria-label="label"', 'title="label"', '{label}', 'id + label'].map((needle) => opened.at(needle, needle.indexOf('label', needle.startsWith('aria') ? 10 : 0))),
		)
	})
})
