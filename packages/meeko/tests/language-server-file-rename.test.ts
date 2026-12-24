import type { WorkspaceEdit } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DidChangeTextDocumentNotification, RenameRequest, WillRenameFilesRequest } from 'vscode-languageserver/node'

import type { LanguageClient } from './language-server-client.ts'

import { ScriptRenameRequest } from '../src/language-server/rename-requests.ts'
import { languageClient } from './language-server-client.ts'

/** What the client applies when it moves files by their name in the project. */
async function moved(client: LanguageClient, files: Record<string, string>): Promise<Record<string, string>> {
	const edit = await client.connection.sendRequest(WillRenameFilesRequest.type, { files: Object.entries(files).map(([from, to]) => ({ oldUri: client.uri(from), newUri: client.uri(to) })) })
	return edit ? client.apply(edit) : {}
}

async function withClient(files: Record<string, string>, action: (client: LanguageClient) => Promise<void>): Promise<void> {
	const client = await languageClient(files)
	try {
		await action(client)
	} finally {
		await client.dispose()
	}
}

const card = '<template><p></p></template>\n'

test('the server asks for the moves of components, modules and folders', async () => {
	await withClient({ 'app/components/Card.meeko': card }, async (client) => {
		assert.deepEqual(client.initialized.capabilities.workspace?.fileOperations?.willRename?.filters, [
			{ scheme: 'file', pattern: { glob: '**/*.{meeko,ts,mts,js,mjs}', matches: 'file' } },
			{ scheme: 'file', pattern: { glob: '**/*', matches: 'folder' } },
		])
	})
})

test('moving a component updates its tags and the imports that reach it, also from a module', async () => {
	const files = {
		'app/components/Card.meeko': card,
		'app/pages/auto.meeko': '<template><Card></Card></template>\n',
		'app/pages/alias.meeko': '<script lang="ts">\nimport Tile from "@/components/Card.meeko";\n</script>\n<template><Tile /></template>\n',
		'app/pages/relative.meeko': '<script lang="ts">\nimport Card from \'../components/Card.meeko\';\n</script>\n<template><Card></Card></template>\n',
		'app/utils/lazy.ts': 'export const answer = 42\nexport const loadCard = () => import("../components/Card.meeko")\n',
		'app/utils/other.ts': 'import { answer } from "./lazy"\nexport const other = answer\n',
	}
	await withClient(files, async (client) => {
		assert.deepEqual(await moved(client, { 'app/components/Card.meeko': 'app/components/site/Tile.meeko' }), {
			'app/pages/alias.meeko': files['app/pages/alias.meeko'].replace('@/components/Card.meeko', '@/components/site/Tile.meeko'),
			'app/pages/auto.meeko': '<template><SiteTile></SiteTile></template>\n',
			'app/pages/relative.meeko': '<script lang="ts">\nimport SiteTile from \'../components/site/Tile.meeko\';\n</script>\n<template><SiteTile></SiteTile></template>\n',
			'app/utils/lazy.ts': files['app/utils/lazy.ts'].replace('../components/Card.meeko', '../components/site/Tile.meeko'),
		})
	})
})

test('a moved component keeps its own imports working', async () => {
	const files = {
		'app/components/Card.meeko': '<script server lang="ts">\nimport { secret } from "../../server/secret.js";\n</script>\n<script lang="ts">\nimport logo from "./logo.svg?url";\nimport { size } from "./size";\nimport { tone } from "@/theme/tone";\ntype Size = import("./size").Size;\n</script>\n<template><p on:click="() => import(\'./size\')">{logo}{size}{tone}</p></template>\n',
		'app/components/logo.svg': '<svg></svg>\n',
		'app/components/size.ts': 'export type Size = number\nexport const size = 1\n',
		'app/theme/tone.ts': 'export const tone = "dark"\n',
		'server/secret.ts': 'export const secret = 1\n',
	}
	await withClient(files, async (client) => {
		assert.deepEqual(await moved(client, { 'app/components/Card.meeko': 'app/components/site/Card.meeko' }), {
			'app/components/Card.meeko': files['app/components/Card.meeko'].replace('../../server', '../../../server').replaceAll('./size', '../size').replace('./logo.svg', '../logo.svg'),
		})
	})
})

test('moving a module updates only the imports of the components', async () => {
	const files = {
		'app/lib/dates/index.ts': 'export const today = 1\n',
		'app/lib/names.ts': 'export const name = "Ada"\n',
		'app/lib/use.ts': 'import { name } from "./names"\nexport const used = name\n',
		'app/pages/index.meeko': '<script lang="ts">\nimport { name } from "../lib/names.js";\nimport { name as same } from "~/app/lib/names";\nimport { today } from "../lib/dates";\n</script>\n<template><p>{name}{same}{today}</p></template>\n',
	}
	const page = files['app/pages/index.meeko']
	await withClient(files, async (client) => {
		assert.deepEqual(await moved(client, { 'app/lib/names.ts': 'app/people/first.ts' }), { 'app/pages/index.meeko': page.replace('../lib/names.js', '../people/first.js').replace('~/app/lib/names', '~/app/people/first') })
		assert.deepEqual(await moved(client, { 'app/lib/use.ts': 'app/other/use.ts' }), {})
		assert.deepEqual(await moved(client, { 'app/lib/dates/index.ts': 'app/lib/calendar.ts' }), { 'app/pages/index.meeko': page.replace('../lib/dates', '../lib/calendar') })
	})
})

test('a moved module keeps reaching the components it imports', async () => {
	const files = { 'app/components/Card.meeko': card, 'app/lib/name.ts': 'export const name = 1\n', 'app/lib/load.ts': 'import { name } from "./name"\nexport const load = () => [name, import("../components/Card.meeko")]\n' }
	await withClient(files, async (client) => {
		assert.deepEqual(await moved(client, { 'app/lib/load.ts': 'app/lib/cards/load.ts' }), { 'app/lib/load.ts': files['app/lib/load.ts'].replace('../components', '../../components') })
	})
})

test('moving a folder renames the tags of its components and keeps the imports inside it', async () => {
	const files = {
		'app/components/form/Field.meeko': '<script lang="ts">\nimport Label from "./Label.meeko";\nimport { size } from "../size";\n</script>\n<template><Label />{size}<FormLabel /></template>\n',
		'app/components/form/Label.meeko': card,
		'app/components/size.ts': 'export const size = 1\n',
		'app/pages/index.meeko': '<script lang="ts">\nimport { size } from "../components/size";\n</script>\n<template><FormField /><FormLabel />{size}</template>\n',
	}
	await withClient(files, async (client) => {
		assert.deepEqual(await moved(client, { 'app/components/form': 'app/components/entry/fields' }), {
			'app/components/form/Field.meeko': files['app/components/form/Field.meeko'].replace('../size', '../../size').replace('FormLabel', 'EntryFieldsLabel'),
			'app/pages/index.meeko': files['app/pages/index.meeko'].replace('FormField', 'EntryFieldsField').replace('FormLabel', 'EntryFieldsLabel'),
		})
	})
})

test('a move reads the unsaved text of an open component and never touches generated files', async () => {
	await withClient({ 'app/components/Card.meeko': card, 'app/pages/index.meeko': '<template></template>\n', '.meeko/generated/components.ts': 'export const load = () => import("../../app/components/Card.meeko")\n' }, async (client) => {
		await client.open('app/pages/index.meeko', '<template>\n<Card /></template>\n')
		assert.deepEqual(await moved(client, { 'app/components/Card.meeko': 'app/components/Tile.meeko' }), { 'app/pages/index.meeko': '<template>\n<Tile /></template>\n' })
		assert.deepEqual(await moved(client, { '.meeko/generated/components.ts': '.meeko/generated/other.ts' }), {})
	})
})

const page = '<template><Card /></template>\n'
const renameFiles = { 'app/components/Card.meeko': card, 'app/pages/index.meeko': page, 'app/utils/load.ts': 'export const load = () => import("../components/Card.meeko")\n' }
const cardMove = { 'app/components/Card.meeko': 'app/components/Tile.meeko' }

async function renameCard(client: LanguageClient): Promise<WorkspaceEdit | null> {
	const uri = await client.open('app/pages/index.meeko')
	return client.connection.sendRequest(RenameRequest.type, { textDocument: { uri }, position: client.at('app/pages/index.meeko', 'Card', 1), newName: 'Tile' })
}

test('the file that a component rename moves is not edited a second time', async () => {
	await withClient(renameFiles, async (client) => {
		const renamed = client.apply(await renameCard(client))
		assert.equal(renamed['app/utils/load.ts'], renameFiles['app/utils/load.ts'].replace('Card', 'Tile'))
		// As VS Code: the text edits are applied (`load.ts`, without saving) before it announces the move.
		await client.connection.sendNotification(DidChangeTextDocumentNotification.type, { textDocument: { uri: client.uri('app/pages/index.meeko'), version: 2 }, contentChanges: [{ text: renamed['app/pages/index.meeko']! }] })
		assert.deepEqual(await moved(client, cardMove), {})
	})
})

test('a component rename discarded in the preview does not hide a later move of the file', async () => {
	await withClient(renameFiles, async (client) => {
		await renameCard(client)
		assert.deepEqual(await moved(client, cardMove), { 'app/pages/index.meeko': page.replace('Card', 'Tile'), 'app/utils/load.ts': renameFiles['app/utils/load.ts'].replace('Card', 'Tile') })
	})
})

test('a rename that was not applied, without any of its components open, does not hide a later move', async () => {
	await withClient({ ...renameFiles, 'app/utils/card.ts': 'export const card = () => Card\n' }, async (client) => {
		assert.ok(await client.connection.sendRequest(ScriptRenameRequest, { textDocument: { uri: client.uri('app/utils/card.ts') }, position: client.at('app/utils/card.ts', 'Card', 1), newName: 'Tile' }))
		const renamed = await moved(client, cardMove)
		assert.equal(renamed['app/pages/index.meeko'], page.replace('Card', 'Tile'))
		assert.equal(renamed['app/utils/card.ts'], 'export const card = () => Tile\n')
	})
})

test('a rename applied only to modules that are not saved is not applied twice', async () => {
	const files = { 'app/components/Card.meeko': card, 'app/utils/card.ts': 'export const card = () => Card\n' }
	await withClient(files, async (client) => {
		const uri = client.uri('app/utils/card.ts')
		const renamed = client.apply(await client.connection.sendRequest(ScriptRenameRequest, { textDocument: { uri }, position: client.at('app/utils/card.ts', 'Card', 1), newName: 'Tile' }))
		const params = { files: [{ oldUri: client.uri('app/components/Card.meeko'), newUri: client.uri('app/components/Tile.meeko') }], documents: [{ uri, text: renamed['app/utils/card.ts']! }] }
		assert.equal(await client.connection.sendRequest(WillRenameFilesRequest.type, params), null)
	})
})
