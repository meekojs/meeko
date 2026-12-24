import { writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DidChangeTextDocumentNotification, DidChangeWatchedFilesNotification, FileChangeType } from 'vscode-languageserver/node'

import { languageClient } from './language-server-client.ts'

test('renaming an autoimported function on disk leaves no error in the components that reach it through a module', async () => {
	const page = 'app/pages/index.meeko'
	const greet = 'export const greet = (name: string) => name\n'
	const shout = 'export const shout = (name: string) => greet(name).toUpperCase()\n'
	// `missing` marks the first check, so an answer that arrives late is not taken for the second one.
	const template = (expression: string): string => `<template><p>{shout("Ada")}{${expression}}</p></template>\n`
	// Without the paths to `src/` of the other tests: this check would report the types of the package itself.
	const tsconfig = '{ "files": [] }\n'
	const client = await languageClient({ 'tsconfig.json': tsconfig, [page]: template('missing'), 'app/utils/greet.ts': greet, 'app/utils/shout.ts': shout }, { trusted: true, diagnostics: true })
	try {
		// Nothing generated `.meeko/types` before: the server does it after its first check.
		const uri = await client.open(page)
		await client.diagnosed(page, ["Cannot find name 'missing'."])

		const modules = { 'app/utils/greet.ts': greet, 'app/utils/shout.ts': shout }
		for (const [name, text] of Object.entries(modules)) await writeFile(fileURLToPath(client.uri(name)), text.replace('greet', 'welcome'))
		await client.connection.sendNotification(DidChangeTextDocumentNotification.type, { textDocument: { uri, version: 2 }, contentChanges: [{ text: template('welcome("Bob")') }] })
		await client.connection.sendNotification(DidChangeWatchedFilesNotification.type, { changes: Object.keys(modules).map((name) => ({ uri: client.uri(name), type: FileChangeType.Changed })) })
		await client.diagnosed(page, [])
	} finally {
		await client.dispose()
	}
})
