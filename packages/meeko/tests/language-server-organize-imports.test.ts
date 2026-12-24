import type { TextEdit } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { TextDocument } from 'vscode-languageserver-textdocument'

import type { LanguageProject } from './language-server-workspace.ts'

import { organizeImportsActions } from '../src/language-server/organize-imports.ts'
import { languageProject } from './language-server-workspace.ts'

const files = {
	'Card.meeko': '<template><b>card</b></template>\n',
	'values.ts': 'export const label = "a";\nexport const unused = "b";\nexport const extra = "c";\n',
	'effect.ts': 'export {};\n',
}

const component = (script: string, template = '<template><p>x</p></template>'): string => `<script lang="ts">\n${script}\n</script>\n${template}\n`

describe('language server: organize imports', () => {
	let workspace: LanguageProject

	before(async () => {
		workspace = await languageProject('lsp-organize-', files)
	})

	after(async () => {
		await workspace?.dispose()
	})

	/** The component after applying the action of `kind`, or as it was without one. */
	const run = async (source: string, kind = 'source.organizeImports'): Promise<string> => {
		const opened = await workspace.open('Page.meeko', source)
		const [action] = organizeImportsActions(opened, [kind])
		const edits: TextEdit[] = action?.edit?.changes?.[opened.document.uri] ?? []
		return TextDocument.applyEdits(opened.document, edits)
	}

	test('imports used only in the template are never removed', async () => {
		const source = component('import Card from "./Card.meeko";\nimport { label, unused } from "./values";', '<template><Card /><p title="x">{label}</p></template>')
		assert.equal(await run(source), component('import Card from "./Card.meeko";\nimport { label } from "./values";', '<template><Card /><p title="x">{label}</p></template>'))
	})

	test('an import is kept when the template cannot be read for sure', async () => {
		const templates = [
			"<p>{'x}'.replace(/}/g, label)}</p>",
			'<p title="x">{ "}".replace(/[}]/, label) }</p>',
			'<p>{ "a" /* } */ + label }</p>',
			'<p title="<!--">x</p><p>{label}</p><p title="-->">y</p>',
		]
		for (const template of templates) {
			const source = component('import { label } from "./values";', `<template>${template}</template>`)
			assert.equal(await run(source, 'source.removeUnusedImports'), source, template)
		}
		const tag = component('import Card from "./Card.meeko";', '<template><p title="<!--">x</p><Card /><p title="-->">y</p></template>')
		assert.equal(await run(tag, 'source.removeUnusedImports'), tag)
	})

	test('side-effect imports are neither removed nor moved', async () => {
		const source = component('import { unused } from "./values";\nimport "./effect";\nimport "./Card.meeko";')
		assert.equal(await run(source), component('import "./effect";\nimport "./Card.meeko";'))
	})

	test('sorting keeps the indentation, quotes and missing semicolons of the file', async () => {
		const source = component("\timport { label } from './values'\n\timport Card from './Card.meeko'\n\tconst shown = [label, Card]")
		assert.equal(await run(source, 'source.sortImports'), component("\timport Card from './Card.meeko'\n\timport { label } from './values'\n\tconst shown = [label, Card]"))
	})

	test('removing unused imports does not reorder the others', async () => {
		const source = component('import { label, unused, extra } from "./values";\nimport Card from "./Card.meeko";\nconst shown = [label, extra];')
		assert.equal(await run(source, 'source.removeUnusedImports'), component('import { label, extra } from "./values";\nconst shown = [label, extra];'))
	})

	test('<script> and <script server> are organized on their own', async () => {
		const server = (imports: string): string => `<script server lang="ts">\n${imports}\nexport const title = label;\n</script>\n`
		const source = server('import { unused, label } from "./values";') + component('import { label, unused } from "./values";', '<template><p>{label}{title}</p></template>')
		assert.equal(await run(source), server('import { label } from "./values";') + component('import { label } from "./values";', '<template><p>{label}{title}</p></template>'))
	})

	test('imports already in order give no action', async () => {
		const opened = await workspace.open('Page.meeko', component("import Card from './Card.meeko'\nimport {label} from './values'\n\nconst shown = [label, Card]"))
		assert.deepEqual(organizeImportsActions(opened, ['source']), [])
	})

	test('the actions only exist when the client asks for their kind', async () => {
		const opened = await workspace.open('Page.meeko', component('import { unused } from "./values";'))
		assert.deepEqual(organizeImportsActions(opened, undefined), [])
		assert.deepEqual(organizeImportsActions(opened, ['quickfix']), [])
		assert.deepEqual(
			organizeImportsActions(opened, ['source']).map((action) => action.kind),
			['source.organizeImports', 'source.removeUnusedImports'],
		)
	})
})
