import type { Location, WorkspaceEdit } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { UnsavedDocument } from '../src/language-server/rename-requests.ts'
import type { LanguageClient } from './language-server-client.ts'

import { ScriptReferencesRequest, ScriptRenameRequest } from '../src/language-server/rename-requests.ts'
import { languageClient } from './language-server-client.ts'

const files = {
	'app/components/UserCard.meeko': '<template><p>{greet("Ada")}</p></template>\n',
	'app/pages/explicit.meeko': '<script lang="ts">\nimport { greet as hello } from "../utils/greet";\n</script>\n<template><p>{hello("Bob")}</p></template>\n',
	'app/utils/card.ts': 'import UserCard from "../components/UserCard.meeko"\nexport const card = () => UserCard\n',
	'app/utils/cards.ts': 'export const cards = () => [UserCard, greet("Eve")]\n',
	'app/utils/explicit.ts': 'import { shout } from "./shout"\nexport const loud = () => shout("Eve")\n',
	'app/utils/greet.ts': 'const plain = (text: string) => text\nexport function greet(name: string) { return plain(name) }\n',
	'app/utils/hushed.ts': 'import { whisper } from "./whisper"\nexport const hushed = () => whisper("Bob")\n',
	'app/utils/shout.ts': 'export const shout = (text: string) => text.toUpperCase()\n',
	'app/utils/whisper.ts': 'export const whisper = (text: string) => text.toLowerCase()\n',
	'app/utils/whispered.ts': 'export const whispered = () => whisper("Eve")\n',
	'package.json': '{"private":true,"type":"module"}\n',
}

describe('requests on a module of the project', () => {
	let client: LanguageClient
	before(async () => {
		client = await languageClient(files)
	})
	after(async () => client.dispose())

	const rename = (name: string, needle: string, newName: string, documents?: UnsavedDocument[]): Promise<WorkspaceEdit | null> => client.connection.sendRequest(ScriptRenameRequest, { textDocument: { uri: client.uri(name) }, position: client.at(name, needle, 1), newName, ...(documents ? { documents } : {}) })
	const references = (name: string, needle: string): Promise<Location[] | null> => client.connection.sendRequest(ScriptReferencesRequest, { textDocument: { uri: client.uri(name) }, position: client.at(name, needle, 1), context: { includeDeclaration: true } })

	test('the server announces both requests', () => {
		const { scriptReferences, scriptRename } = client.initialized.capabilities.experimental.meeko
		assert.deepEqual({ scriptReferences, scriptRename }, { scriptReferences: true, scriptRename: true })
	})

	test('the references are those of the components and of the modules that TypeScript does not see', async () => {
		// `hello` is the alias that a page gives to the same function.
		const uses = ['app/components/UserCard.meeko:greet', 'app/pages/explicit.meeko:greet', 'app/pages/explicit.meeko:hello', 'app/pages/explicit.meeko:hello']
		assert.deepEqual(client.texts(await references('app/utils/greet.ts', 'greet(')), [...uses, 'app/utils/cards.ts:greet'])
	})

	test('from a declaration or an explicit import, TypeScript misses only the uses by autoimport', async () => {
		assert.deepEqual(client.texts(await references('app/utils/whisper.ts', 'whisper')), ['app/utils/whispered.ts:whisper'])
		assert.deepEqual(client.texts(await references('app/utils/hushed.ts', 'whisper("Bob")')), ['app/utils/whispered.ts:whisper'], 'from an explicit import')
		assert.deepEqual(client.texts(await references('app/utils/card.ts', 'UserCard')), ['app/components/UserCard.meeko:', 'app/utils/cards.ts:UserCard'], 'of a component')
	})

	test('from a use by autoimport, TypeScript misses the declaration and the explicit imports', async () => {
		assert.deepEqual(client.texts(await references('app/utils/whispered.ts', 'whisper("Eve")')), ['app/utils/hushed.ts:whisper', 'app/utils/hushed.ts:whisper', 'app/utils/whisper.ts:whisper'])
		assert.deepEqual(client.texts(await references('app/utils/cards.ts', 'UserCard')), ['app/components/UserCard.meeko:', 'app/utils/card.ts:UserCard', 'app/utils/card.ts:UserCard'], 'of a component')
	})

	test('a rename changes the module, the other modules and the components', async () => {
		const expected = Object.fromEntries((['app/components/UserCard.meeko', 'app/pages/explicit.meeko', 'app/utils/cards.ts', 'app/utils/greet.ts'] as const).map((name) => [name, files[name].replace('greet', 'salute')]))
		assert.deepEqual(client.apply(await rename('app/utils/greet.ts', 'greet(', 'salute')), expected)
		assert.deepEqual(client.apply(await rename('app/utils/cards.ts', 'greet(', 'salute')), expected, 'from a use by autoimport')
	})

	test('a name that no component uses is left to TypeScript', async () => {
		assert.equal(await rename('app/utils/greet.ts', 'plain', 'same'), null)
		assert.deepEqual(await references('app/utils/greet.ts', 'plain'), [])
	})

	test('a name that only the modules use is left to TypeScript if all of them import it', async () => {
		assert.equal(await rename('app/utils/shout.ts', 'shout', 'yell'), null)
		assert.equal(await rename('app/utils/explicit.ts', 'shout("Eve")', 'yell'), null, 'from a use')
	})

	test('a name that a module uses by autoimport is renamed here, also without components', async () => {
		const expected = Object.fromEntries((['app/utils/hushed.ts', 'app/utils/whisper.ts', 'app/utils/whispered.ts'] as const).map((name) => [name, files[name].replace(/\bwhisper\b(?!")/g, 'murmur')]))
		assert.deepEqual(client.apply(await rename('app/utils/whisper.ts', 'whisper', 'murmur')), expected)
		assert.deepEqual(client.apply(await rename('app/utils/whispered.ts', 'whisper("Eve")', 'murmur')), expected, 'from a use by autoimport')
	})

	test('a component used in a module renames its file', async () => {
		assert.deepEqual(client.apply(await rename('app/utils/cards.ts', 'UserCard', 'PersonCard')), {
			'app/components/PersonCard.meeko': files['app/components/UserCard.meeko'],
			'app/utils/card.ts': files['app/utils/card.ts'].replaceAll('UserCard', 'PersonCard'),
			'app/utils/cards.ts': files['app/utils/cards.ts'].replace('UserCard', 'PersonCard'),
		})
	})

	test('a name that another autoimport has is rejected with the reason', async () => {
		await assert.rejects(rename('app/utils/greet.ts', 'greet(', 'cards'), /otro autoimport se llama ya cards/)
	})

	test('a failure of the server is an error, not the null that leaves the rename to TypeScript', async () => {
		const uri = client.uri('app/utils/greet.ts')
		await assert.rejects(client.connection.sendRequest(ScriptRenameRequest, { textDocument: { uri }, position: undefined as never, newName: 'salute' }), /No se pudo renombrar/)
	})

	test('the unsaved modules count only during their request', async () => {
		const name = 'app/utils/greet.ts'
		// The declaration is renamed and not saved, and so is the component that uses it.
		const text = '// draft\nexport function salute(name: string) { return name }\n'
		const card = files['app/components/UserCard.meeko'].replace('greet', 'salute')
		await client.open('app/components/UserCard.meeko', card)
		await client.open(name, text)
		const renamed = client.apply(await rename(name, 'salute', 'welcome', [{ uri: client.uri(name), text }]))
		assert.deepEqual(renamed, { 'app/components/UserCard.meeko': card.replace('salute', 'welcome'), [name]: text.replace('salute', 'welcome') })
		await client.open(name, files[name])
		assert.deepEqual(client.texts(await references(name, 'greet(')), ['app/pages/explicit.meeko:greet', 'app/pages/explicit.meeko:hello', 'app/pages/explicit.meeko:hello', 'app/utils/cards.ts:greet'])
	})
})
