import type { FileEvent } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { access, rename, writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DidChangeTextDocumentNotification, DidChangeWatchedFilesNotification, DidSaveTextDocumentNotification, FileChangeType } from 'vscode-languageserver/node'

import { prepareFrameworkTypeDeclarations } from '../src/framework/type-declarations.ts'
import { languageClient } from './language-server-client.ts'
import { languageProject } from './language-server-workspace.ts'

/** Without the paths to `src/` of the other tests: a check would report the types of the package itself. */
const tsconfig = '{ "files": [] }\n'

test('renaming an autoimported function on disk leaves no error in the components that reach it through a module', async () => {
	const page = 'app/pages/index.meeko'
	const greet = 'export const greet = (name: string) => name\n'
	const shout = 'export const shout = (name: string) => greet(name).toUpperCase()\n'
	// `missing` marks the first check, so an answer that arrives late is not taken for the second one.
	const template = (expression: string): string => `<template><p>{shout("Ada")}{${expression}}</p></template>\n`
	const client = await languageClient({ 'tsconfig.json': tsconfig, [page]: template('missing'), 'app/utils/greet.ts': greet, 'app/utils/shout.ts': shout }, { trusted: true, diagnostics: true })
	try {
		// Nothing generated `.meeko/types` before: the server does it after its first check.
		const uri = await client.open(page)
		await client.diagnosed(page, ["Cannot find name 'missing'."])

		const modules = { 'app/utils/greet.ts': greet, 'app/utils/shout.ts': shout }
		for (const [name, text] of Object.entries(modules)) await writeFile(fileURLToPath(client.uri(name)), text.replace('greet', 'welcome'))
		await client.connection.sendNotification(DidChangeTextDocumentNotification.type, { textDocument: { uri, version: 2 }, contentChanges: [{ text: template('welcome("Bob")') }] })
		await client.connection.sendNotification(DidChangeWatchedFilesNotification.type, { changes: Object.keys(modules).map((name): FileEvent => ({ uri: client.uri(name), type: FileChangeType.Changed })) })
		await client.diagnosed(page, [])
	} finally {
		await client.dispose()
	}
})

test('the declaration of a component that appears after the check of a page removes its error', async () => {
	const page = 'app/pages/index.meeko'
	const card = 'app/components/Card.meeko'
	const template = '<template><p>{resolveComponent}</p></template>\n'
	// The saved text of the card does not compile, so nothing declares it while its text is not open.
	const client = await languageClient({ 'tsconfig.json': tsconfig, [page]: template, [card]: '<script lang="ts">\ndefineProps(\n</script>\n<template><p></p></template>\n' }, { trusted: true, diagnostics: true })
	try {
		const uri = await client.open(page)
		const missing = ".meeko/generated/components.ts:6:24 Cannot find module '../../app/components/Card.meeko' or its corresponding type declarations."
		await client.diagnosed(page, [missing])

		await client.open(card, '<template><p></p></template>\n')
		await client.connection.sendNotification(DidSaveTextDocumentNotification.type, { textDocument: { uri } })
		await client.diagnosed(page, [])
	} finally {
		await client.dispose()
	}
})

test('several simultaneous checks generate the declarations of a renamed component', async () => {
	const project = await languageProject('declarations-', { 'app/pages/index.meeko': '<template><p></p></template>\n', 'app/components/Draft.meeko': '<template><p></p></template>\n' })
	try {
		await prepareFrameworkTypeDeclarations(project.root)
		await rename(project.file('app/components/Draft.meeko'), project.file('app/components/Total.meeko'))
		await Promise.all([1, 2, 3].map(() => prepareFrameworkTypeDeclarations(project.root)))
		await access(project.file('.meeko/types/app/components/Total.d.meeko.ts'))
		await assert.rejects(access(project.file('.meeko/types/app/components/Draft.d.meeko.ts')))
	} finally {
		await project.dispose()
	}
})
