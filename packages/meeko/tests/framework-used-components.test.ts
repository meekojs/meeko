import assert from 'node:assert/strict'
import { readdir, readFile, symlink, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { buildProject } from '../src/framework/project.ts'
import { linkRepositoryPackages, tempProject, writeProjectFiles } from './helpers/temp-project.ts'

const component = (marker: string, script = ''): string => `${script && `<script lang="ts">\n${script}\n</script>\n`}<template><p class="${marker}">${marker}</p></template>\n`

/** What a published component ships beside its source. */
const declaration = "import type { ComponentModule } from '@meekojs/meeko'\ndeclare const component: ComponentModule<{}>\nexport = component\n"

/** A package with a plugin that opens a component by its name, like `useModal()` of `@meekojs/ui`. */
const kit: Readonly<Record<string, string>> = {
	'node_modules/kit/package.json': '{ "name": "kit", "type": "module", "exports": "./index.js" }',
	'node_modules/kit/index.js': `import { defineMeekoModule } from '@meekojs/meeko/framework'
import { join } from 'node:path'
export default defineMeekoModule({ meta: { name: 'kit' }, setup(_options, meeko) {
	meeko.addComponentsDir(new URL('components', import.meta.url), { prefix: 'Kit' })
	meeko.addVitePlugin({ name: 'kit:registry', resolveId: (id) => id === 'virtual:kit-components' ? join(meeko.rootDir, '.meeko', 'generated', 'components.ts') : undefined })
	meeko.addPlugin(new URL('plugin.js', import.meta.url))
} })`,
	'node_modules/kit/plugin.js': `import { resolveComponent } from 'virtual:kit-components'
import { opened } from './opened.js'
export default (app) => { globalThis.open = (name) => resolveComponent(name); globalThis.opened = opened }`,
	'node_modules/kit/opened.js': "export const opened = 'KitFromPackage'",
	...Object.fromEntries(
		['Tag', 'Named', 'Nested', 'FromPackage', 'ChartBar', 'ChartLine', 'Idle'].flatMap((name) => [
			[`node_modules/kit/components/${name}.meeko`, component(`kit-${name}`, name === 'Named' ? "const next = 'KitNested'\nonMounted(() => console.log(next))" : '')],
			[`node_modules/kit/components/${name}.d.meeko.ts`, declaration],
		]),
	),
}

/** The markers of the components that the client build of an app with this page and these files contains. With `linked`, the project opens through a link. */
async function builtComponents(context: Parameters<typeof tempProject>[0], page: string, { linked = false, files = {} }: { readonly linked?: boolean; readonly files?: Readonly<Record<string, string>> }): Promise<readonly string[]> {
	const root = await tempProject(context, 'used-components')
	await writeProjectFiles(root, {
		'package.json': '{ "private": true, "type": "module" }',
		'meeko.config.mjs': "export default { modules: ['kit'] }",
		'app/components/Block.meeko': component('app-block'),
		'app/pages/index.meeko': page,
		...kit,
		...files,
	})
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	const link = `${root}-link`
	if (linked) {
		await symlink(root, link, 'junction')
		context.after(() => unlink(link))
	}
	await buildProject(linked ? link : root)
	const assets = join(root, '.meeko', 'output', 'client', 'assets')
	const code = (await Promise.all((await readdir(assets)).filter((name) => name.endsWith('.js')).map((name) => readFile(join(assets, name), 'utf8')))).join('\n')
	return [...new Set(Array.from(code.matchAll(/\b(?:kit-\w+|app-block)\b/g), ([marker]) => marker))].sort()
}

for (const { title, page, expected, ...options } of [
	{
		title: 'leaves out the components of a package that nothing names, and keeps those of the app',
		page: '<template><KitTag /></template>',
		expected: ['app-block', 'kit-FromPackage', 'kit-Tag'],
	},
	{
		title: 'leaves them out too if the project opens through a link',
		page: '<template><KitTag /></template>',
		expected: ['app-block', 'kit-FromPackage', 'kit-Tag'],
		linked: true,
	},
	{
		title: 'ends if the registry has two paths: the one of the project, opened through a link, and the one of its autoimport',
		page: '<script lang="ts">\nconst load = () => resolveComponent(\'KitIdle\')\n</script>\n<template><button type="button" on:click="load">Abrir</button></template>',
		expected: ['app-block', 'kit-FromPackage', 'kit-Idle'],
		linked: true,
	},
	{
		title: 'leaves them out too if the project keeps a copy of an earlier build',
		page: '<template><KitTag /></template>',
		expected: ['app-block', 'kit-FromPackage', 'kit-Tag'],
		files: { 'artifacts/assets/entry.js': "const components = { KitIdle: () => import('./Idle.js') }; export const open = (name) => resolveComponent(name)" },
	},
	{
		title: 'keeps a component named in a module that the page imports from any other folder',
		page: '<script lang="ts">\nimport { name } from \'../../lib/names\'\nonMounted(() => console.log(name))\n</script>\n<template><p>Inicio</p></template>',
		expected: ['app-block', 'kit-FromPackage', 'kit-Idle'],
		files: { 'lib/names.ts': "export const name = 'KitIdle'" },
	},
	{
		title: 'keeps every component if a module from any other folder resolves one from a value',
		page: '<script lang="ts">\nimport { load } from \'../../lib/load\'\n</script>\n<template><button type="button" on:click="() => load([])">Abrir</button></template>',
		expected: ['app-block', 'kit-ChartBar', 'kit-ChartLine', 'kit-FromPackage', 'kit-Idle', 'kit-Named', 'kit-Nested', 'kit-Tag'],
		files: { 'lib/load.ts': "import { resolveComponent, type ComponentName } from '../.meeko/generated/components'\nexport const load = (names: ComponentName[]) => resolveComponent(names[0]!)" },
	},
	{
		title: 'keeps a component of a package named as text, what its code names and every name that a composed one can be',
		page: "<script lang=\"ts\">\nconst names = (type: string) => ['KitNamed', `KitChart${type}`]\nonMounted(() => console.log(names('Bar')))\n</script>\n<template><p>Inicio</p></template>",
		expected: ['app-block', 'kit-ChartBar', 'kit-ChartLine', 'kit-FromPackage', 'kit-Named', 'kit-Nested'],
	},
	...['(names: ComponentName[]) => resolveComponent(names[0]!)', '(names: ComponentName[]) => names.map(resolveComponent)', '(names: string[]) => resolveComponent(`${names[0]}` as ComponentName)'].map((load) => ({
		title: `keeps every component if the project resolves one from a value, which its data may bring: ${load}`,
		page: `<script lang="ts">\nconst load = ${load}\n</script>\n<template><button type="button" on:click="() => load([])">Abrir</button></template>`,
		expected: ['app-block', 'kit-ChartBar', 'kit-ChartLine', 'kit-FromPackage', 'kit-Idle', 'kit-Named', 'kit-Nested', 'kit-Tag'],
	})),
]) {
	test(`the client build ${title}`, { timeout: 120_000 }, async (context) => {
		assert.deepEqual(await builtComponents(context, page, options), expected)
	})
}
