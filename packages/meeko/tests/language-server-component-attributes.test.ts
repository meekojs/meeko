import type { MarkupContent } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { LanguageProject, OpenedComponent } from './language-server-workspace.ts'

import { definition, hover } from '../src/language-server/features.ts'
import { sourceRange } from '../src/language-server/locations.ts'
import { languageProject } from './language-server-workspace.ts'

const card = `<script lang="ts">
const props = defineProps<{ title: string; 'aria-label'?: string }>();
</script>
<template><p>{props.title}{props['aria-label']}</p></template>
`

const page = `<script lang="ts">
import * as Card from "../components/Card.meeko";
const label = "a";
</script>
<template>
  <Card bind:aria-label="label" bind:title="label" />
  <p>{label}</p>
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

	test('hover on a prop with a hyphen', () => {
		const found = hover(opened, opened.at('bind:aria-label', 7))
		assert.ok((found?.contents as MarkupContent).value.includes("(property) 'aria-label'?: string"), JSON.stringify(found))
		assert.equal(opened.document.getText(found!.range), 'aria-label')
	})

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
})
