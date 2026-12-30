import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { buildStandalone } from '../src/build.ts'
import { inlineModuleScript, inlineStylesheet, inlineStylesheetUrls, stylesheetReferences } from '../src/framework/inline-code.ts'
import { inlineSources } from '../src/server/runtime/inline-sources.ts'
import { writeStandaloneApp } from './helpers/standalone-app.ts'
import { tempProject } from './helpers/temp-project.ts'

test('inlineModuleScript keeps the value of the code and leaves nothing that ends the script', () => {
	const cases: [string, unknown][] = [
		['return "</script><!--<script>"', '</script><!--<script>'],
		["return '\\</SCRIPT>'", '</SCRIPT>'],
		['return `<!--${1}</script>`', '<!--1</script>'],
		['return /<\\/script>|<script|<!--/u.test("<script")', true],
		['return /[<!--]/.test("&")', true],
		['return 1 /* <!-- <script> */', 1],
		['const a = 1, script = 2; return a<script', true],
		['return 1 // </script>\n', 1],
	]
	for (const [body, value] of cases) {
		const inline = inlineModuleScript(`export function run(){${body}\n}`)
		assert.doesNotMatch(inline, /<!--|<\/?script/i, body)
		assert.deepEqual((new Function(inline.replace('export function run()', 'return (function()').replace(/\}$/, '})()')) as () => unknown)(), value, body)
	}
	assert.throws(() => inlineModuleScript('String.raw`</script>`'), /tagged template/)
	assert.equal(inlineModuleScript('a < b'), 'a < b')
})

test('a stylesheet cannot end its <style>, and its external URLs are found', () => {
	assert.equal(inlineStylesheet('a::after{content:"</style>"}'), 'a::after{content:"<\\/style>"}')
	assert.deepEqual(stylesheetReferences('@import "a.css";/* url(no.png) */b{background:url(data:image/png;base64,AA) url("/b.png");mask:url(#m);cursor:image-set("c.png" 1x)}'), ['/b.png', 'a.css', 'c.png'])
})

test('buildStandalone writes one document that holds its code, styles, image and props', { timeout: 120_000 }, async (context) => {
	const root = await tempProject(context, 'standalone')
	await writeStandaloneApp(root)
	const note = '</script><b>nota</b>'
	const { html } = await buildStandalone({ root, entry: 'app/views/Panel.meeko', props: { start: 3, note }, title: 'A & B' })
	assert.match(html, /^<!doctype html>.*<title>A &amp; B<\/title>/)
	assert.match(html, /Pedidos: (?:<!--.*?-->)*3/)
	assert.match(html, /src="data:image\/svg\+xml/)
	assert.doesNotMatch(html, /<script[^>]* src=|<link|\.page/)
	const { scripts, styles } = inlineSources(html)
	assert.deepEqual([scripts.length, styles.length], [1, 1], 'the hostile text neither adds nor cuts an element')
	assert.match(styles[0]!, /rgb\(1, ?2, ?3\)|#010203/)
	assert.match(styles[0]!, /rgb\(4, ?5, ?6\)|#040506/)
	assert.deepEqual(
		(await readdir(join(root, '.meeko', 'build'))).filter((name) => name.startsWith('standalone')),
		[],
	)
})

test('inlineStylesheetUrls replaces the addresses of the site that it knows', async () => {
	const css = 'a{src:url(/f.woff2?v=1);mask:url("/s.svg#m");background:url(/missing.png) url(//cdn.example/x.png) url(b.png)}'
	const known = new Map([
		['/f.woff2', 'data:F'],
		['/s.svg', 'data:S'],
	])
	assert.equal(await inlineStylesheetUrls(css, async (path) => known.get(path)), 'a{src:url("data:F");mask:url("data:S#m");background:url(/missing.png) url(//cdn.example/x.png) url(b.png)}')
})

test('buildStandalone holds the global sheets and the public files of the project and its modules with ui', { timeout: 120_000 }, async (context) => {
	const root = await tempProject(context, 'standalone-ui')
	await writeStandaloneApp(root, {
		'meeko.config.ts': "export default { theme: true, modules: ['./modules/fonts.ts'] }\n",
		'modules/fonts.ts': `import { defineMeekoModule } from '@meekojs/meeko/framework'
export default defineMeekoModule({ meta: { name: 'fonts' }, setup(_options, meeko) { meeko.addPublicFile('/_fonts/a.woff2', 'FONT') } })
`,
		'public/dot.png': 'PUBLIC',
		'app/styles/main.css': "@font-face { font-family: A; src: url('/_fonts/a.woff2'); }\nbody { background: url('/dot.png'); }\n",
		'app/views/Dot.meeko': `<script lang="ts">\nimport dot from '/dot.png'\n</script>\n\n<template><img bind:src="dot" alt="" /></template>\n`,
	})
	const { html } = await buildStandalone({ root, entry: 'app/views/Dot.meeko', ui: true })
	const image = `data:image/png;base64,${btoa('PUBLIC')}`
	assert.ok(html.includes(`<img src="${image}"`))
	const { styles, scripts } = inlineSources(html)
	assert.ok(styles[0]!.includes(`url("${image}")`))
	assert.ok(styles[0]!.includes(`url("data:font/woff2;base64,${btoa('FONT')}")`))
	assert.equal(scripts.length, 2, 'the theme and the component')
})

test('buildStandalone names what cannot go in the file or needs the application', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'standalone-errors')
	const view = (script: string, template = '<p>x</p>', style = ''): string => `<script lang="ts">\n${script}\n</script>\n\n<template>${template}</template>\n${style}`
	await writeStandaloneApp(root, {
		'app/views/Worker.meeko': view("onMounted(() => void new Worker(new URL('./task.ts', import.meta.url), { type: 'module' }))"),
		'app/views/task.ts': 'postMessage(1)\n',
		'app/views/Remote.meeko': view("onMounted(() => void import('https://cdn.example/lib.js'))"),
		'app/views/Font.meeko': view('', '<p>x</p>', '<style>p { background: url("https://cdn.example/a.png"); }</style>\n'),
		'app/views/Data.meeko': view("const orders = useApi('/api/orders')"),
		'app/views/Link.meeko': view('', '<MeekoLink to="/">Inicio</MeekoLink>'),
	})
	const cases: [string, RegExp][] = [
		['Worker', /no caben en un único archivo HTML:\n- .*task/],
		['Remote', /no caben en un único archivo HTML:\n- https:\/\/cdn\.example\/lib\.js/],
		['Font', /no caben en un único archivo HTML:\n- https:\/\/cdn\.example\/a\.png/],
		['Data', /app\/views\/Data\.meeko usa useApi/],
		['Link', /app\/views\/Link\.meeko usa <MeekoLink>/],
		['Missing', /no existe el componente/],
	]
	for (const [name, error] of cases) await assert.rejects(buildStandalone({ root, entry: `app/views/${name}.meeko` }), error, name)
	await assert.rejects(buildStandalone({ root, entry: 'app/views/Panel.meeko', props: { start: new Date() } }), TypeError)
})
