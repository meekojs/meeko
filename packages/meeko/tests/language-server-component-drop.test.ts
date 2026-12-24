import type { CodeAction } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { after, before, describe, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { CodeActionRequest, createConnection, createProtocolConnection, DidOpenTextDocumentNotification, InitializedNotification, InitializeRequest, StreamMessageReader, StreamMessageWriter } from 'vscode-languageserver/node'

import type { LanguageProject } from './language-server-workspace.ts'

import { componentDrop, ComponentDropRequest } from '../src/language-server/component-drop.ts'
import { extractComponentKind } from '../src/language-server/extract-component.ts'
import { startLanguageServer } from '../src/language-server/server.ts'
import { languageProject } from './language-server-workspace.ts'

const page = '<template>\n\t<main class="a">{1}</main>\n</template>\n'

describe('language server: drop a component on the template', () => {
	let workspace: LanguageProject

	before(async () => {
		workspace = await languageProject('lsp-drop-', {
			'app/components/Plain.meeko': '<template><p>a</p></template>\n',
			'app/components/ui/Card.meeko': `<script lang="ts">
const props = defineProps<{ title: string; item: { id: string }; open: boolean; 'data-id': string; onSelect: (id: string) => void; note?: string }>()
const model = defineModel<string>()
const page = defineModel<number>('page')
const last = defineModel<string>('last', { default: '' })
const snippets = defineSnippets<{ default: []; row: [item: string, format: (amount: number, unit: string) => string]; aside?: [] }>()
</script>
<template><section bind:title="props.title"><render snippet="snippets.default" /><render snippet="snippets.row" args="props.item.id, String" /></section></template>
`,
			'app/components/Panel.meeko': '<script lang="ts">\nconst snippets = defineSnippets<{ default?: [] }>()\n</script>\n<template><section><render snippet="snippets.default" /></section></template>\n',
			'app/pages/_parts/user-row.meeko': '<template><p>a</p></template>\n',
			'app/pages/other.meeko': page,
			'app/pages/index.meeko': page,
		})
	})

	after(async () => {
		await workspace?.dispose()
	})

	const card = ['<UiCard', '\ttitle="$1"', '\tbind:item="$2"', '\tbind:open="$3"', '\tbind:data-id="$4"', '\ton:select="$5"', '\tmodel="$6"', '\tmodel:page="$7"', '>', '\t<snippet name="row" params="item, format">$8</snippet>', '\t$0', '</UiCard>'].join('\n')

	const cases: ReadonlyArray<{ name: string; file: string; script?: string; tag: string; import?: string }> = [
		{ name: 'without members', file: 'app/components/Plain.meeko', tag: '<Plain />' },
		{ name: 'with default content', file: 'app/components/Panel.meeko', tag: '<Panel>$0</Panel>' },
		{ name: 'with what it requires', file: 'app/components/ui/Card.meeko', tag: card },
		{ name: 'imported by the script with another name', file: 'app/components/Plain.meeko', script: 'import * as Simple from "../components/Plain.meeko";', tag: '<Simple />' },
		{ name: 'its autoimport name is taken', file: 'app/components/Plain.meeko', script: 'const Plain = 1;', tag: '<Plain2 />', import: 'import * as Plain2 from "../components/Plain.meeko";' },
		{ name: 'outside the autoimports', file: 'app/pages/other.meeko', tag: '' },
	]

	for (const { name, file, script, tag, import: statement } of cases) {
		test(name, { timeout: 120_000 }, async () => {
			const context = await workspace.open('app/pages/index.meeko', script ? `<script lang="ts">\n${script}\n</script>\n${page}` : page)
			const result = componentDrop(context, context.at('<main'), workspace.file(file))
			assert.equal(result?.insertText ?? '', tag)
			const text = TextDocument.applyEdits(context.document, result?.additionalTextEdits ?? [])
			assert.equal(text, statement ? context.document.getText().replace('<script lang="ts">\n', `$&${statement}\n`) : context.document.getText())
		})
	}

	test('only between the nodes of the template and never the file itself', { timeout: 120_000 }, async () => {
		const context = await workspace.open('app/pages/index.meeko', `<script lang="ts">\nconst a = 1;\n</script>\n${page.replace('</main>', '<!-- note --></main>')}`)
		const plain = workspace.file('app/components/Plain.meeko')
		for (const at of [context.at('const'), context.at('class='), context.at('"a"', 1), context.at('{1}', 1), context.at('note'), context.at('</main>', 3)]) assert.equal(componentDrop(context, at, plain), undefined, JSON.stringify(at))
		for (const at of [context.at('{1}'), context.at('</main>'), context.at('</template>')]) assert.equal(componentDrop(context, at, plain)?.insertText, '<Plain />')
		assert.equal(componentDrop(context, context.at('<main'), workspace.file('app/pages/index.meeko')), undefined)
		assert.equal(componentDrop(context, context.at('<main'), workspace.file('app/components/Missing.meeko')), undefined)
	})

	test('on an empty line it takes the indentation of the content around it', { timeout: 120_000 }, async () => {
		const drop = async (template: string): Promise<string | undefined> => {
			const context = await workspace.open('app/pages/index.meeko', template.replace('|', ''))
			return componentDrop(context, context.document.positionAt(template.indexOf('|')), workspace.file('app/components/Plain.meeko'))?.insertText
		}
		for (const [template, expected] of [
			['<template>\n\t<main>\n|\n\t</main>\n</template>\n', '\t\t<Plain />'],
			['<template>\n\t<main>\n\t|\n\t\t<p>a</p>\n\t</main>\n</template>\n', '\t<Plain />'],
			['<template>\r\n  <p>a</p>\r\n|\r\n\r\n</template>\r\n', '  <Plain />'],
			['<template>\n\t<main>\n\t\t|\n\t</main>\n</template>\n', '<Plain />'],
			['<template>\n\t|<main></main>\n</template>\n', '<Plain />'],
		] as const)
			assert.equal(await drop(template), expected, JSON.stringify(template))
	})

	test('the server announces it and answers it, with the extraction', { timeout: 120_000 }, async () => {
		const [toServer, toClient] = [new PassThrough(), new PassThrough()]
		const server = createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient))
		startLanguageServer(server)
		server.listen()
		const client = createProtocolConnection(new StreamMessageReader(toClient), new StreamMessageWriter(toServer))
		client.listen()
		try {
			const { capabilities } = await client.sendRequest(InitializeRequest.type, {
				processId: null,
				rootUri: pathToFileURL(workspace.root).href,
				capabilities: { workspace: { workspaceEdit: { documentChanges: true, resourceOperations: ['create'] } }, textDocument: { codeAction: { disabledSupport: true } } },
				initializationOptions: { trusted: false, warmup: false },
			})
			assert.equal(capabilities.experimental?.meeko?.componentDrop, true)
			assert.ok(typeof capabilities.codeActionProvider === 'object' && capabilities.codeActionProvider.codeActionKinds?.includes(extractComponentKind))
			await client.sendNotification(InitializedNotification.type, {})
			const uri = pathToFileURL(workspace.file('app/pages/index.meeko')).href
			await client.sendNotification(DidOpenTextDocumentNotification.type, { textDocument: { uri, languageId: 'meeko', version: 1, text: page } })
			const position = { line: 1, character: 1 }
			const dropped = await client.sendRequest(ComponentDropRequest, { textDocument: { uri }, position, file: pathToFileURL(workspace.file('app/components/Plain.meeko')).href })
			assert.deepEqual(dropped, { insertText: '<Plain />', additionalTextEdits: [] })
			const actions = (await client.sendRequest(CodeActionRequest.type, { textDocument: { uri }, range: { start: position, end: { line: 2, character: 0 } }, context: { diagnostics: [], only: ['refactor.extract'] } })) as CodeAction[]
			assert.deepEqual(
				actions.map(({ title, kind, disabled }) => ({ title, kind, disabled })),
				[{ title: 'Extraer a un componente', kind: extractComponentKind, disabled: undefined }],
			)
		} finally {
			client.dispose()
			server.dispose()
		}
	})
})
