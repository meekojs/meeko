import type { FileEvent } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { access, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DidChangeTextDocumentNotification, DidChangeWatchedFilesNotification, DidSaveTextDocumentNotification, FileChangeType } from 'vscode-languageserver/node'

import type { LanguageClient, LanguageClientOptions } from './language-server-client.ts'

import { prepareFrameworkTypeDeclarations } from '../src/framework/type-declarations.ts'
import { languageClient } from './language-server-client.ts'
import { languageProject } from './language-server-workspace.ts'

/**
 * Without the paths to `src/` of the other tests: a check would report the types of the package itself. The
 * generated loader imports `/internal`, which has to be that of this build, not the published Meeko that the
 * tooling of the repository installs.
 */
const tsconfig = '{ "files": [], "compilerOptions": { "paths": { "@meekojs/meeko/internal": ["../../dist/internal.d.ts"] } } }\n'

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

const page = 'app/pages/index.meeko'
const usesShout = (expression = ''): string => `<template><p>{shout("Ada")}${expression}</p></template>\n`
const greetModule = 'export const greet = (name: string) => name\n'
const shoutModule = 'export const shout = (name: string) => greet(name).toUpperCase()\n'
const unknownInShout = (name: string): string => `app/utils/shout.ts:1:40 Cannot find name '${name}'.`

/** What an earlier `meeko dev` left on disk, for the names that those modules had then. */
const oldDeclarations = {
	'.meeko/types/autoimports/client.d.ts': 'import type {} from "../components.js";\nexport {};\ndeclare global {\n  const greet: typeof import("../../../app/utils/greet.js")["greet"];\n  const shout: typeof import("../../../app/utils/shout.js")["shout"];\n}\n',
	'.meeko/types/components.d.ts': 'import type {} from "@meekojs/meeko";\ndeclare module "@meekojs/meeko" {\n  interface ComponentRegistry {\n    readonly "Gone": typeof import("../../app/components/Gone.meeko");\n  }\n}\nexport {};\n',
}

/** The workspaces where the server never writes `.meeko/types`. */
const readOnlyWorkspaces = { untrusted: { trusted: false, diagnostics: true }, 'trusted without the project check': { trusted: true, diagnostics: true, projectContracts: false } } satisfies Record<string, LanguageClientOptions>

/** Writes the files, or removes those without text, and reports `changed` as the editor's watcher does. */
async function changeOnDisk(client: LanguageClient, files: Record<string, string | undefined>, changed = Object.keys(files)): Promise<void> {
	for (const [name, text] of Object.entries(files)) {
		const file = fileURLToPath(client.uri(name))
		if (text === undefined) await rm(file, { recursive: true })
		else {
			await mkdir(dirname(file), { recursive: true })
			await writeFile(file, text)
		}
	}
	await client.connection.sendNotification(DidChangeWatchedFilesNotification.type, { changes: changed.map((name): FileEvent => ({ uri: client.uri(name), type: files[name] === undefined ? FileChangeType.Deleted : FileChangeType.Changed })) })
}

for (const [workspace, options] of Object.entries(readOnlyWorkspaces)) {
	for (const [state, declarations] of Object.entries({ 'without .meeko/types': {}, 'with an old .meeko/types': oldDeclarations })) {
		test(`a renamed autoimport is known, and its old name is not, in a workspace that is ${workspace}, ${state}`, async () => {
			const client = await languageClient({ 'tsconfig.json': tsconfig, ...declarations, [page]: usesShout('{missing}'), 'app/utils/greet.ts': greetModule, 'app/utils/shout.ts': shoutModule }, options)
			try {
				const uri = await client.open(page)
				await client.diagnosed(page, ["Cannot find name 'missing'."])

				await changeOnDisk(client, { 'app/utils/greet.ts': greetModule.replace('greet', 'welcome'), 'app/utils/shout.ts': shoutModule.replace('greet', 'welcome') })
				await client.connection.sendNotification(DidChangeTextDocumentNotification.type, { textDocument: { uri, version: 2 }, contentChanges: [{ text: usesShout('{welcome("Bob")}') }] })
				await client.diagnosed(page, [])

				await changeOnDisk(client, { 'app/utils/shout.ts': shoutModule })
				await client.diagnosed(page, [unknownInShout('greet')])
			} finally {
				await client.dispose()
			}
		})
	}
}

test('an untrusted workspace follows a module that is created, moved with its folder and removed', async () => {
	const client = await languageClient({ 'tsconfig.json': tsconfig, [page]: usesShout(), 'app/utils/shout.ts': shoutModule }, readOnlyWorkspaces.untrusted)
	try {
		await client.open(page)
		await client.diagnosed(page, [unknownInShout('greet')])

		await changeOnDisk(client, { 'app/utils/text/greet.ts': greetModule })
		await client.diagnosed(page, [])

		// The watcher of the editor reports a folder and not the files inside.
		await changeOnDisk(client, { 'app/utils/text': undefined })
		await client.diagnosed(page, [unknownInShout('greet')])
		await changeOnDisk(client, { 'app/utils/words/greet.ts': greetModule }, ['app/utils/words'])
		await client.diagnosed(page, [])
	} finally {
		await client.dispose()
	}
})

test('a correct module has no error in an untrusted workspace where Meeko never generated anything', async () => {
	const client = await languageClient(
		{
			'tsconfig.json': tsconfig,
			[page]: '<template><p>{describe({ label: "Ada" }, { id: 1 })}{missing}</p></template>\n',
			'app/components/Card.meeko': '<script lang="ts">\nconst props = defineProps<{ label: string }>()\n</script>\n<template><p>{props.label}</p></template>\n',
			'app/utils/describe.ts': [
				'import type { ComponentProps as Imported } from "../components/Card.meeko"',
				'export const describe = (props: CardProps & Imported, user: Person): string => `${props.label}${user.id}${import.meta.env.MODE}`',
				'export const users = () => rpc.users.list()',
				'',
			].join('\n'),
			'shared/types/index.ts': 'export type { User as Person } from "./models/user"\n',
			'shared/types/models/user.ts': 'export interface User { readonly id: number }\n',
		},
		readOnlyWorkspaces.untrusted,
	)
	try {
		await client.open(page)
		await client.diagnosed(page, ["Cannot find name 'missing'."])
	} finally {
		await client.dispose()
	}
})

test('an untrusted workspace keeps the autoimports of a module that only its generated types know', async () => {
	const client = await languageClient(
		{
			'tsconfig.json': tsconfig,
			'meeko.config.ts': 'export default { modules: ["./modules/tools"] }\n',
			'modules/tools/greet.ts': greetModule,
			'.meeko/types/autoimports/client.d.ts': 'export {};\ndeclare global {\n  const greet: typeof import("../../../modules/tools/greet.js")["greet"];\n}\n',
			[page]: usesShout('{missing}'),
			'app/utils/shout.ts': shoutModule,
		},
		readOnlyWorkspaces.untrusted,
	)
	try {
		await client.open(page)
		await client.diagnosed(page, ["Cannot find name 'missing'."])
	} finally {
		await client.dispose()
	}
})

test('an untrusted workspace runs nothing of the project and writes nothing in it', async () => {
	const runs = 'import { writeFileSync } from "node:fs"\nwriteFileSync(new URL("./ran.txt", import.meta.url), "yes")\n'
	const client = await languageClient(
		{
			'tsconfig.json': tsconfig,
			'meeko.config.ts': `${runs}export default { modules: ["./modules/tools"] }\n`,
			'vite.config.ts': `${runs}export default {}\n`,
			'modules/tools/index.ts': `${runs}export default { meta: { name: "tools" }, setup() {} }\n`,
			'app/plugins/start.ts': `${runs}export default definePlugin(() => {})\n`,
			'app/utils/greet.ts': `${runs}${greetModule}`,
			'app/utils/shout.ts': shoutModule,
			'app/components/Card.meeko': '<template><p></p></template>\n',
			[page]: usesShout('{missing}'),
		},
		readOnlyWorkspaces.untrusted,
	)
	try {
		const root = fileURLToPath(client.uri('.'))
		const contents = async (): Promise<Record<string, string>> => {
			const entries = await readdir(root, { recursive: true, withFileTypes: true })
			return Object.fromEntries(await Promise.all(entries.map(async (entry) => [join(entry.parentPath, entry.name), entry.isFile() ? await readFile(join(entry.parentPath, entry.name), 'utf8') : 'folder'] as const)))
		}
		const before = await contents()
		const uri = await client.open(page)
		await client.diagnosed(page, ["Cannot find name 'missing'."])
		await client.connection.sendNotification(DidSaveTextDocumentNotification.type, { textDocument: { uri } })
		await client.connection.sendNotification(DidChangeTextDocumentNotification.type, { textDocument: { uri, version: 2 }, contentChanges: [{ text: usesShout() }] })
		await client.diagnosed(page, [])
		assert.deepEqual(await contents(), before)
	} finally {
		await client.dispose()
	}
})

test('a module keeps the types of a namespace that an autoimport folder exports again', async () => {
	const files = {
		'generated/client.ts': 'export namespace Prisma { export interface User { id: number } export const sql = "" }\n',
		'app/utils/database.ts': 'export { Prisma } from "../../generated/client"\n',
		'app/utils/shout.ts': 'export const shout = (name: string) => name\nexport const user: Prisma.User = { id: "1" }\n',
	}
	const client = await languageClient({ 'tsconfig.json': tsconfig, [page]: usesShout(), ...files }, readOnlyWorkspaces.untrusted)
	try {
		await client.open(page)
		await client.diagnosed(page, ["app/utils/shout.ts:2:36 Type 'string' is not assignable to type 'number'."])
	} finally {
		await client.dispose()
	}
})
