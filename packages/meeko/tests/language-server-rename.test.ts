import type { Location, WorkspaceEdit } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { DefinitionRequest, PrepareRenameRequest, ReferencesRequest, RenameRequest } from 'vscode-languageserver/node'

import type { LanguageClient, LanguageClientOptions } from './language-server-client.ts'

import { references } from '../src/language-server/rename.ts'
import { languageClient } from './language-server-client.ts'
import { languageProject } from './language-server-workspace.ts'

const greet = 'export function greet(name: string): string { return name }\n'
const userCard = '<script lang="ts">\nconst { name } = defineProps<{ name: string }>();\n</script>\n<template><p>{greet(name)}</p></template>\n'
const home = '<template>\n  <UserCard name="Ada"></UserCard>\n  <p>{greet("Ada")}</p>\n</template>\n'

const project: Record<string, string> = {
	'app/utils/greet.ts': greet,
	'app/utils/welcome.ts': 'export const welcome = (name: string) => greet(greet(name))\nexport const tools = () => ({ greet })\n',
	'app/utils/explicit.ts': 'import { greet } from "./greet"\nexport const shout = (name: string) => greet(name).toUpperCase()\n',
	'app/components/UserCard.meeko': userCard,
	'app/pages/index.meeko': home,
	'app/pages/explicit.meeko': '<script lang="ts">\nimport UserCard from "../components/UserCard.meeko";\nimport { greet } from "../utils/greet";\n</script>\n<template><UserCard name="Bob"></UserCard><p>{greet("Bob")}</p></template>\n',
}

/** Runs `action` with a server on `files`, always closed. */
async function withClient(files: Record<string, string>, action: (client: LanguageClient) => Promise<void>, options?: LanguageClientOptions): Promise<void> {
	const client = await languageClient(files, options)
	try {
		await action(client)
	} finally {
		await client.dispose()
	}
}

/** Renames what `needle` starts with in a component opened with its text on disk or `text`. */
async function renameAt(client: LanguageClient, name: string, needle: string, newName: string, delta = 1, text?: string): Promise<WorkspaceEdit | null> {
	const uri = await client.open(name, text)
	return client.connection.sendRequest(RenameRequest.type, { textDocument: { uri }, position: client.at(name, needle, delta), newName })
}

async function referencesAt(client: LanguageClient, name: string, needle: string, includeDeclaration = true): Promise<Location[] | null> {
	const uri = await client.open(name)
	return client.connection.sendRequest(ReferencesRequest.type, { textDocument: { uri }, position: client.at(name, needle, 1), context: { includeDeclaration } })
}

test('renaming an autoimported function changes its declaration and every use of the project', async () => {
	await withClient(project, async (client) => {
		assert.deepEqual(client.apply(await renameAt(client, 'app/pages/index.meeko', 'greet("Ada")', 'salute')), {
			'app/components/UserCard.meeko': userCard.replace('greet', 'salute'),
			'app/pages/explicit.meeko': project['app/pages/explicit.meeko']!.replace('{ greet }', '{ salute }').replace('greet("Bob")', 'salute("Bob")'),
			'app/pages/index.meeko': home.replace('greet', 'salute'),
			'app/utils/explicit.ts': 'import { salute } from "./greet"\nexport const shout = (name: string) => salute(name).toUpperCase()\n',
			'app/utils/greet.ts': greet.replace('greet', 'salute'),
			'app/utils/welcome.ts': 'export const welcome = (name: string) => salute(salute(name))\nexport const tools = () => ({ greet: salute })\n',
		})
	})
})

test('renaming an autoimported component renames its file, its tags and its imports', async () => {
	await withClient(project, async (client) => {
		const edit = await renameAt(client, 'app/pages/index.meeko', 'UserCard', 'PersonCard')
		assert.deepEqual(client.apply(edit), {
			'app/components/PersonCard.meeko': userCard,
			'app/pages/explicit.meeko': project['app/pages/explicit.meeko']!.replaceAll('UserCard', 'PersonCard'),
			'app/pages/index.meeko': home.replaceAll('UserCard', 'PersonCard'),
		})
		assert.deepEqual(edit?.documentChanges?.at(-1), { kind: 'rename', oldUri: client.uri('app/components/UserCard.meeko'), newUri: client.uri('app/components/PersonCard.meeko') })
	})
})

test('references cover the uses that a rename changes', async () => {
	await withClient(project, async (client) => {
		const uses = ['app/components/UserCard.meeko:greet', 'app/pages/index.meeko:greet', 'app/utils/explicit.ts:greet', 'app/utils/welcome.ts:greet', 'app/utils/welcome.ts:greet', 'app/utils/welcome.ts:greet', 'app/pages/explicit.meeko:greet'].sort()
		assert.deepEqual(client.texts(await referencesAt(client, 'app/pages/index.meeko', 'greet("Ada")', false)), uses)
		// With the declaration come also the explicit imports, as in TypeScript.
		assert.deepEqual(client.texts(await referencesAt(client, 'app/pages/index.meeko', 'greet("Ada")')), [...uses, 'app/pages/explicit.meeko:greet', 'app/utils/explicit.ts:greet', 'app/utils/greet.ts:greet'].sort())
		const tags = ['app/pages/explicit.meeko:UserCard', 'app/pages/explicit.meeko:UserCard', 'app/pages/explicit.meeko:UserCard', 'app/pages/index.meeko:UserCard', 'app/pages/index.meeko:UserCard']
		for (const page of ['app/pages/index.meeko', 'app/pages/explicit.meeko']) {
			assert.deepEqual(client.texts(await referencesAt(client, page, 'UserCard name', false)), tags, page)
			assert.deepEqual(client.texts(await referencesAt(client, page, 'UserCard name')), ['app/components/UserCard.meeko:', ...tags], page)
		}
	})
})

test('a closing tag renames the component like its opening tag', async () => {
	await withClient(project, async (client) => {
		const uri = await client.open('app/pages/index.meeko')
		const position = client.at('app/pages/index.meeko', '</UserCard>', 4)
		assert.deepEqual(await client.connection.sendRequest(PrepareRenameRequest.type, { textDocument: { uri }, position }), { range: { start: client.at('app/pages/index.meeko', '</UserCard>', 2), end: client.at('app/pages/index.meeko', '</UserCard>', 10) }, placeholder: 'UserCard' })
		const edit = await client.connection.sendRequest(RenameRequest.type, { textDocument: { uri }, position, newName: 'PersonCard' })
		assert.equal(client.apply(edit)['app/pages/index.meeko'], home.replaceAll('UserCard', 'PersonCard'))
	})
})

test('a component imported by the page keeps its file and changes only its local name', async () => {
	await withClient(project, async (client) => {
		assert.deepEqual(client.apply(await renameAt(client, 'app/pages/explicit.meeko', 'UserCard name', 'Card')), {
			'app/pages/explicit.meeko': project['app/pages/explicit.meeko']!.replace('import UserCard', 'import Card').replace('<UserCard', '<Card').replace('</UserCard', '</Card'),
		})
	})
})

test('renaming a component changes its name in types, in `is` and in resolveComponent', async () => {
	const source = '<script lang="ts">\nconst props: UserCardProps = { name: "Ada" };\nconst cards = { UserCard };\nconst lazy = resolveComponent("UserCard");\nconst label = "UserCard";\n</script>\n<template><component is="props.name ? \'UserCard\' : label ? \'UserCard\' : \'div\'" /><component is="UserCard" name="x" />{cards}{lazy}</template>\n'
	await withClient({ ...project, 'app/pages/uses.meeko': source }, async (client) => {
		const renamed = client.apply(await renameAt(client, 'app/pages/index.meeko', 'UserCard', 'PersonCard'))
		assert.equal(renamed['app/pages/uses.meeko'], source.replaceAll('UserCard', 'PersonCard').replace('{ PersonCard }', '{ UserCard: PersonCard }').replace('label = "PersonCard"', 'label = "UserCard"'))
	})
})

test('the folders of a component stay in its name', async () => {
	const files = {
		'app/components/layout/side-nav.meeko': '<template><nav></nav></template>\n',
		'app/components/Panel/Index.meeko': '<template><PanelTitle /></template>\n',
		'app/components/Panel/Title.meeko': '<template><b></b></template>\n',
		'app/pages/index.meeko': '<template><LayoutSideNav /><Panel /><PanelTitle /></template>\n',
	}
	await withClient(files, async (client) => {
		assert.deepEqual(client.apply(await renameAt(client, 'app/pages/index.meeko', 'LayoutSideNav', 'LayoutTopBar')), {
			'app/components/layout/top-bar.meeko': files['app/components/layout/side-nav.meeko'],
			'app/pages/index.meeko': '<template><LayoutTopBar /><Panel /><PanelTitle /></template>\n',
		})
		// `Panel/Index.meeko` takes its name from the folder, which also names the components inside.
		const folder = await renameAt(client, 'app/pages/index.meeko', 'Panel', 'Card')
		assert.deepEqual(client.apply(folder), {
			'app/components/Card/Index.meeko': '<template><CardTitle /></template>\n',
			'app/pages/index.meeko': '<template><LayoutSideNav /><Card /><CardTitle /></template>\n',
		})
		assert.deepEqual(folder?.documentChanges?.at(-1), { kind: 'rename', oldUri: client.uri('app/components/Panel'), newUri: client.uri('app/components/Card') })
		await assert.rejects(renameAt(client, 'app/pages/index.meeko', 'LayoutSideNav', 'TopBar'), /debe empezar por Layout/)
	})
})

test('a rename that would be partial is rejected with its reason', async () => {
	const files = {
		...project,
		'meeko.config.ts': 'export default { extends: ["node_modules/base"] }\n',
		'node_modules/base/app/components/BaseCard.meeko': '<template><p></p></template>\n',
		'node_modules/base/app/utils/base.ts': 'export const baseName = (name: string) => name\n',
		'app/utils/taken.ts': 'export const taken = 1\n',
		'app/pages/index.meeko': '<script lang="ts">\nconst count = signal(0);\nconst props: UserCardProps = { name: baseName("Ada") };\nconst busy = 1;\n</script>\n<template><UserCard bind="props" /><BaseCard /><MeekoLink to="/">{greet("Ada")}{count.value}{busy}</MeekoLink></template>\n',
	}
	await withClient(files, async (client) => {
		const cases: ReadonlyArray<readonly [needle: string, newName: string, reason: RegExp]> = [
			['signal(0)', 'state', /fuera de este proyecto/],
			['baseName(', 'other', /fuera de este proyecto/],
			['BaseCard', 'OtherCard', /capa instalada/],
			['MeekoLink', 'AppLink', /etiqueta de Meeko/],
			['UserCardProps', 'CardProps', /viene de su componente/],
			['greet("Ada")', 'taken', /otro autoimport se llama ya taken/],
			['greet("Ada")', 'busy', /index\.meeko ya usa el nombre busy/],
			['greet("Ada")', 'not valid', /no es un nombre válido/],
			['greet("Ada")', 'class', /no es un nombre válido/],
			['greet("Ada")', 'undefined', /no es un nombre válido/],
			['busy}', 'await', /no es un nombre válido/],
			['UserCard bind', 'BaseCard', /otro autoimport se llama ya BaseCard/],
			['UserCard bind', 'userCard', /empieza por mayúscula/],
		]
		for (const [needle, newName, reason] of cases) await assert.rejects(renameAt(client, 'app/pages/index.meeko', needle, newName), reason, `${needle} → ${newName}`)
	})
})

test('a property is not an autoimport, even with the name of one', async () => {
	const files = {
		'app/utils/title.ts': 'export const title = 1\n',
		'app/utils/user.ts': 'export const name = "Ada"\nexport interface User { name: string }\nexport const user: User = { name }\n',
		'app/pages/index.meeko': '<template><p>{user.name}{name}</p></template>\n',
	}
	await withClient(files, async (client) => {
		assert.deepEqual(client.apply(await renameAt(client, 'app/pages/index.meeko', 'name}', 'title')), {
			'app/pages/index.meeko': '<template><p>{user.title}{name}</p></template>\n',
			'app/utils/user.ts': 'export const name = "Ada"\nexport interface User { title: string }\nexport const user: User = { title: name }\n',
		})
		assert.ok(await renameAt(client, 'app/pages/index.meeko', 'name}', 'class'), 'a property can have the name of a keyword')
	})
})

describe('JavaScript modules, which are not in the program', () => {
	const files = { 'app/utils/greet.ts': 'export const greet = 1\n', 'app/utils/index.ts': 'export * from "./greet"\n', 'app/lib/greet.ts': 'export const greet = 2\n', 'app/pages/index.meeko': '<template>{greet}</template>\n' }
	const cases: ReadonlyArray<readonly [title: string, source: string, renamed: string | RegExp]> = [
		['an import keeps its local name', 'import { greet } from "../utils/greet"\nexport const twice = greet * 2\n', 'import { hello as greet } from "../utils/greet"\nexport const twice = greet * 2\n'],
		['an import with an alias keeps it', 'import { greet as one } from "../utils/greet.js"\n', 'import { hello as one } from "../utils/greet.js"\n'],
		['a module that exports it again', 'export { greet } from "@/utils/greet"\n', 'export { hello as greet } from "@/utils/greet"\n'],
		['an import from a module that exports it again', 'import { greet } from "../utils"\n', 'import { hello as greet } from "../utils"\n'],
		['the same name from another module', 'import { greet } from "./greet"\n', 'import { greet } from "./greet"\n'],
		['a use through the module object', 'import * as utils from "../utils/greet"\nutils.greet\n', /app\/lib\/old\.js usa greet/],
	]
	for (const [title, source, renamed] of cases) {
		test(title, async () => {
			await withClient({ ...files, 'app/lib/old.js': source }, async (client) => {
				const rename = renameAt(client, 'app/pages/index.meeko', 'greet', 'hello')
				if (renamed instanceof RegExp) await assert.rejects(rename, renamed)
				else assert.equal(client.apply(await rename)['app/lib/old.js'] ?? source, renamed)
			})
		})
	}
})

test('a component with a syntax error stops the rename of a name it uses', async () => {
	await withClient({ ...project, 'app/pages/broken.meeko': '<template><p>{greet("x")}</p><b' }, async (client) => {
		await assert.rejects(renameAt(client, 'app/pages/index.meeko', 'greet("Ada")', 'salute'), /app\/pages\/broken\.meeko tiene un error de sintaxis/)
	})
})

test('an unfinished component is not renamed: the positions of its model are not those of its text', async () => {
	const page = '<template><p>{count}</p><p class="</template>\n<script lang="ts">\nconst count = 1\nconst twice = count * 2\n</script>\n'
	await withClient({ 'app/pages/index.meeko': page }, async (client) => {
		for (const needle of ['count}', 'count = 1']) await assert.rejects(renameAt(client, 'app/pages/index.meeko', needle, 'total'), /app\/pages\/index\.meeko tiene un error de sintaxis/, needle)
	})
})

test('a closed component with a byte order mark is edited in its place', async () => {
	const page = '<script lang="ts">\nimport { greet } from "../utils/greet";\n</script>\n<template><UserCard></UserCard>{greet("x")}</template>\n'
	await withClient({ ...project, 'app/pages/marked.meeko': `\uFEFF${page}` }, async (client) => {
		const cases: ReadonlyArray<readonly [name: string, newName: string]> = [
			['greet("Ada")', 'salute("Ada")'],
			['UserCard', 'PersonCard'],
		]
		for (const [needle, renamed] of cases) {
			const [name, newName] = [needle, renamed].map((text) => text.replace(/\(.*/, '')) as [string, string]
			assert.equal(client.apply(await renameAt(client, 'app/pages/index.meeko', needle, newName))['app/pages/marked.meeko'], page.replaceAll(new RegExp(`\\b${name}\\b(?!")`, 'g'), newName), name)
		}
	})
})

describe('a project inside another one', () => {
	const card = '<template><p></p></template>\n'
	const page = '<template><UserCard />{greet()}</template>\n'
	const sources = { 'app/components/UserCard.meeko': card, 'app/pages/index.meeko': page, 'app/utils/greet.ts': 'export const greet = () => 1\n' }
	const inside = (folder: string, files: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(files).map(([name, text]) => [`${folder}/${name}`, text]))
	const renames: ReadonlyArray<readonly [needle: string, newName: string]> = [
		['UserCard', 'PersonCard'],
		['greet()', 'salute'],
	]

	test('an application keeps its own names when the outer one is renamed', async () => {
		await withClient({ ...sources, ...inside('examples/demo', { 'package.json': '{}\n', 'meeko.config.ts': 'export default {}\n', ...sources }) }, async (client) => {
			for (const [needle, newName] of renames) {
				const renamed = client.apply(await renameAt(client, 'app/pages/index.meeko', needle, newName))
				assert.deepEqual(
					Object.keys(renamed).filter((name) => name.startsWith('examples/')),
					[],
					newName,
				)
				assert.equal(Object.keys(renamed).length, 2, newName)
			}
			assert.deepEqual(client.texts(await referencesAt(client, 'app/pages/index.meeko', 'UserCard')), ['app/components/UserCard.meeko:', 'app/pages/index.meeko:UserCard'])
		})
	})

	test('a layer with its own package.json is renamed together with the application that uses it, from either side', async () => {
		const home = '<template><UserCard></UserCard>{greet()}</template>\n'
		await withClient({ 'meeko.config.ts': 'export default { layers: ["layers/base"] }\n', 'app/pages/home.meeko': home, ...inside('layers/base', { 'package.json': '{}\n', ...sources }) }, async (client) => {
			for (const [needle, newName] of renames) {
				const name = needle.replace('()', '')
				const renamed = client.apply(await renameAt(client, 'layers/base/app/pages/index.meeko', needle, newName))
				assert.equal(renamed['app/pages/home.meeko'], home.replaceAll(name, newName), newName)
				assert.equal(renamed['layers/base/app/pages/index.meeko'], page.replace(name, newName), newName)
				assert.deepEqual(client.apply(await renameAt(client, 'app/pages/home.meeko', needle, newName)), renamed, newName)
			}
			assert.deepEqual(client.texts(await referencesAt(client, 'layers/base/app/pages/index.meeko', 'UserCard')), ['app/pages/home.meeko:UserCard', 'app/pages/home.meeko:UserCard', 'layers/base/app/components/UserCard.meeko:', 'layers/base/app/pages/index.meeko:UserCard'])
		})
	})

	test('a component of a layer that the application replaces is renamed only in the layer', async () => {
		await withClient({ 'meeko.config.ts': 'export default { layers: ["layers/base"] }\n', ...sources, ...inside('layers/base', { 'package.json': '{}\n', ...sources }) }, async (client) => {
			assert.deepEqual(Object.keys(client.apply(await renameAt(client, 'layers/base/app/pages/index.meeko', 'UserCard', 'PersonCard'))), ['layers/base/app/components/PersonCard.meeko', 'layers/base/app/pages/index.meeko'])
		})
	})
})

test('a client that cannot rename files gets the reason instead of a partial edit', async () => {
	await withClient(
		project,
		async (client) => {
			const uri = await client.open('app/pages/index.meeko')
			const position = client.at('app/pages/index.meeko', 'UserCard', 1)
			await assert.rejects(client.connection.sendRequest(PrepareRenameRequest.type, { textDocument: { uri }, position }), /no admite renombrar archivos/)
			await assert.rejects(client.connection.sendRequest(RenameRequest.type, { textDocument: { uri }, position, newName: 'PersonCard' }), /no admite renombrar archivos/)
			assert.ok(await renameAt(client, 'app/pages/index.meeko', 'greet("Ada")', 'salute'))
		},
		{ resourceOperations: ['create'] },
	)
})

test('a rename reads the unsaved text of the open components and of the modules the client sends', async () => {
	await withClient(project, async (client) => {
		const card = `<!-- unsaved -->\n${userCard}`
		await client.open('app/components/UserCard.meeko', card)
		const module = `// unsaved\n${greet}`
		const uri = await client.open('app/pages/index.meeko')
		await client.open('app/utils/greet.ts', module)
		const params = { textDocument: { uri }, position: client.at('app/pages/index.meeko', 'greet("Ada")', 1), newName: 'salute', documents: [{ uri: client.uri('app/utils/greet.ts'), text: module }] }
		const renamed = client.apply(await client.connection.sendRequest(RenameRequest.type, params))
		assert.equal(renamed['app/components/UserCard.meeko'], card.replace('greet', 'salute'))
		assert.equal(renamed['app/utils/greet.ts'], module.replace('greet', 'salute'))
	})
})

test('a search does not change the program that gives the diagnostics', async () => {
	const page = 'app/pages/index.meeko'
	// `seed.ts` is a script, not a module: in the program, its names would be global.
	const opened = await languageProject('rename-', { 'tsconfig.json': '{ "files": [] }\n', 'app/utils/greet.ts': greet, [page]: '<template><p>{greet("Ada")}{undeclared}</p></template>\n', 'scripts/seed.ts': '// greet\nvar undeclared = 1\n' })
	try {
		const context = await opened.open(page)
		const messages = (): string[] => opened.project.service.getSemanticDiagnostics(context.component.virtualFilename).map(({ messageText }) => String(messageText))
		const before = messages()
		assert.ok(await opened.project.withUnsaved([], () => references(context, context.at('greet', 1), true)))
		assert.deepEqual(messages(), before)
		assert.deepEqual(before, ["Cannot find name 'undeclared'."])
	} finally {
		await opened.dispose()
	}
})

test('looking for the uses of a component does not search the program again for each file', async () => {
	const pages = Object.fromEntries([1, 2, 3].map((page) => [`app/pages/page-${page}.meeko`, home]))
	const opened = await languageProject('uses-', { ...project, ...pages })
	try {
		const context = await opened.open('app/pages/index.meeko')
		const { service } = opened.project
		let searches = 0
		for (const method of ['findReferences', 'findRenameLocations'] as const) {
			const search = service[method].bind(service) as (...parameters: unknown[]) => never
			service[method] = (...parameters: unknown[]) => {
				searches++
				return search(...parameters)
			}
		}
		// The file, two tags in each of the four pages, and the import and its two tags.
		assert.equal(references(context, context.at('UserCard', 1), true)?.length, 1 + 2 * 4 + 3)
		assert.equal(searches, 0)
	} finally {
		await opened.dispose()
	}
})

test('a module that no component reaches is renamed too, without a tsconfig that lists it', async () => {
	await withClient({ ...project, 'tsconfig.json': '{ "files": [], "references": [] }\n' }, async (client) => {
		const renamed = client.apply(await renameAt(client, 'app/pages/index.meeko', 'greet("Ada")', 'salute'))
		assert.equal(renamed['app/utils/welcome.ts'], 'export const welcome = (name: string) => salute(salute(name))\nexport const tools = () => ({ greet: salute })\n')
		assert.deepEqual(client.apply(await renameAt(client, 'app/pages/explicit.meeko', 'greet("Bob")', 'salute')), renamed, 'from an explicit import')
	})
})

test('a component folder with a prefix keeps it in a trusted workspace', async () => {
	const files = {
		'meeko.config.ts': 'export default { components: { dirs: [{ path: "app/ui", prefix: "App" }] } }\n',
		'app/ui/Button.meeko': '<template><button></button></template>\n',
		'app/pages/index.meeko': '<template><AppButton /></template>\n',
	}
	await withClient(
		files,
		async (client) => {
			assert.deepEqual(client.apply(await renameAt(client, 'app/pages/index.meeko', 'AppButton', 'AppAction')), { 'app/pages/index.meeko': '<template><AppAction /></template>\n', 'app/ui/Action.meeko': files['app/ui/Button.meeko'] })
		},
		{ trusted: true },
	)
})

test('the data of a page is renamed on both sides of its server block', async () => {
	const page = '<script server lang="ts">\nexport const title = "Hi"\n</script>\n<script lang="ts">\nconst upper = title.toUpperCase();\n</script>\n<template><p>{title}{upper}</p></template>\n'
	await withClient({ 'app/pages/index.meeko': page }, async (client) => {
		const expected = { 'app/pages/index.meeko': page.replaceAll('title', 'heading') }
		assert.deepEqual(client.apply(await renameAt(client, 'app/pages/index.meeko', '{title}', 'heading', 2)), expected)
		assert.deepEqual(client.apply(await renameAt(client, 'app/pages/index.meeko', 'title = ', 'heading')), expected)
	})
})

describe('a prop', () => {
	const child = (declaration: string, body = '{props.label}'): string => `<script lang="ts">\n${declaration}\n</script>\n<template><p>${body}</p></template>\n`
	const page = '<script lang="ts">\nconst label = "x";\nconst card: UserCardProps = { label: "y" };\n</script>\n<template><UserCard label="a" /><UserCard bind:label="label" /><p title="label">{card.label}</p></template>\n'
	const renamedPage = page.replace('{ label: "y"', '{ title: "y"').replace('label="a"', 'title="a"').replace('bind:label', 'bind:title').replace('card.label', 'card.title')
	const cases: ReadonlyArray<readonly [title: string, before: string, after: string]> = [
		['written in defineProps', child('const props = defineProps<{ label: string; open?: boolean }>();'), child('const props = defineProps<{ title: string; open?: boolean }>();', '{props.title}')],
		['with a default', child('const props = defineProps<{ open?: boolean; label?: string }>({ label: "z" });'), child('const props = defineProps<{ open?: boolean; title?: string }>({ title: "z" });', '{props.title}')],
		['of an interface', child('interface Props { label: string }\nconst props = defineProps<Props>();'), child('interface Props { title: string }\nconst props = defineProps<Props>();', '{props.title}')],
	]
	for (const [title, before, after] of cases) {
		test(`${title} is renamed with the attributes of its tags, from either side`, async () => {
			await withClient({ 'app/components/UserCard.meeko': before, 'app/pages/index.meeko': page }, async (client) => {
				const expected = { 'app/components/UserCard.meeko': after, 'app/pages/index.meeko': renamedPage }
				const places: ReadonlyArray<readonly [name: string, needle: string, delta?: number]> = [
					['app/components/UserCard.meeko', 'label'],
					['app/components/UserCard.meeko', 'props.label', 7],
					['app/pages/index.meeko', 'label="a"'],
					['app/pages/index.meeko', 'bind:label', 6],
					['app/pages/index.meeko', 'card.label', 6],
				]
				for (const [name, needle, delta] of places) assert.deepEqual(client.apply(await renameAt(client, name, needle, 'title', delta)), expected, `from ${needle}`)
			})
		})
	}

	test('destructured keeps its name outside when its variable is renamed', async () => {
		const card = child('const { label } = defineProps<{ label: string }>();', '{label}')
		await withClient({ 'app/components/UserCard.meeko': card, 'app/pages/index.meeko': page }, async (client) => {
			assert.deepEqual(client.apply(await renameAt(client, 'app/components/UserCard.meeko', '{label}', 'title', 2)), { 'app/components/UserCard.meeko': child('const { label: title } = defineProps<{ label: string }>();', '{title}') })
			assert.equal(client.apply(await renameAt(client, 'app/pages/index.meeko', 'label="a"', 'title'))['app/pages/index.meeko'], renamedPage)
		})
	})
})

describe('names that the template declares', () => {
	const name = 'app/pages/index.meeko'
	const list = '<p each:of="users" each:as="user" each:index="position" each:key="user.name">{user.name}{position}<b each:of="user.tags" each:as="tag">{tag}{user.name}</b></p>'
	const page = `<script lang="ts">\nconst users = [{ name: "Ada", tags: ["x"] }];\n</script>\n<template>${list}<i each:of="users" each:as="user">{user.name}{index}</i></template>\n`
	let client: LanguageClient
	before(async () => {
		client = await languageClient({ [name]: page })
	})
	after(async () => client.dispose())

	const cases: ReadonlyArray<readonly [place: string, needle: string, delta: number, old: string, renamed: string]> = [
		['a use of the item', '{user.name}', 2, 'user', list.replaceAll(/\buser\b/g, 'person')],
		['each:as', 'each:as="user"', 10, 'user', list.replaceAll(/\buser\b/g, 'person')],
		['a use of the index', '{position}', 2, 'position', list.replaceAll('position', 'person')],
		['each:index', 'each:index="position"', 13, 'position', list.replaceAll('position', 'person')],
	]
	for (const [place, needle, delta, old, renamed] of cases) {
		test(`from ${place}, rename, references and definition reach the attribute and every use of its list`, async () => {
			const uri = await client.open(name)
			const request = { textDocument: { uri }, position: client.at(name, needle, delta) }
			assert.equal(((await client.connection.sendRequest(PrepareRenameRequest.type, request)) as { placeholder: string } | null)?.placeholder, old)
			assert.deepEqual(client.apply(await client.connection.sendRequest(RenameRequest.type, { ...request, newName: 'person' })), { [name]: page.replace(list, renamed) })
			assert.equal((await client.connection.sendRequest(ReferencesRequest.type, { ...request, context: { includeDeclaration: true } }))?.length, renamed.split('person').length - 1)
			const attribute = `="${old}"`
			assert.deepEqual(await client.connection.sendRequest(DefinitionRequest.type, request), [{ uri, range: { start: client.at(name, attribute, 2), end: client.at(name, attribute, 2 + old.length) } }])
		})
	}

	test('the default name of the index has no attribute to change, so its rename says how to write it', async () => {
		await assert.rejects(renameAt(client, name, '{index}', 'position', 2), /Escribe each:index="index" junto a each:of/)
	})
})
