import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type * as client_tsTypes from '../src/app/runtime/client.ts'
import type { RouteRecord } from '../src/app/runtime/router.ts'
import type * as framework_render_tsTypes from '../src/server/runtime/framework-render.ts'

import { compile } from '../src/compiler.ts'
import { generateRouteBlockTypes } from '../src/compiler/codegen/route-block-types.ts'
import { MeekoCompileError } from '../src/compiler/parser/sfc.ts'
import { assertRouteBlockPlacement } from '../src/compiler/transforms/route-block.ts'
import { discoverConfiguredRoutes } from '../src/framework/config.ts'
import { isLayoutClaimSource, isRouteOptionsSource, layoutClaimKey } from '../src/framework/dev-watch.ts'
import { generateRoutes } from '../src/framework/generate.ts'
import { extractLayoutPages, layoutPagesClaim, layoutPatternMatches, unmatchedLayoutPages } from '../src/framework/layout-pages.ts'
import { generatePageContracts } from '../src/framework/page-contracts-generate.ts'
import { discoverLayouts, discoverRoutes } from '../src/framework/routes-discovery.ts'
import { createTempProject, linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

async function put(root: string, path: string, source: string): Promise<void> {
	const file = join(root, path)
	await mkdir(dirname(file), { recursive: true })
	await writeFile(file, source)
}

const outlet = '<template><MeekoOutlet /></template>\n'
const claiming = (pages: string, rest = ''): string => `<script lang="ts">
defineLayout({ pages: ${pages} });
${rest}</script>
<template><MeekoOutlet /></template>
`
const page = (name: string): string => `<template><p>${name}</p></template>\n`
const withOptions = (options: string, name = 'p'): string => `<script server lang="ts">
export const route = definePage(${options});
</script>
<template><p>${name}</p></template>
`

/** Each route as `id → [layouts relative to root] (layout name + props)`. */
function summary(root: string, routes: readonly RouteRecord[]): Record<string, string> {
	const relative = (file: string): string => file.slice(root.length + 1).replaceAll('\\', '/')
	return Object.fromEntries(routes.map((route) => [route.id, `${route.layouts.map(relative).join(' > ')}${route.layout ? ` (${route.layout.name}${route.layout.props ? ` ${JSON.stringify(route.layout.props)}` : ''})` : ''}`]))
}

test('pages patterns match the page path: * within a segment, ** across segments, ! excludes, groups literally', () => {
	const matches = (pattern: string, path: string): boolean => layoutPatternMatches(pattern, path)
	assert.equal(matches('settings/**', 'settings/index'), true)
	assert.equal(matches('settings/**', 'settings/a/b'), true)
	// ** also stands for no segment at all.
	assert.equal(matches('settings/**', 'settings'), true)
	assert.equal(matches('settings/**', 'settingsx/index'), false)
	assert.equal(matches('**', 'index'), true)
	assert.equal(matches('**/index', 'index'), true)
	assert.equal(matches('**/index', 'a/b/index'), true)
	assert.equal(matches('a/**/z', 'a/z'), true)
	assert.equal(matches('a/**/z', 'a/b/c/z'), true)
	assert.equal(matches('a/**/z', 'a/b/c/y'), false)
	assert.equal(matches('reports/*', 'reports/monthly'), true)
	assert.equal(matches('reports/*', 'reports/monthly/index'), false)
	assert.equal(matches('reports/*ly', 'reports/monthly'), true)
	assert.equal(matches('reports/*ly', 'reports/weekly2'), false)
	assert.equal(matches('*', 'about'), true)
	assert.equal(matches('*', 'blog/index'), false)
	// Group folders and dynamic segments are written as they are: (), [] and . are not special.
	assert.equal(matches('(dashboard)/**', '(dashboard)/reports/index'), true)
	assert.equal(matches('(dashboard)/**', 'dashboard/reports/index'), false)
	assert.equal(matches('users/[id]', 'users/[id]'), true)
	assert.equal(matches('users/[id]', 'users/i'), false)
	assert.equal(matches('docs/[...path]', 'docs/[...path]'), true)
	assert.equal(matches('a.b', 'axb'), false)
	assert.equal(matches('index', 'index'), true)
	assert.equal(matches('blog', 'blog/index'), false)

	const pages = [{ text: '(dashboard)/**' }, { text: 'settings/**' }, { text: '!settings/public' }]
	assert.equal(layoutPagesClaim(pages, '(dashboard)/connections'), true)
	assert.equal(layoutPagesClaim(pages, 'settings/index'), true)
	assert.equal(layoutPagesClaim(pages, 'settings/public'), false)
	assert.equal(layoutPagesClaim(pages, 'about'), false)
	// The order does not matter: an exclusion wins wherever it is.
	assert.equal(layoutPagesClaim([{ text: '!settings/public' }, { text: 'settings/**' }], 'settings/public'), false)
	assert.equal(layoutPagesClaim([{ text: '!settings/**' }], 'settings/index'), false)
	assert.equal(layoutPagesClaim([], 'index'), false)
})

test('defineLayout is read as a literal without running the layout', () => {
	const file = '/project/app/layouts/dashboard.meeko'
	const read = (script: string): readonly string[] | undefined => extractLayoutPages(file, `<script lang="ts">\n${script}\n</script>\n<template><MeekoOutlet /></template>\n`)?.map((pattern) => pattern.text)
	assert.deepEqual(read('defineLayout({ pages: ["(dashboard)/**", `settings/**`, "!settings/public"] as const });'), ['(dashboard)/**', 'settings/**', '!settings/public'])
	assert.deepEqual(read('defineLayout({ "pages": [] });'), [])
	assert.equal(read('const props = defineProps<{ title?: string }>();'), undefined)
	// The offset points at the pattern in the .meeko file.
	const source = '<script lang="ts">\ndefineLayout({ pages: ["a/**"] });\n</script>\n<template><MeekoOutlet /></template>\n'
	const [pattern] = extractLayoutPages(file, source)!
	assert.equal(source.slice(pattern!.offset, pattern!.offset + 6), '"a/**"')
	// A component that does not parse is left to its own compilation.
	assert.equal(extractLayoutPages(file, '<script lang="ts">defineLayout({ pages: ["a"] })</script><div>'), undefined)

	const rejects = (script: string, message: RegExp): void => {
		assert.throws(() => read(script), message, script)
	}
	rejects('const pages = ["a"];\ndefineLayout({ pages });', /dashboard\.meeko: las opciones de defineLayout deben ser propiedades normales/)
	rejects('const pages = ["a"];\ndefineLayout({ pages: pages });', /dashboard\.meeko: pages de defineLayout debe ser un array literal de textos/)
	rejects('const base = ["a"];\ndefineLayout({ pages: [...base, "b"] });', /pages de defineLayout debe ser un array literal de textos/)
	rejects('const name = "a";\ndefineLayout({ pages: [`${name}/**`] });', /pages de defineLayout debe ser un array literal de textos/)
	rejects('const options = { pages: ["a"] };\ndefineLayout(options);', /defineLayout necesita un objeto literal/)
	rejects('defineLayout({ ...{ pages: ["a"] } });', /propiedades normales/)
	rejects('defineLayout({ pages: ["a"], title: "x" });', /opción de defineLayout desconocida "title"; defineLayout admite pages/)
	rejects('defineLayout({});', /defineLayout necesita pages/)
	rejects('defineLayout({ pages: ["a"] });\ndefineLayout({ pages: ["b"] });', /defineLayout aparece 2 veces; declara todas las páginas del layout en una sola llamada/)
	rejects('if (true) defineLayout({ pages: ["a"] });', /defineLayout debe ser una sentencia propia de nivel superior/)
	rejects('const value = defineLayout({ pages: ["a"] });', /defineLayout debe ser una sentencia propia de nivel superior/)
	rejects('defineLayout({ pages: ["/a"] });', /"\/a" no es un patrón de páginas válido: es una ruta relativa a app\/pages/)
	rejects('defineLayout({ pages: ["a/index.meeko"] });', /se escribe sin la extensión \.meeko/)
	rejects('defineLayout({ pages: ["a/../b"] });', /no admite segmentos vacíos, \. ni \.\./)
	rejects('defineLayout({ pages: ["!!a"] });', /sólo admite un ! al principio/)
	rejects('defineLayout({ pages: [""] });', /está vacío/)
})

test('a layout claims its pages: page > +group.ts > defineLayout > default', async (context) => {
	const root = await tempProject(context, 'layout-pages-precedence')
	await put(root, 'app/app.meeko', outlet)
	await put(root, 'app/layouts/default.meeko', outlet)
	await put(root, 'app/layouts/auth.meeko', outlet)
	await put(root, 'app/layouts/dashboard.meeko', claiming('["(dashboard)/**", "settings/**", "!settings/public"]', 'const props = defineProps<{ title?: string; showAlert?: boolean }>();\n'))
	await put(root, 'app/pages/index.meeko', page('home'))
	await put(root, 'app/pages/(dashboard)/connections.meeko', page('connections'))
	await put(root, 'app/pages/(dashboard)/reports/index.meeko', page('reports'))
	// The group's layoutProps merge onto the claimed layout, as they would onto default.
	await put(root, 'app/pages/(dashboard)/reports/+group.ts', 'export default defineGroup({ layoutProps: { title: "Informes" } });\n')
	await put(root, 'app/pages/(dashboard)/reports/monthly/+group.ts', 'export default defineGroup({ layout: "dashboard", layoutProps: { showAlert: true } });\n')
	await put(root, 'app/pages/(dashboard)/reports/monthly/index.meeko', page('monthly'))
	// A +group.ts that chooses another layout wins over the claim.
	await put(root, 'app/pages/(dashboard)/login/+group.ts', 'export default defineGroup({ layout: "auth" });\n')
	await put(root, 'app/pages/(dashboard)/login/index.meeko', page('login'))
	// So does a page's own layout, and layout: false removes it.
	await put(root, 'app/pages/(dashboard)/print.meeko', withOptions('{ layout: false }'))
	await put(root, 'app/pages/(dashboard)/own.meeko', withOptions('{ layout: "auth" }'))
	await put(root, 'app/pages/(dashboard)/reports/plain.route.ts', 'export const route = definePage({ layout: false });\n')
	await put(root, 'app/pages/(dashboard)/reports/plain.meeko', page('plain'))
	await put(root, 'app/pages/settings/index.meeko', page('settings'))
	await put(root, 'app/pages/settings/team/[id].meeko', page('team'))
	await put(root, 'app/pages/settings/public.meeko', page('public'))
	assert.deepEqual(summary(root, await discoverRoutes(root)), {
		'/': 'app/app.meeko > app/layouts/default.meeko (default)',
		'/connections': 'app/app.meeko > app/layouts/dashboard.meeko (dashboard)',
		'/login': 'app/app.meeko > app/layouts/auth.meeko (auth)',
		'/own': 'app/app.meeko > app/layouts/auth.meeko (auth)',
		'/print': 'app/app.meeko',
		'/reports': 'app/app.meeko > app/layouts/dashboard.meeko (dashboard {"title":"Informes"})',
		// Choosing the same layout keeps the props inherited for it.
		'/reports/monthly': 'app/app.meeko > app/layouts/dashboard.meeko (dashboard {"title":"Informes","showAlert":true})',
		'/reports/plain': 'app/app.meeko',
		'/settings': 'app/app.meeko > app/layouts/dashboard.meeko (dashboard)',
		'/settings/public': 'app/app.meeko > app/layouts/default.meeko (default)',
		'/settings/team/[id]': 'app/app.meeko > app/layouts/dashboard.meeko (dashboard)',
	})
	// GeneratedPageLayouts follows the manifest, so useLayout() of a claimed page is typed against it.
	const generated = await generateRoutes(root)
	const declarations = await readFile(generated.types, 'utf8')
	assert.match(declarations, /interface GeneratedPageLayouts \{[^}]*"\/connections": "dashboard";/)
	assert.match(declarations, /interface GeneratedPageLayouts \{[^}]*"\/settings\/public": "default";/)

	// Two layouts that claim the same page: an error, even if the page chooses its own layout.
	await put(root, 'app/layouts/auth.meeko', claiming('["(dashboard)/own", "login"]'))
	await assert.rejects(discoverRoutes(root), (error: Error) => {
		assert.match(error.message, /own\.meeko: la reclaman con defineLayout dos layouts, .*auth\.meeko y .*dashboard\.meeko; deja la página en el pages de uno solo, por ejemplo con "!\(dashboard\)\/own" en el otro/)
		return true
	})
	await put(root, 'app/layouts/auth.meeko', claiming('["login"]'))
	await discoverRoutes(root)
	// The default layout already wraps every page without another one.
	await put(root, 'app/layouts/default.meeko', claiming('["**"]'))
	await assert.rejects(discoverRoutes(root), /default\.meeko: defineLayout no se admite en el layout default/)
	await put(root, 'app/layouts/default.meeko', outlet)
	// A claim that cannot be read stops discovery, with the layout file.
	await put(root, 'app/layouts/auth.meeko', claiming('["login"].map((page) => page)'))
	await assert.rejects(discoverRoutes(root), /auth\.meeko: pages de defineLayout debe ser un array literal de textos/)
})

test('meeko check compares the props of an outer +group.ts with the claimed layout that an inner group chooses again', async (context) => {
	const root = await tempProject(context, 'layout-pages-contracts')
	await put(root, 'app/layouts/default.meeko', outlet)
	await put(root, 'app/layouts/dashboard.meeko', claiming('["(panel)/**"]', 'const props = defineProps<{ title?: string }>();\n'))
	await put(root, 'app/pages/index.meeko', page('home'))
	await put(root, 'app/pages/(panel)/+group.ts', 'export default defineGroup({ layoutProps: { title: "Panel" } });\n')
	await put(root, 'app/pages/(panel)/inner/+group.ts', 'export default defineGroup({ layout: "dashboard" });\n')
	await put(root, 'app/pages/(panel)/inner/page.meeko', page('inner'))
	const routes = await discoverRoutes(root)
	// Discovery keeps the outer props: the inner group chooses the layout the page already had.
	assert.deepEqual(routes.find((route) => route.id === '/inner/page')?.layout?.props, { title: 'Panel' })
	await generateRouteBlockTypes(root, routes)
	const contracts = await readFile(await generatePageContracts(root), 'utf8')
	assert.match(contracts, /__CheckLayoutProps<\{"title":"Panel"\}, import\("[^"]*app\/layouts\/dashboard\.meeko"\)\.ComponentProps, "app\/pages\/\(panel\)\/\+group\.ts", "dashboard">/)
})

test('without default, a claimed page gets its layout and the others none', async (context) => {
	const root = await tempProject(context, 'layout-pages-no-default')
	await put(root, 'app/pages/+layout.meeko', outlet)
	await put(root, 'app/layouts/docs.meeko', claiming('["docs/**"]'))
	await put(root, 'app/pages/index.meeko', page('home'))
	await put(root, 'app/pages/docs/index.meeko', page('docs'))
	assert.deepEqual(summary(root, await discoverRoutes(root)), {
		'/': 'app/pages/+layout.meeko',
		'/docs': 'app/layouts/docs.meeko > app/pages/+layout.meeko (docs)',
	})
})

test('claims of a layer apply only to its own pages, and the project may override the layout', async (context) => {
	const root = await tempProject(context, 'layout-pages-layers')
	await linkRepositoryPackages(root)
	await put(root, 'meeko.config.mjs', 'export default { layers: ["./layers/base"] };\n')
	await put(root, 'app/layouts/default.meeko', outlet)
	await put(root, 'app/layouts/site.meeko', claiming('["**", "!index"]'))
	await put(root, 'app/pages/index.meeko', page('home'))
	await put(root, 'app/pages/about.meeko', page('about'))
	await put(root, 'app/pages/blog/index.meeko', page('blog'))
	await put(root, 'layers/base/app/layouts/docs.meeko', claiming('["docs/**", "blog/**"]'))
	await put(root, 'layers/base/app/pages/docs/index.meeko', page('docs'))
	await put(root, 'layers/base/app/pages/docs/guide.meeko', page('guide'))
	assert.deepEqual(summary(root, await discoverConfiguredRoutes(root)), {
		'/': 'app/layouts/default.meeko (default)',
		'/about': 'app/layouts/site.meeko (site)',
		// The layer's docs layout claims blog/** only among the layer's pages; the project's site layout
		// claims only the project's.
		'/blog': 'app/layouts/site.meeko (site)',
		'/docs': 'layers/base/app/layouts/docs.meeko (docs)',
		'/docs/guide': 'layers/base/app/layouts/docs.meeko (docs)',
	})
	// The project's layout of the same name wraps the pages the layer's claims; its own claims stay its own.
	await put(root, 'app/layouts/docs.meeko', outlet)
	assert.deepEqual(summary(root, await discoverConfiguredRoutes(root)), {
		'/': 'app/layouts/default.meeko (default)',
		'/about': 'app/layouts/site.meeko (site)',
		'/blog': 'app/layouts/site.meeko (site)',
		'/docs': 'app/layouts/docs.meeko (docs)',
		'/docs/guide': 'app/layouts/docs.meeko (docs)',
	})
	// MEEK145: a positive pattern without pages of its own source, located at the pattern.
	await put(root, 'app/layouts/site.meeko', claiming('["**", "!index", "docs/**", "!nothing/**"]'))
	const sources = [root, join(root, 'layers', 'base')]
	const warnings = await unmatchedLayoutPages(await Promise.all(sources.map(async (source) => ({ root: source, layouts: await discoverLayouts(source) }))))
	assert.deepEqual(
		warnings.map((warning) => [warning.code, warning.severity, warning.filename.slice(root.length + 1).replaceAll('\\', '/'), warning.location.line, warning.location.column]),
		[
			['MEEK145', 'warning', 'app/layouts/site.meeko', 2, 40],
			['MEEK145', 'warning', 'layers/base/app/layouts/docs.meeko', 2, 35],
		],
	)
	assert.match(warnings[0]!.message, /El patrón "docs\/\*\*" de defineLayout no coincide con ninguna página de app\/pages/)
	// A pattern without pages is not a discovery error: deleting the last page keeps meeko dev running.
	await discoverConfiguredRoutes(root)
})

test('defineLayout is only admitted in a named layout of app/layouts (MEEK144)', () => {
	const roots = ['/project', '/project/layers/base']
	const source = '<script lang="ts">\nconst x = 1;\ndefineLayout({ pages: ["a/**"] });\n</script>\n<template><MeekoOutlet /></template>\n'
	const placement = (file: string, text = source): MeekoCompileError | undefined => {
		try {
			assertRouteBlockPlacement(text, file, roots)
			return undefined
		} catch (error) {
			if (error instanceof MeekoCompileError) return error
			throw error
		}
	}
	for (const file of ['/project/app/layouts/dashboard.meeko', '/project/app/layouts/admin/panel.meeko', '/project/layers/base/app/layouts/docs.meeko']) {
		assert.equal(placement(file), undefined, file)
	}
	for (const file of ['/project/app/pages/index.meeko', '/project/app/pages/+layout.meeko', '/project/app/components/Card.meeko', '/project/app/app.meeko', '/project/app/error.meeko', '/project/app/layouts/_parts.meeko', '/elsewhere/app/layouts/docs.meeko']) {
		const error = placement(file)
		assert.equal(error?.diagnostic.code, 'MEEK144', file)
		assert.match(error!.diagnostic.message, /defineLayout sólo se admite en un layout con nombre de app\/layouts/)
		assert.deepEqual([error!.diagnostic.location.line, error!.diagnostic.location.column], [3, 1])
	}
	const fallback = placement('/project/app/layouts/default.meeko')
	assert.equal(fallback?.diagnostic.code, 'MEEK144')
	assert.match(fallback!.diagnostic.message, /no se admite en app\/layouts\/default\.meeko/)
	// The name alone, in a comment or a property, is not the macro.
	assert.equal(placement('/project/app/pages/index.meeko', '<script lang="ts">\n// defineLayout\nconst options = { defineLayout: 1 };\n</script>\n<template><p>x</p></template>\n'), undefined)
	// In <script server>, it is a component API (MEEK108).
	assert.throws(() => compile('<script server lang="ts">\ndefineLayout({ pages: ["a"] });\n</script>\n<template><p>x</p></template>\n', '/project/app/pages/index.meeko'), /MEEK108|defineLayout sólo existe en el <script> de un componente/)
})

test('the compiler removes defineLayout from the client and SSR output, and keeps it typed for meeko check', () => {
	const file = '/project/app/layouts/dashboard.meeko'
	const source = '<script lang="ts">\ndefineLayout({ pages: ["(dashboard)/**"] });\nconst props = defineProps<{ title?: string }>();\n</script>\n<template><h1>{props.title}</h1><MeekoOutlet /></template>\n'
	// One module holds the SSR render (renderToString) and the hydration of the browser.
	for (const options of [{}, { hot: true }]) {
		const code = compile(source, file, options).code
		assert.doesNotMatch(code, /defineLayout|\(dashboard\)\/\*\*/, JSON.stringify(options))
	}
	const checked = compile(source, file, { typeCheck: true }).code
	assert.match(checked, /declare function defineLayout\(options: \{ readonly pages: readonly string\[\] \}\): void;/)
	assert.match(checked, /defineLayout\(\{ pages: \["\(dashboard\)\/\*\*"\] \}\)/)
	// Anything other than a statement of its own is MEEK144.
	assert.throws(
		() => compile('<script lang="ts">\nfunction setup() { defineLayout({ pages: ["a"] }); }\n</script>\n<template><p>x</p></template>\n', file),
		(error: unknown) => error instanceof MeekoCompileError && error.diagnostic.code === 'MEEK144' && error.diagnostic.location.line === 2,
	)
})

test('meeko dev discovers the routes again when the claims of a layout change', () => {
	const root = join('/project')
	const sources = [root, join(root, 'layers', 'base')]
	for (const file of ['app/layouts/dashboard.meeko', 'app/layouts/admin/panel.meeko', 'layers/base/app/layouts/docs.meeko']) {
		assert.equal(isLayoutClaimSource(join(root, file), sources), true, file)
		assert.equal(isRouteOptionsSource(join(root, file), sources), false, file)
	}
	for (const file of ['app/components/A.meeko', 'app/layouts/notes.md', 'app/pages/a.meeko']) assert.equal(isLayoutClaimSource(join(root, file), sources), false, file)
	const file = join(root, 'app', 'layouts', 'dashboard.meeko')
	const without = layoutClaimKey(file, outlet)
	const claims = layoutClaimKey(file, claiming('["a/**"]'))
	// Editing the rest of the layout keeps the key, so the routes are not discovered again.
	assert.equal(layoutClaimKey(file, claiming('["a/**"]', 'const title = "x";\n')), claims)
	assert.notEqual(claims, without)
	assert.notEqual(layoutClaimKey(file, claiming('["a/**", "b"]')), claims)
	// An unreadable claim changes the key too: discovery then reports it.
	assert.match(layoutClaimKey(file, claiming('pages')), /^error: .*pages de defineLayout/)
})

// The runtime renders what discovery decides: a claimed page is wrapped by its layout in SSR, hydrates
// with it, and a navigation between two pages of the same layout keeps it mounted.
test('a claimed page renders inside its layout in SSR, hydrates, and keeps it mounted across navigations', { timeout: 30_000 }, async () => {
	const project = await createTempProject('layout-pages-runtime')
	try {
		const root = project.root
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		const shell = (classes: string, extra = ''): string => `<script lang="ts">
${extra}import { signal } from "@meekojs/meeko";
import type { Component } from "@meekojs/meeko";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
const filter = signal("");
</script>
<template><div class="${classes}"><input class="${classes}-input" model="filter"><component is="props.outlet"></component></div></template>`
		await put(root, 'app/layouts/default.meeko', shell('default'))
		await put(root, 'app/layouts/dashboard.meeko', shell('dashboard', 'defineLayout({ pages: ["(dashboard)/**"] });\n'))
		await put(root, 'app/pages/index.meeko', '<template><p class="page">home</p></template>')
		await put(root, 'app/pages/(dashboard)/a.meeko', '<template><p class="page">a</p></template>')
		await put(root, 'app/pages/(dashboard)/b.meeko', '<template><p class="page">b</p></template>')
		const routes = await discoverRoutes(root)
		assert.deepEqual(
			routes.map((route) => [route.id, route.layout?.name]).sort(([left], [right]) => String(left).localeCompare(String(right))),
			[
				['/', 'default'],
				['/a', 'dashboard'],
				['/b', 'dashboard'],
			],
		)
		const runtimePath = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
		const modules: Record<string, ClientComponent> = {}
		for (const file of new Set(routes.flatMap((route) => [route.file, ...route.layouts]))) {
			const code = compile(await readFile(file, 'utf8'), file)
				.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtimePath('src/internal.ts')}`)
				.replaceAll(`from "@meekojs/meeko/framework"`, `from ${runtimePath('src/framework.ts')}`)
				.replaceAll(`from "@meekojs/meeko"`, `from ${runtimePath('src/index.ts')}`)
			assert.doesNotMatch(code, /defineLayout/)
			const target = `${file}.ts`
			await writeFile(target, code)
			modules[file] = (await import(pathToFileURL(target).href)) as ClientComponent
		}
		const { createFrameworkHandler } = (await import(pathToFileURL(resolve('src/server/runtime/framework-render.ts')).href)) as typeof framework_render_tsTypes
		const { mountClientApp } = (await import(pathToFileURL(resolve('src/app/runtime/client.ts')).href)) as typeof client_tsTypes
		const server = createFrameworkHandler({ routes, loadPage: async (file) => modules[file]!, loadRoute: async () => ({}) as never })
		const url = 'https://example.test/a'
		const html = await (await server(new Request(url, { headers: { accept: 'text/html' } }))).text()
		assert.match(html, /<div class="dashboard">[\s\S]*<p class="page"[^>]*>a<\/p>/)
		assert.doesNotMatch(html, /class="default"/)
		const browser = new HappyWindow({ url })
		browser.document.write(html)
		const mount = browser.document.getElementById('app')!
		const errors: unknown[] = []
		const app = await mountClientApp({
			routes,
			root: mount as unknown as Element,
			payload: browser.document.getElementById('meeko-payload')!.textContent!,
			loadPage: async (file) => modules[file]!,
			serverData: true,
			fetch: ((input: RequestInfo | URL, init?: RequestInit) => server(new Request(input, init))) as typeof fetch,
			onNavigationError: (error) => {
				errors.push(error)
			},
			onError: (error) => {
				errors.push(error)
			},
			browser: browser as unknown as Window,
		})
		try {
			const input = mount.querySelector('.dashboard-input') as unknown as HTMLInputElement
			assert.ok(input, html)
			input.value = 'buscando'
			input.dispatchEvent(new (browser as unknown as typeof globalThis).Event('input', { bubbles: true }))
			assert.equal(await app.navigate('/b'), true)
			// The same layout stays mounted, with its state.
			assert.equal(mount.querySelector('.dashboard-input'), input)
			assert.equal((mount.querySelector('.dashboard-input') as unknown as HTMLInputElement).value, 'buscando')
			assert.equal(mount.querySelector('.page')?.textContent, 'b')
			// A page that no layout claims goes back to default.
			assert.equal(await app.navigate('/'), true)
			assert.equal(mount.querySelector('.dashboard'), null)
			assert.ok(mount.querySelector('.default'))
			assert.equal(mount.querySelector('.page')?.textContent, 'home')
			assert.deepEqual(errors, [])
		} finally {
			app.dispose()
			await browser.happyDOM.abort()
		}
	} finally {
		await project.remove()
	}
})
