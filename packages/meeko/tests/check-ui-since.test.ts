import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import { join, relative } from 'node:path'
import test from 'node:test'

import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { generateTypes } from '../src/types.ts'
import { linkRepositoryPackages, tempProject, writeProjectFiles } from './helpers/temp-project.ts'

/** A small installed `@meekojs/ui`: components, a composable that needs no import and its index of versions. */
const installedUI = {
	'package.json': JSON.stringify({ name: '@meekojs/ui', version: '1.18.0', type: 'module', exports: { '.': './index.js', './runtime': { types: './runtime.d.ts', default: './runtime.js' } } }),
	'index.js': "import { defineMeekoModule } from '@meekojs/meeko/framework'\nexport default defineMeekoModule({ meta: { name: 'ui' }, setup(_options, meeko) {\n\tmeeko.addComponentsDir(new URL('components', import.meta.url), { prefix: 'UI' })\n\tmeeko.addAutoImports([{ name: 'useToast', from: '@meekojs/ui/runtime' }, { name: 'useOld', from: '@meekojs/ui/runtime' }])\n} })\n",
	'runtime.js': 'export const useToast = () => 1\nexport const useOld = () => 1\nexport const useNext = () => 1\n',
	'runtime.d.ts': 'export declare const useToast: () => number\nexport declare const useOld: () => number\nexport declare const useNext: () => number\n',
	'components/Button.meeko': '<script lang="ts">\n\tconst props = defineProps<{ size?: string; pressed?: boolean }>()\n</script>\n\n<template><b>{String(props)}</b></template>\n',
	'components/NumberInput/Index.meeko': '<script lang="ts">\n\tconst props = defineProps<{ min?: number }>()\n</script>\n\n<template><b>{String(props)}</b></template>\n',
	'components/Tabs/Index.meeko': '<script lang="ts">\n\tconst props = defineProps<{ items: { label: string; badge?: { text: string } }[] }>()\n\tconst model = defineModel<string>()\n\tconst open = defineModel<boolean>("open")\n\tconst emit = defineEmits<{ shown: [value: string] }>()\n\tconst snippets = defineSnippets<{ tab: [] }>()\n</script>\n\n<template><b on:click="() => emit(`shown`, ``)">{String(props.items.length)}{model.value}{open.value}<render snippet="snippets.tab" /></b></template>\n',
	'since.json': JSON.stringify({
		version: '1.18.0',
		exports: { '1.8.0': ['useOld'], '1.16.0': ['useToast'], unreleased: ['useNext'] },
		components: {
			UIButton: { since: '1.8.0', props: { '1.8.0': ['size'], '1.16.0': ['pressed'] } },
			UITabs: { since: '1.8.0', props: { '1.8.0': ['items'] }, members: { '1.8.0': ['items.label', 'model'], '1.16.0': ['items.badge', 'items.badge.text', 'model:open', 'on:shown', 'snippet:tab'] } },
			UINumberInput: { since: '1.16.0', props: { '1.16.0': ['min'] } },
		},
	}),
}

/** An app that uses old and new symbols of UI and declares `range`; `ui` replaces files of the installed package. */
async function appWithUI(context: TestContext, range: string, ui: Readonly<Record<string, string>> = {}): Promise<string> {
	const root = await tempProject(context, 'check-ui-since')
	await linkRepositoryPackages(root)
	await writeProjectFiles(root, {
		'package.json': JSON.stringify({ private: true, type: 'module', dependencies: { '@meekojs/ui': range } }),
		'meeko.config.ts': "import { defineMeekoConfig } from '@meekojs/meeko/framework'\n\nexport default defineMeekoConfig({ modules: ['@meekojs/ui'] })\n",
		'app/pages/index.meeko': '<script lang="ts">\n\tconst total = useToast() + useOld()\n</script>\n\n<template>\n\t<main>\n\t\t<UIButton size="sm" />\n\t\t<UIButton bind:pressed="total > 1" />\n\t\t<UINumberInput bind:min="1" />\n\t\t<UINumberInput />\n\t</main>\n</template>\n',
		'app/utils/total.ts': "import { useNext, useOld } from '@meekojs/ui/runtime'\n\nexport const total = (): number => useNext() + useOld()\n",
		...Object.fromEntries(Object.entries({ ...installedUI, ...ui }).map(([file, text]) => [`node_modules/@meekojs/ui/${file}`, text])),
	})
	// As the build of a package of components does: `meeko check` reads its declarations.
	for (const [file, source] of Object.entries(installedUI)) {
		if (file.endsWith('.meeko')) await generateTypes(source, join(root, 'node_modules/@meekojs/ui', file), { adjacent: true })
	}
	return root
}

async function warnings(root: string): Promise<string[]> {
	return (await checkFrameworkProject(root)).map(({ code, severity, filename, location, message }) => `${code} ${severity} ${relative(root, filename).replaceAll('\\', '/')}:${location.line}:${location.column} ${message}`)
}

test('meeko check warns once per file of each symbol of @meekojs/ui newer than the version of package.json', { timeout: 240_000 }, async (context) => {
	const root = await appWithUI(context, '^1.15.0')
	const raise = 'existe desde @meekojs/ui 1.16.0, pero package.json admite una versión anterior, la 1.15.0 ("^1.15.0"). Sube el rango a "^1.16.0"'
	assert.deepEqual(await warnings(root), [
		`MEEK153 warning app/pages/index.meeko:2:16 useToast ${raise}`,
		`MEEK153 warning app/pages/index.meeko:8:13 La prop pressed de <UIButton> ${raise}`,
		`MEEK153 warning app/pages/index.meeko:9:3 <UINumberInput> ${raise}`,
		'MEEK153 warning app/utils/total.ts:1:10 useNext todavía no está en ninguna versión publicada de @meekojs/ui: la aplicación fallará al instalarla desde npm. Espera a que se publique o no uses todavía ese símbolo',
	])
})

test('meeko check warns of newer events, models, snippets and fields of the objects written in the template', { timeout: 240_000 }, async (context) => {
	const root = await appWithUI(context, '^1.15.0')
	const tabs = '<UITabs model="tab" model:open="open" bind:items="[{ label: `a &amp; b`, badge: { text: `1` } }]" on:shown="() => {}"><snippet name="tab">x</snippet></UITabs>'
	await writeProjectFiles(root, { 'app/pages/index.meeko': `<script lang="ts">\n\tconst tab = signal('')\n\tconst open = signal(false)\n</script>\n\n<template>${tabs}</template>\n`, 'app/utils/total.ts': 'export const total = 1\n' })
	const at = (text: string): string => `6:${'<template>'.length + tabs.indexOf(text) + 1}`
	const names = (await warnings(root)).map((warning) => /index\.meeko:(.+) existe desde @meekojs\/ui 1\.16\.0/.exec(warning)?.[1])
	assert.deepEqual(names, [`${at('model:open')} El modelo open de <UITabs>`, `${at('badge:')} El campo items.badge de <UITabs>`, `${at('text:')} El campo items.badge.text de <UITabs>`, `${at('on:shown')} El evento shown de <UITabs>`, `${at('name="tab"')} El snippet tab de <UITabs>`])
})

const silent: ReadonlyArray<{ readonly name: string; readonly range: string; readonly ui?: Readonly<Record<string, string>> }> = [
	{ name: 'the range declares no version', range: 'workspace:*' },
	{ name: 'the index does not have the symbols', range: '^1.15.0', ui: { 'since.json': JSON.stringify({ version: '1.18.0', exports: {}, components: {} }) } },
	{ name: 'the declared version has them all', range: '^1.16.0', ui: { 'since.json': installedUI['since.json'].replace('unreleased', '1.16.0') } },
]

for (const { name, range, ui } of silent) {
	test(`meeko check does not warn about @meekojs/ui when ${name}`, { timeout: 240_000 }, async (context) => {
		assert.deepEqual(await warnings(await appWithUI(context, range, ui)), [])
	})
}
