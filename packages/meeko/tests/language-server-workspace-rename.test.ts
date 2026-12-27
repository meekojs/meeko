import type { Location } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { chmodSync } from 'node:fs'
import { describe, mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DidChangeTextDocumentNotification, WillRenameFilesRequest } from 'vscode-languageserver/node'

import type { LanguageClient, LanguageClientOptions } from './language-server-client.ts'

import { MeekoProject } from '../src/language-server/project.ts'
import { ScriptReferencesRequest, ScriptRenameRequest } from '../src/language-server/rename-requests.ts'
import { referencesAt, renameAt, withClient } from './language-server-client.ts'

type Files = Record<string, string>

const page = (template: string, script = ''): string => `${script && `<script lang="ts">\n${script}\n</script>\n`}<template>${template}</template>\n`
const manifest = (name: string, extra: object = {}): string => `${JSON.stringify({ name, type: 'module', ...extra })}\n`
const base = { dependencies: { '@acme/base': 'workspace:*' } }

/** `packages/base` adds itself as a layer of the applications that list it in `modules`. */
const layer: Files = {
	'packages/base/package.json': manifest('@acme/base', { exports: { '.': './module.mjs', './greet': './app/composables/greet.ts' } }),
	'packages/base/module.mjs': 'export default { [Symbol.for("meeko.module")]: true, meta: { name: "base" }, setup(_options, meeko) { meeko.addLayer(`${meeko.rootDir}/node_modules/@acme/base`) } }\n',
	'packages/base/app/components/UserCard.meeko': page('<p>{name}</p>', "const { name } = defineProps<{ name: string }>()\nconst emit = defineEmits<{ save: [] }>()\nemit('save')"),
	'packages/base/app/composables/greet.ts': 'export const greet = (): string => "hi"\nexport const unused = 1\n',
	'packages/base/app/pages/base.meeko': page('<UserCard name="x" on:save="() => 1" />{greet()}'),
}
const application = (name: string): Files => ({
	[`apps/${name}/package.json`]: manifest(name, base),
	[`apps/${name}/meeko.config.ts`]: 'export default { modules: ["@acme/base"] }\n',
	[`apps/${name}/app/pages/home.meeko`]: page('<UserCard name="x" on:save="() => 1"></UserCard>{greet()}'),
	[`apps/${name}/app/utils/twice.ts`]: 'export const twice = (): string => greet() + greet()\n',
})
const links = (...names: string[]) => Object.fromEntries(names.map((name) => [`${name}/node_modules/@acme/base`, 'packages/base']))

const replaced = (files: Files, names: readonly string[], change: (text: string) => string): Files => Object.fromEntries(names.map((name) => [name, change(files[name]!)]))
const sorted = (files: Files): Files => Object.fromEntries(Object.entries(files).sort(([left], [right]) => (left < right ? -1 : 1)))

async function renameInScript(client: LanguageClient, name: string, needle: string, newName: string) {
	const uri = await client.open(name)
	return client.connection.sendRequest(ScriptRenameRequest, { textDocument: { uri }, position: client.at(name, needle, 1), newName })
}

describe('renaming from a layer linked in node_modules changes the applications that use it', () => {
	const files: Files = { ...layer, ...application('admin'), ...application('web') }
	const options = { trusted: true, links: links('apps/admin', 'apps/web') }
	const homes = ['apps/admin/app/pages/home.meeko', 'apps/web/app/pages/home.meeko']
	const pages = [...homes, 'packages/base/app/pages/base.meeko']

	test('a component, with its tags', async () => {
		await withClient(
			files,
			async (client) => {
				const { 'packages/base/app/components/UserCard.meeko': card, ...rest } = files
				const expected = sorted({ ...replaced(rest, pages, (text) => text.replaceAll('UserCard', 'PersonCard')), 'packages/base/app/components/PersonCard.meeko': card! })
				assert.deepEqual(client.apply(await renameAt(client, 'packages/base/app/pages/base.meeko', 'UserCard', 'PersonCard')), expected)
				const tags = homes.flatMap((name) => [`${name}:UserCard`, `${name}:UserCard`])
				assert.deepEqual(client.texts(await referencesAt(client, 'packages/base/app/pages/base.meeko', 'UserCard')), [...tags, 'packages/base/app/components/UserCard.meeko:', 'packages/base/app/pages/base.meeko:UserCard'])
			},
			options,
		)
	})

	test('a function, from its declaration and from a page of the layer', async () => {
		await withClient(
			files,
			async (client) => {
				const scripts = ['apps/admin/app/utils/twice.ts', 'apps/web/app/utils/twice.ts', 'packages/base/app/composables/greet.ts']
				const expected = sorted(replaced(files, [...pages, ...scripts], (text) => text.replaceAll('greet', 'salute')))
				assert.deepEqual(client.apply(await renameInScript(client, 'packages/base/app/composables/greet.ts', 'greet', 'salute')), expected)
				assert.deepEqual(client.apply(await renameAt(client, 'packages/base/app/pages/base.meeko', 'greet()', 'salute')), expected)
				const uri = client.uri('packages/base/app/composables/greet.ts')
				const found: Location[] | null = await client.connection.sendRequest(ScriptReferencesRequest, { textDocument: { uri }, position: client.at('packages/base/app/composables/greet.ts', 'greet', 1), context: { includeDeclaration: false } })
				assert.deepEqual(client.texts(found), ['apps/admin/app/pages/home.meeko:greet', 'apps/admin/app/utils/twice.ts:greet', 'apps/admin/app/utils/twice.ts:greet', 'apps/web/app/pages/home.meeko:greet', 'apps/web/app/utils/twice.ts:greet', 'apps/web/app/utils/twice.ts:greet', 'packages/base/app/pages/base.meeko:greet'])
			},
			options,
		)
	})

	test('a prop and an event', async () => {
		const card = 'packages/base/app/components/UserCard.meeko'
		await withClient(
			files,
			async (client) => {
				assert.deepEqual(client.apply(await renameAt(client, card, 'name: string', 'title')), sorted({ ...replaced(files, pages, (text) => text.replace('name=', 'title=')), [card]: files[card]!.replaceAll('name', 'title') }))
				assert.deepEqual(client.apply(await renameAt(client, card, 'save:', 'store')), sorted(replaced(files, [...pages, card], (text) => text.replaceAll('save', 'store'))))
			},
			options,
		)
	})

	test('a model, also in a tag that is not saved', async () => {
		const card = 'packages/base/app/components/UserCard.meeko'
		const home = 'apps/web/app/pages/home.meeko'
		const opened = { ...files, [card]: page('<p></p>', "const shown = defineModel<boolean>('shown', { default: false })") }
		const unsaved = page('<UserCard model:shown="on" on:update:shown="() => 1" />', 'const on = signal(false)')
		await withClient(
			opened,
			async (client) => {
				await client.open(home, unsaved)
				assert.deepEqual(client.apply(await renameAt(client, card, "'shown'", 'open')), { [home]: unsaved.replaceAll('shown', 'open'), [card]: opened[card]!.replace("'shown'", "'open'") })
			},
			options,
		)
	})

	test('its files, moved in the explorer', async () => {
		const [from, to] = ['packages/base/app/components/UserCard.meeko', 'packages/base/app/components/PersonCard.meeko']
		await withClient(
			files,
			async (client) => {
				const edit = await client.connection.sendRequest(WillRenameFilesRequest.type, { files: [{ oldUri: client.uri(from), newUri: client.uri(to) }] })
				assert.deepEqual(client.apply(edit), sorted(replaced(files, pages, (text) => text.replaceAll('UserCard', 'PersonCard'))))
			},
			options,
		)
	})

	test('a component that the application calls with a prefix', async () => {
		const home = 'apps/web/app/pages/home.meeko'
		const prefixed = { ...files, 'packages/base/module.mjs': files['packages/base/module.mjs']!.replace(/meeko\.addLayer\(.*?`\)/, 'meeko.addComponentsDir(new URL("app/components", import.meta.url), { prefix: "Ui" })'), [home]: page('<UiUserCard name="x" />') }
		await withClient(
			prefixed,
			async (client) => {
				assert.equal(client.apply(await renameAt(client, 'packages/base/app/pages/base.meeko', 'UserCard', 'PersonCard'))[home], page('<UiPersonCard name="x" />'))
			},
			options,
		)
	})

	test('it is rejected when an application cannot take the new name', async () => {
		await withClient(
			{ ...files, 'apps/web/app/utils/salute.ts': 'export const salute = 1\n' },
			async (client) => {
				await assert.rejects(renameAt(client, 'packages/base/app/pages/base.meeko', 'greet()', 'salute'), /ya hay otro autoimport llamado salute|otro autoimport/i)
			},
			options,
		)
	})
})

describe('renaming what other packages of the workspace import', () => {
	const greet = 'packages/base/app/composables/greet.ts'
	const tool = 'packages/tool/src/index.ts'
	const uses = (specifier: string, name = 'greet'): Files => ({ ...layer, 'packages/tool/package.json': manifest('@acme/tool', base), [tool]: `import { ${name} } from "${specifier}"\nexport const shout = () => ${name}\n` })
	const linked = { links: links('packages/tool') }

	test('changes the modules that import it from its source', async () => {
		const files = uses('@acme/base/greet')
		await withClient(
			files,
			async (client) => {
				const expected = sorted(replaced(files, [greet, 'packages/base/app/pages/base.meeko', tool], (text) => text.replaceAll('greet', 'salute').replace('/salute"', '/greet"')))
				assert.deepEqual(client.apply(await renameInScript(client, greet, 'greet', 'salute')), expected)
				assert.deepEqual(client.apply(await renameAt(client, 'packages/base/app/pages/base.meeko', 'greet()', 'salute')), expected)
			},
			linked,
		)
	})

	test('is rejected when a package reads it from the build', async () => {
		const files = { ...uses('@acme/base'), 'packages/base/package.json': manifest('@acme/base', { exports: { '.': './dist/index.js' } }), 'packages/base/dist/index.js': 'export const greet = () => "hi"\n', 'packages/base/dist/index.d.ts': 'export declare const greet: () => string\n' }
		await withClient(
			files,
			async (client) => {
				await assert.rejects(renameInScript(client, greet, 'greet', 'salute'), /tool\/src\/index\.ts lo importa de @acme\/base, que no lleva a su código/)
				// Nothing outside reads this one.
				assert.equal(await renameInScript(client, greet, 'unused', 'other'), null)
			},
			linked,
		)
	})

	test('is rejected when a package exports it again for others', async () => {
		const files = { ...uses('@acme/base/greet'), [tool]: 'export { greet } from "@acme/base/greet"\n', 'packages/last/package.json': manifest('@acme/last', { dependencies: { '@acme/tool': 'workspace:*' } }) }
		await withClient(
			files,
			async (client) => {
				await assert.rejects(renameInScript(client, greet, 'greet', 'salute'), /tool\/src\/index\.ts lo vuelve a exportar/)
			},
			{ links: { ...linked.links, 'packages/last/node_modules/@acme/tool': 'packages/tool' } },
		)
	})

	test('is rejected when an application imports the file of the component', async () => {
		const files = { ...layer, ...application('web'), 'apps/web/meeko.config.ts': 'export default {}\n', 'apps/web/app/pages/home.meeko': page('<UserCard name="x" />', "import UserCard from '@acme/base/app/components/UserCard.meeko'") }
		await withClient(
			files,
			async (client) => {
				await assert.rejects(renameAt(client, 'packages/base/app/pages/base.meeko', 'UserCard', 'PersonCard'), /home\.meeko lo importa de @acme\/base y el editor no puede cambiar ese import/)
			},
			{ links: links('apps/web') },
		)
	})

	test('changes the components of the applications when the package is not an application', async () => {
		const files = {
			'packages/money/package.json': manifest('@acme/money', { exports: './src/index.ts' }),
			'packages/money/src/index.ts': 'export const format = (value: number): string => String(value)\nconst local = 1\nexport const other = local\n',
			'apps/web/package.json': manifest('web', { dependencies: { '@acme/money': 'workspace:*' } }),
			'apps/web/meeko.config.ts': 'export default {}\n',
			'apps/web/app/pages/home.meeko': page('{format(1)}', "import { format } from '@acme/money'\nconst local = 2"),
		}
		await withClient(
			files,
			async (client) => {
				const names = ['apps/web/app/pages/home.meeko', 'packages/money/src/index.ts']
				assert.deepEqual(
					client.apply(await renameInScript(client, 'packages/money/src/index.ts', 'format', 'show')),
					replaced(files, names, (text) => text.replaceAll('format', 'show')),
				)
				assert.equal(await renameInScript(client, 'packages/money/src/index.ts', 'local', 'show'), null)
			},
			{ links: { 'apps/web/node_modules/@acme/money': 'packages/money' } },
		)
	})
})

/** What reaches the layer, how it is linked and the files that write its names. */
interface Reach {
	readonly files: Files
	readonly options?: LanguageClientOptions
	/** The files that change, besides the declaration and the page of the layer. */
	readonly users: readonly string[]
}

const greeting = 'packages/base/app/composables/greet.ts'
const basePage = 'packages/base/app/pages/base.meeko'
const cardFile = 'packages/base/app/components/UserCard.meeko'
const greets = page('{greet()}')
const importing = (specifier: string): string => page('{greet()}', `import { greet } from '${specifier}'`)

/** An application that only greets, in any folder. */
const greeter = (folder: string, { modules = ['@acme/base'], home = greets, ...extra }: { modules?: readonly string[]; home?: string; dependencies?: object } = {}): Files => ({
	[`${folder}/package.json`]: manifest(folder.replaceAll('/', '-'), extra),
	[`${folder}/meeko.config.ts`]: `export default { modules: ${JSON.stringify(modules)} }\n`,
	[`${folder}/app/pages/home.meeko`]: home,
})
/** A layer that adds the one of `packages/base` to its applications. */
const theme: Files = {
	'packages/theme/package.json': manifest('@acme/theme', { exports: './module.mjs', ...base }),
	'packages/theme/module.mjs': 'export default { [Symbol.for("meeko.module")]: true, meta: { name: "theme" }, setup(_options, meeko) { for (const layer of ["", "/node_modules/@acme/base"]) meeko.addLayer(`${meeko.rootDir}/node_modules/@acme/theme${layer}`) } }\n',
	'packages/theme/app/pages/theme.meeko': page('<p></p>'),
}
const themed = { ...links('packages/theme'), 'apps/web/node_modules/@acme/theme': 'packages/theme' }

describe('every application of the workspace that reaches the layer changes, however it does', () => {
	const linked = (folder: string): Reach => ({ files: greeter(folder, base), options: { links: links(folder) }, users: [`${folder}/app/pages/home.meeko`] })
	const web = 'apps/web/app/pages/home.meeko'
	const cases: ReadonlyArray<readonly [title: string, reach: Reach]> = [
		['from a folder called server', linked('apps/server')],
		['from a folder called app', linked('app')],
		['from a deep folder', linked('teams/one/two/three/four/web')],
		['with the dependency only in the manifest of the workspace', { files: { ...greeter('apps/web'), 'package.json': manifest('all', { private: true, ...base }) }, options: { links: links('apps/web') }, users: [web] }],
		['with another name for the package', { files: { ...greeter('apps/web', { modules: ['ui'], dependencies: { ui: 'workspace:@acme/base@*' } }), 'packages/base/module.mjs': layer['packages/base/module.mjs']!.replace('node_modules/@acme/base', 'node_modules/ui') }, options: { links: { 'apps/web/node_modules/ui': 'packages/base' } }, users: [web] }],
		['with a byte order mark in its manifest', { files: { ...greeter('apps/web'), 'apps/web/package.json': `\uFEFF${manifest('web', base)}` }, options: { links: links('apps/web') }, users: [web] }],
		['with a relative import and no dependency', { files: greeter('apps/web', { modules: [], home: importing('../../../../packages/base/app/composables/greet') }), users: [web] }],
		['with an alias of its tsconfig', { files: { ...greeter('apps/web', { modules: [], home: importing('@base/composables/greet') }), 'apps/web/tsconfig.json': JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler', types: [], paths: { '@base/*': ['../../packages/base/app/*'] } } }) }, users: [web] }],
		['through another layer', { files: { ...theme, ...greeter('apps/web', { modules: ['@acme/theme'], dependencies: { '@acme/theme': 'workspace:*' } }) }, options: { links: themed }, users: [web] }],
	]
	for (const [title, { files, options, users }] of cases) {
		test(title, async () => {
			const all = { ...layer, ...files }
			const expected = sorted(replaced(all, [greeting, basePage, ...users], (text) => text.replaceAll('greet', 'salute').replace(/salute(?=['"]\n)/, 'greet')))
			await withClient(
				all,
				async (client) => {
					// The answer is the same before and after the application is open.
					assert.deepEqual(client.apply(await renameInScript(client, greeting, 'greet', 'salute')), expected)
					await client.open(users[0]!)
					assert.deepEqual(client.apply(await renameAt(client, basePage, 'greet()', 'salute')), expected)
				},
				{ trusted: true, ...options },
			)
		})
	}
})

describe('a rename that may be incomplete is rejected with the file and the cause', () => {
	const linked: LanguageClientOptions = { trusted: true, links: links('apps/web') }
	const web = greeter('apps/web', base)
	/** On Windows `chmod` only sets the read-only flag, and root reads everything: nothing can be locked. */
	const permissionsIgnored = process.platform === 'win32' || process.getuid?.() === 0
	const locked = (name: string, mode: number): LanguageClientOptions => ({ ...linked, prepare: (file) => chmodSync(file(name), mode) })
	const rejected: ReadonlyArray<readonly [title: string, files: Files, options: LanguageClientOptions, reason: RegExp]> = [
		['an application of an untrusted workspace', web, { ...linked, trusted: false }, /apps\/web\/app\/pages\/home\.meeko.*no es de confianza/],
		['an application whose configuration fails', { ...web, 'apps/web/meeko.config.ts': 'throw new Error("no database")\n' }, linked, /apps\/web\/app\/pages\/home\.meeko.*no database/],
		['an application that is not installed', web, { trusted: true }, /apps\/web\/app\/pages\/home\.meeko.*configuración/],
		['a component that cannot be read', web, locked('apps/web/app/pages/home.meeko', 0), /apps\/web\/app\/pages\/home\.meeko no se puede leer/],
		['a folder that cannot be read', web, locked('apps/web/app/pages', 0), /apps\/web\/app\/pages no se puede leer/],
		['a component with a syntax error', { ...web, 'apps/web/app/pages/home.meeko': page('{greet( + }') }, linked, /home\.meeko tiene un error de sintaxis/],
	]
	for (const [title, files, options, reason] of rejected) {
		test(title, { skip: options.prepare && permissionsIgnored }, async () => {
			await withClient(
				{ ...layer, ...files },
				async (client) => {
					try {
						await assert.rejects(renameInScript(client, greeting, 'greet', 'salute'), reason)
						await assert.rejects(renameAt(client, basePage, 'greet()', 'salute'), reason)
					} finally {
						// So that the temporary project can be removed.
						if (options.prepare) for (const name of ['apps/web/app/pages', 'apps/web/app/pages/home.meeko']) chmodSync(fileURLToPath(client.uri(name)), 0o755)
					}
				},
				options,
			)
		})
	}

	test('but not by a package that cannot reach the name', async () => {
		const other: Files = {
			'apps/other/package.json': '{ "name": "other", broken',
			'apps/other/meeko.config.ts': 'throw new Error("no database")\n',
			'apps/other/app/pages/home.meeko': page('<OtherCard name="x" on:save="() => 1" />{greet( + }'),
			'packages/tool/package.json': manifest('@acme/tool'),
			'packages/tool/src/index.ts': 'export const save = (name: string) => greet(name)\nconst greet = (name: string) => name\n',
		}
		const files = { ...layer, ...other }
		await withClient(
			files,
			async (client) => {
				await client.open('apps/other/app/pages/home.meeko')
				assert.deepEqual(client.apply(await renameInScript(client, greeting, 'greet', 'salute')), sorted(replaced(files, [greeting, basePage], (text) => text.replaceAll('greet', 'salute'))))
				assert.deepEqual(client.apply(await renameAt(client, cardFile, 'name: string', 'title')), sorted({ ...replaced(files, [basePage], (text) => text.replace('name=', 'title=')), [cardFile]: files[cardFile]!.replaceAll('name', 'title') }))
				assert.deepEqual(client.apply(await renameAt(client, cardFile, 'save:', 'store')), sorted(replaced(files, [basePage, cardFile], (text) => text.replaceAll('save', 'store'))))
			},
			{ trusted: true },
		)
	})
})

describe('a name that reaches an application through another package', () => {
	test('a member of the type of a value', async () => {
		const web = 'apps/web/app/pages/home.meeko'
		const files: Files = {
			'packages/money/package.json': manifest('@acme/money', { exports: './src/index.ts' }),
			'packages/money/src/index.ts': 'export interface User { name: string }\nexport const make = (): User => ({ name: "x" })\n',
			'packages/shop/package.json': manifest('@acme/shop', { exports: './src/index.ts', dependencies: { '@acme/money': 'workspace:*' } }),
			'packages/shop/src/index.ts': 'import { make } from "@acme/money"\nexport const user = make()\nexport const label = { name: 1 }\n',
			...greeter('apps/web', { modules: [], home: page('{user.name}{label.name}', "import { label, user } from '@acme/shop'"), dependencies: { '@acme/shop': 'workspace:*' } }),
		}
		await withClient(
			files,
			async (client) => {
				const expected = { [web]: files[web]!.replace('user.name', 'user.title'), 'packages/money/src/index.ts': files['packages/money/src/index.ts']!.replaceAll('name', 'title') }
				assert.deepEqual(client.apply(await renameInScript(client, 'packages/money/src/index.ts', 'name: string', 'title')), expected)
			},
			{ links: { 'packages/shop/node_modules/@acme/money': 'packages/money', 'apps/web/node_modules/@acme/shop': 'packages/shop' } },
		)
	})

	test('an event that a component of the other package declares with the same type', async () => {
		const fancy = 'packages/theme/app/components/FancyCard.meeko'
		const web = 'apps/web/app/pages/home.meeko'
		const files: Files = {
			...layer,
			...theme,
			'packages/theme/meeko.config.ts': 'export default { modules: ["@acme/base"] }\n',
			[fancy]: page('<UserCard name="x" on:save="() => emit(\'save\')" />', 'const emit = defineEmits<UserCardEmits>()'),
			...greeter('apps/web', { modules: ['@acme/theme'], home: page('<FancyCard on:save="() => 1" />'), dependencies: { '@acme/theme': 'workspace:*' } }),
		}
		await withClient(
			files,
			async (client) => {
				assert.deepEqual(client.apply(await renameAt(client, cardFile, 'save:', 'store')), sorted(replaced(files, [web, fancy, cardFile, basePage], (text) => text.replaceAll('save', 'store'))))
			},
			{ trusted: true, links: themed },
		)
	})

	test('is rejected when the application does not know the types of that component', async () => {
		const alone = { ...theme, 'packages/theme/module.mjs': theme['packages/theme/module.mjs']!.replace(', "/node_modules/@acme/base"', '') }
		const files: Files = {
			...layer,
			...alone,
			'packages/theme/meeko.config.ts': 'export default { modules: ["@acme/base"] }\n',
			'packages/theme/app/components/FancyCard.meeko': page('<UserCard name="x" on:save="() => emit(\'save\')" />', 'const emit = defineEmits<UserCardEmits>()'),
			...greeter('apps/web', { modules: ['@acme/theme'], home: page('<FancyCard on:save="() => 1" />'), dependencies: { '@acme/theme': 'workspace:*' } }),
		}
		await withClient(
			files,
			async (client) => {
				await assert.rejects(renameAt(client, cardFile, 'save:', 'store'), /apps\/web\/app\/pages\/home\.meeko lo escribe en un componente cuyos tipos no se conocen/)
			},
			{ trusted: true, links: themed },
		)
	})

	test('is rejected when that package gives its types from the build', async () => {
		const files: Files = {
			'packages/money/package.json': manifest('@acme/money', { exports: './src/index.ts' }),
			'packages/money/src/index.ts': 'export interface User { name: string }\n',
			'packages/shop/package.json': manifest('@acme/shop', { exports: './dist/index.js', dependencies: { '@acme/money': 'workspace:*' } }),
			'packages/shop/dist/index.js': 'export const user = {}\n',
			'packages/shop/dist/index.d.ts': 'export declare const user: { name: string }\n',
			'packages/shop/src/index.ts': 'import type { User } from "@acme/money"\nexport const user = {} as User\n',
			...greeter('apps/web', { modules: [], home: page('{user.name}', "import { user } from '@acme/shop'"), dependencies: { '@acme/shop': 'workspace:*' } }),
		}
		await withClient(
			files,
			async (client) => {
				await assert.rejects(renameInScript(client, 'packages/money/src/index.ts', 'name: string', 'title'), /home\.meeko lo importa de @acme\/shop, que no lleva a su código/)
			},
			{ links: { 'packages/shop/node_modules/@acme/money': 'packages/money', 'apps/web/node_modules/@acme/shop': 'packages/shop' } },
		)
	})
})

test('a component is not renamed over one of an application with the new name', async () => {
	await withClient(
		{ ...layer, ...application('web'), 'apps/web/app/components/PersonCard.meeko': page('<p></p>') },
		async (client) => {
			await assert.rejects(renameAt(client, basePage, 'UserCard', 'PersonCard'), /apps\/web.*PersonCard/)
			assert.ok(client.apply(await renameAt(client, basePage, 'UserCard', 'MemberCard'))['apps/web/app/pages/home.meeko'])
		},
		{ trusted: true, links: links('apps/web') },
	)
})

test('an application that calls the components of the layer with a prefix takes their new events', async () => {
	const home = 'apps/web/app/pages/home.meeko'
	const files = { ...layer, ...application('web'), 'packages/base/module.mjs': layer['packages/base/module.mjs']!.replace(/meeko\.addLayer\(.*?`\)/, 'meeko.addComponentsDir(new URL("app/components", import.meta.url), { prefix: "Ui" })'), [home]: page('<UiUserCard name="x" on:save="() => 1" />') }
	await withClient(
		files,
		async (client) => {
			assert.deepEqual(client.apply(await renameAt(client, cardFile, 'save:', 'store')), sorted(replaced(files, [home, cardFile, basePage], (text) => text.replaceAll('save', 'store'))))
		},
		{ trusted: true, links: links('apps/web') },
	)
})

test('only the open folders change, also when an application outside them is loaded', async () => {
	const files: Files = { ...layer, ...application('web') }
	await withClient(
		files,
		async (client) => {
			assert.ok((await referencesAt(client, 'apps/web/app/pages/home.meeko', 'UserCard'))?.length)
			const inside = sorted(replaced(files, [greeting, basePage], (text) => text.replaceAll('greet', 'salute')))
			assert.deepEqual(client.apply(await renameAt(client, basePage, 'greet()', 'salute')), inside)
		},
		{ trusted: true, links: links('apps/web'), folders: ['packages'] },
	)
})

test('a workspace opened by its path and by a link to it changes each file once', async () => {
	const files: Files = { ...layer, ...greeter('repo/apps/web', base), ...Object.fromEntries(Object.entries(layer).map(([name, text]) => [`repo/${name}`, text])) }
	const names = ['repo/apps/web/app/pages/home.meeko', `repo/${greeting}`, `repo/${basePage}`]
	const options: LanguageClientOptions = { trusted: true, links: { ...links(), 'repo/apps/web/node_modules/@acme/base': 'repo/packages/base', linked: 'repo' } }
	for (const [folders, prefix] of [
		[['repo', 'linked'], 'repo'],
		[['linked', 'repo'], 'repo'],
		[['linked', 'repo'], 'linked'],
		[['linked'], 'linked'],
	] as const) {
		await withClient(
			files,
			async (client) => {
				const expected = Object.fromEntries(Object.entries(replaced(files, names, (text) => text.replaceAll('greet', 'salute'))).map(([name, text]) => [name.replace('repo', prefix), text]))
				assert.deepEqual(client.apply(await renameAt(client, `${prefix}/${basePage}`, 'greet()', 'salute')), sorted(expected), `${folders.join(' ')}: ${prefix}`)
			},
			{ ...options, folders },
		)
	}
})

describe('what an installed layer declares is not renamed from the application', () => {
	const installed: Files = { 'node_modules/base/package.json': manifest('base'), 'node_modules/base/app/pages/base.meeko': page('<p></p>'), 'node_modules/base/app/components/UserCard.meeko': page('<render snippet="snippets.row" />', "const props = defineProps<{ name?: string }>()\nconst open = defineModel<boolean>('open', { default: false })\nconst emit = defineEmits<{ save: [] }>()\nconst snippets = defineSnippets<{ row: [] }>()") }
	const home = 'app/pages/home.meeko'
	const files: Files = { ...installed, 'meeko.config.ts': 'export default { extends: ["node_modules/base"] }\n', [home]: page('<UserCard name="x" on:save="() => 1" model:open="on"><snippet name="row">x</snippet></UserCard>', 'const on = signal(false)') }
	for (const opened of [false, true]) {
		test(`with its component ${opened ? 'open' : 'closed'}`, async () => {
			await withClient(files, async (client) => {
				if (opened) await client.open('node_modules/base/app/components/UserCard.meeko')
				for (const [needle, delta] of [
					['name="x', 1],
					['on:save', 4],
					['model:open', 7],
					['name="row', 7],
				] as const) {
					await assert.rejects(renameAt(client, home, needle, 'fresh', delta), /fuera de este proyecto/, needle)
				}
			})
		})
	}
})

test('moving a file in the explorer changes the applications that reach it through another layer', async () => {
	const files: Files = { ...layer, ...theme, ...greeter('teams/one/two/three/server', { modules: ['@acme/theme'], home: page('<UserCard name="x" />'), dependencies: { '@acme/theme': 'workspace:*' } }) }
	await withClient(
		files,
		async (client) => {
			const edit = await client.connection.sendRequest(WillRenameFilesRequest.type, { files: [{ oldUri: client.uri(cardFile), newUri: client.uri(cardFile.replace('UserCard', 'PersonCard')) }] })
			assert.deepEqual(client.apply(edit), sorted(replaced(files, [basePage, 'teams/one/two/three/server/app/pages/home.meeko'], (text) => text.replaceAll('UserCard', 'PersonCard'))))
		},
		{ trusted: true, links: { ...links('packages/theme'), 'teams/one/two/three/server/node_modules/@acme/theme': 'packages/theme' } },
	)
})

test('with more applications than the programs that are kept, each one is closed before the next', async () => {
	const names = Array.from({ length: 9 }, (_, index) => `app${index}`)
	const files: Files = Object.assign({}, layer, ...names.map(application))
	const linked = new Set<MeekoProject>()
	const { load, dispose } = MeekoProject.prototype
	let most = 0
	const loading = mock.method(MeekoProject.prototype, 'load', function (this: MeekoProject, ...parameters: Parameters<typeof load>) {
		most = Math.max(most, linked.add(this).size)
		return load.apply(this, parameters)
	})
	const disposing = mock.method(MeekoProject.prototype, 'dispose', function (this: MeekoProject) {
		linked.delete(this)
		dispose.apply(this)
	})
	try {
		await withClient(
			files,
			async (client) => {
				const homes = names.map((name) => `apps/${name}/app/pages/home.meeko:UserCard`)
				const found = await referencesAt(client, 'packages/base/app/pages/base.meeko', 'UserCard')
				assert.deepEqual(
					homes.filter((home) => !client.texts(found).includes(home)),
					[],
				)
				assert.equal(most, 1)
			},
			{ trusted: true, links: links(...names.map((name) => `apps/${name}`)) },
		)
	} finally {
		loading.mock.restore()
		disposing.mock.restore()
	}
})

test('a rename is refused if an open file changes before it ends', async () => {
	const files: Files = { ...layer, ...application('web') }
	await withClient(
		files,
		async (client) => {
			const home = 'apps/web/app/pages/home.meeko'
			const uri = await client.open(home)
			const greet = 'packages/base/app/composables/greet.ts'
			const params = { textDocument: { uri: await client.open(greet) }, position: client.at(greet, 'greet', 1), newName: 'salute' }
			// The change is sent right after the request, which still has to load the application.
			const refused = assert.rejects(client.connection.sendRequest(ScriptRenameRequest, params), /cambió mientras se preparaba el renombrado/)
			await client.connection.sendNotification(DidChangeTextDocumentNotification.type, { textDocument: { uri, version: 1000 }, contentChanges: [{ text: `<!-- moved -->\n${files[home]!}` }] })
			await refused
		},
		{ trusted: true, links: links('apps/web') },
	)
})

test('a layer that its module adds by its real path takes part as one linked in node_modules', async () => {
	const module = layer['packages/base/module.mjs']!.replace(/meeko\.addLayer\(.*?`\)/, 'meeko.addLayer(new URL(".", import.meta.url))')
	const files: Files = { ...layer, ...application('web'), 'packages/base/module.mjs': module }
	await withClient(
		files,
		async (client) => {
			const names = ['apps/web/app/pages/home.meeko', 'apps/web/app/utils/twice.ts', 'packages/base/app/composables/greet.ts', 'packages/base/app/pages/base.meeko']
			const expected = replaced(files, names, (text) => text.replaceAll('greet', 'salute'))
			assert.deepEqual(client.apply(await renameInScript(client, 'packages/base/app/composables/greet.ts', 'greet', 'salute')), sorted(expected))
		},
		{ trusted: true, links: links('apps/web') },
	)
})
