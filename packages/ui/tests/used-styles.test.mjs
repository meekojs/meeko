import { buildProject } from '@meekojs/meeko/build'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { createFixture } from '../../../scripts/test-support/fixture.ts'
import { unusedStyles } from '../dist/used-styles.js'

const packageRoot = fileURLToPath(new URL('..', import.meta.url))
const meekoRoot = fileURLToPath(new URL('../../meeko', import.meta.url))

/** A class that only the recipe of each component has. */
const ownClass = {
	Calendar: 'h-(--ui-control-height-sm)',
	Carousel: 'snap-mandatory',
	InputOTP: 'tracking-widest',
	Progress: 'h-(--ui-progress-height)',
	Resizable: 'cursor-col-resize',
	Skeleton: 'h-(--ui-skeleton-rect-height)',
}

/** What a published component ships beside its source. */
const declaration = "import type { ComponentModule } from '@meekojs/meeko'\ndeclare const component: ComponentModule<{}>\nexport = component\n"

/**
 * The components whose classes are in the browser build of an app with these files. The app is a repository of
 * its own: inside a folder that the .gitignore of this one leaves out, Tailwind scans node_modules too. It stays on
 * the drive of the packages, because Meeko imports their components by relative path.
 */
async function styledComponents(context, files) {
	const { root } = await createFixture(context, join(packageRoot, '.meeko', 'tests'), 'used-styles-', {
		files: {
			'.git/HEAD': 'ref: refs/heads/main\n',
			'.gitignore': 'node_modules/\n.meeko/\n',
			'package.json': '{ "private": true, "type": "module" }',
			'meeko.config.mjs': "export default { modules: ['@meekojs/ui', 'kit'] }",
			'node_modules/kit/package.json': '{ "name": "kit", "type": "module", "exports": "./index.js" }',
			'node_modules/kit/index.js': `import { defineMeekoModule } from '@meekojs/meeko/framework'
export default defineMeekoModule({ meta: { name: 'kit' }, setup: (_options, meeko) => meeko.addComponentsDir(new URL('components', import.meta.url), { prefix: 'Kit' }) })`,
			'node_modules/kit/components/Meter.d.meeko.ts': declaration,
			'node_modules/kit/components/Meter.meeko': '<template><UIProgress label="Carga" bind:value="1" /></template>',
			'node_modules/kit/components/Idle.d.meeko.ts': declaration,
			'node_modules/kit/components/Idle.meeko': '<template><UICarousel label="Fotos" /></template>',
			'app/styles/main.css': "@import 'tailwindcss';\n@import '@meekojs/ui';\n",
			...files,
		},
		links: { '@meekojs/meeko': meekoRoot, '@meekojs/ui': packageRoot, tailwindcss: join(packageRoot, 'node_modules', 'tailwindcss') },
	})
	await buildProject(root)
	const assets = join(root, '.meeko', 'output', 'client', 'assets')
	const sheets = (await readdir(assets)).filter((name) => name.endsWith('.css'))
	const css = (await Promise.all(sheets.map((name) => readFile(join(assets, name), 'utf8')))).join('\n').replaceAll('\\', '')
	return Object.keys(ownClass).filter((name) => css.includes(`.${ownClass[name]}{`))
}

// One page for every way to reach a component: each build takes seconds, and the list names the one that fails.
test('the browser build styles only the components that the app reaches', async (context) => {
	const page = `<script lang="ts">
	// Loaded by name: one of UI, and one of another package that uses UIProgress.
	const load = () => Promise.all([resolveComponent('UIInputOTP'), resolveComponent('KitMeter')])
	// Composed when it runs: every component that starts so keeps its styles.
	const loadSized = (suffix: 'able') => resolveComponent(\`UIResiz\${suffix}\`)
</script>
<template>
	<UISkeleton />
	<UIDatePicker label="Fecha" />
	<button type="button" @click="load">Abrir</button>
	<button type="button" @click="() => loadSized('able')">Ajustar</button>
</template>`
	// Calendar comes with UIDatePicker, which imports it. Nothing names KitIdle, which uses UICarousel.
	assert.deepEqual(await styledComponents(context, { 'app/pages/index.meeko': page }), ['Calendar', 'InputOTP', 'Progress', 'Resizable', 'Skeleton'])
})

test('an @source of the package in the sheet of the app brings every component back', async (context) => {
	const files = {
		'app/pages/index.meeko': '<template><p>Hola</p></template>',
		'app/styles/main.css': "@import 'tailwindcss';\n@import '@meekojs/ui';\n@source '../../node_modules/@meekojs/ui/dist';\n",
	}
	assert.deepEqual(await styledComponents(context, files), Object.keys(ownClass))
})

// A recipe that the code names is a use of its component, not of all of them: reusing one, as in
// `import { skeletonTheme } from '@meekojs/ui/theme'`, is documented. When the code can reach any of them (a
// namespace, a re-export of everything, a dynamic import) every recipe keeps its styles: dropping one in use was #494.
const themeScript = (body) => `<script lang="ts">\n${body}\n</script>\n<template><p>Hola</p></template>`
for (const { title, files, expected } of [
	{
		title: 'the recipes imported by name, even renamed, keep only their own styles',
		files: { 'app/pages/index.meeko': themeScript("import { carouselTheme as slides, skeletonTheme } from '@meekojs/ui/theme'\nconst looks = [slides, skeletonTheme]") },
		expected: ['Carousel', 'Skeleton'],
	},
	{
		title: 'a namespace import keeps them all',
		files: { 'app/pages/index.meeko': themeScript("import * as themes from '@meekojs/ui/theme'\nconst look = themes.skeletonTheme") },
		expected: Object.keys(ownClass),
	},
	{
		title: 'a re-export of everything keeps them all',
		files: {
			'app/pages/index.meeko': themeScript("import { skeletonTheme } from '../utils/themes'\nconst look = skeletonTheme"),
			'app/utils/themes.ts': "export * from '@meekojs/ui/theme'\n",
		},
		expected: Object.keys(ownClass),
	},
	{
		title: 'a dynamic import keeps them all',
		files: { 'app/pages/index.meeko': themeScript("const load = () => import('@meekojs/ui/theme')") },
		expected: Object.keys(ownClass),
	},
]) {
	test(`the browser build styles ${title}`, async (context) => {
		assert.deepEqual(await styledComponents(context, files), expected)
	})
}

// Rolldown answers `load` before it resolves the imports of a module, unless it is asked to wait: since 1.4 the
// list arrives empty, and without this every component looked unused.
for (const { title, resolves, excluded } of [
	{ title: 'waits for the imports of each module', resolves: true, excluded: ['Carousel'] },
	{ title: 'keeps the whole sheet if the bundler does not tell what the registry imports', resolves: false, excluded: [] },
]) {
	test(`the search of the components in use ${title}`, async (context) => {
		const { root } = await createFixture(context, join(packageRoot, '.meeko', 'tests'), 'used-graph-', {
			files: {
				'.meeko/components.ts': '"UISkeleton": () => import("../ui/app/components/Skeleton/Index.meeko"),\n"UICarousel": () => import("../ui/app/components/Carousel/Index.meeko"),\n',
				'entry.ts': 'UISkeleton',
				'ui/app/components/Skeleton/Index.meeko': '',
				'ui/app/components/Carousel/Index.meeko': '',
			},
		})
		const file = (name) => join(root, name).replaceAll('\\', '/')
		const components = ['Skeleton', 'Carousel'].map((name) => file(`ui/app/components/${name}/Index.meeko`))
		const graph = {
			load: async ({ id, resolveDependencies }) => ({ code: '', importedIds: [], dynamicallyImportedIds: resolves && resolveDependencies && id === file('.meeko/components.ts') ? components : [] }),
		}
		const css = await unusedStyles(graph, { root, entries: [file('entry.ts')], registry: join(root, '.meeko/components.ts'), packageFolders: [file('ui/')], warn() {} })
		assert.deepEqual(
			Array.from(css.matchAll(/components\/(\w+)\//g), ([, name]) => name),
			excluded,
		)
	})
}

// The index of recipes is read in the two shapes it has: the source reexports each recipe in place, and the
// published module imports them and exports them at the end.
for (const { title, extension, index } of [
	{
		title: 'reexports in place',
		extension: 'ts',
		index: "export { skeletonTheme } from '../components/Skeleton/theme'\nexport { carouselTheme as slides } from '../components/Carousel/theme'\nexport type { SkeletonThemeProps } from '../components/Skeleton/theme'\n",
	},
	{
		title: 'imports and then exports',
		extension: 'js',
		index: 'import { skeletonTheme } from "../components/Skeleton/theme.js";\nimport { carouselTheme as slides } from "../components/Carousel/theme.js";\nexport { skeletonTheme, slides };\n',
	},
]) {
	test(`a recipe of an index that ${title} keeps only the recipe that the code names`, async (context) => {
		const { root } = await createFixture(context, join(packageRoot, '.meeko', 'tests'), 'used-recipes-', {
			files: {
				'.meeko/components.ts': '"UISkeleton": () => import("../ui/app/components/Skeleton/Index.meeko"),\n"UICarousel": () => import("../ui/app/components/Carousel/Index.meeko"),\n',
				'entry.ts': "import { slides } from './ui/app/theme/index'\nconsole.log(slides)\n",
				'ui/app/components/Skeleton/Index.meeko': '',
				'ui/app/components/Skeleton/theme.ts': '',
				'ui/app/components/Carousel/Index.meeko': '',
				'ui/app/components/Carousel/theme.ts': '',
				[`ui/app/theme/index.${extension}`]: index,
			},
		})
		const file = (name) => join(root, name).replaceAll('\\', '/')
		const modules = {
			[file('.meeko/components.ts')]: { dynamic: ['Skeleton', 'Carousel'].map((name) => file(`ui/app/components/${name}/Index.meeko`)) },
			[file('entry.ts')]: { imported: [file(`ui/app/theme/index.${extension}`)] },
			[file(`ui/app/theme/index.${extension}`)]: { imported: ['Skeleton', 'Carousel'].map((name) => file(`ui/app/components/${name}/theme.ts`)) },
		}
		const graph = { load: async ({ id }) => ({ code: '', importedIds: modules[id]?.imported ?? [], dynamicallyImportedIds: modules[id]?.dynamic ?? [] }) }
		const css = await unusedStyles(graph, { root, entries: [file('entry.ts')], registry: join(root, '.meeko/components.ts'), packageFolders: [file('ui/')], warn() {} })
		// The component that nothing names stays out; the recipe of the other one stays in.
		assert.deepEqual(Array.from(css.matchAll(/components\/([\w/.]+)"/g), ([, path]) => path).sort(), ['Carousel/Index.meeko', 'Skeleton/Index.meeko', 'Skeleton/theme.ts'])
	})
}
