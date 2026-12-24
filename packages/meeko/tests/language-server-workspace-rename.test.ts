import type { Location } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { WillRenameFilesRequest } from 'vscode-languageserver/node'

import type { LanguageClient } from './language-server-client.ts'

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
