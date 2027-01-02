import assert from 'node:assert/strict'
import { readdir, symlink } from 'node:fs/promises'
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
		['return /(?<script>a+)-\\k<script>/.exec("aa-aa").groups.script', 'aa'],
		['return /(?<!--)b/.test("--b")', false],
		['return /[(?<!--]/.test("&")', true],
		['return "ñ🙂\0" + `\0` + "\\\0" + "\\\\\0"', 'ñ🙂\0\0\0\\\0'],
		['return /^\0$/.test("\0")', true],
	]
	for (const [body, value] of cases) {
		const inline = inlineModuleScript(`export function run(){${body}\n}`)
		assert.doesNotMatch(inline, /<!--|<\/?script|\0/i, body)
		assert.deepEqual((new Function(inline.replace('export function run()', 'return (function()').replace(/\}$/, '})()')) as () => unknown)(), value, body)
	}
	for (const text of ['</script>', '\0']) assert.throws(() => inlineModuleScript(`String.raw\`${text}\``), /tagged template/)
	assert.equal(inlineModuleScript('a < b'), 'a < b')
})

test('a stylesheet cannot end its <style>, and its external URLs are found', () => {
	assert.equal(inlineStylesheet('a::after{content:"</style>"}'), 'a::after{content:"<\\/style>"}')
	const cases: [string, string[]][] = [
		['@import "a.css";b{content:"no.png"}', ['a.css']],
		['@import url(a.css) supports(display: grid);', ['a.css']],
		['@namespace svg url(http://www.w3.org/2000/svg);', []],
		['/* url(no.png) */b{background:url(data:image/png;base64,AA) url( "/b.png" ) URL(c.png);mask:url(#m)}', ['/b.png', 'c.png']],
		['a{content:"/*"}b{background:url(https://x.test/a.png)}c{content:"*/"}', ['https://x.test/a.png']],
		['a{background:image-set("data:image/png,a" 1x, "https://x.test/2.png" type("image/png") 2x)}', ['https://x.test/2.png']],
		['a{background:-webkit-image-set(url(a.png) 1x, url("b.png") 2x)}', ['a.png', 'b.png']],
		['.a\\"b{background:url(a\\).png)}.c\\"{color:red}', ['a).png']],
	]
	for (const [css, urls] of cases) assert.deepEqual(stylesheetReferences(css), urls, css)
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
	assert.equal(await inlineStylesheetUrls(css, async (url) => known.get(url.replace(/[?#].*$/, ''))), 'a{src:url("data:F");mask:url("data:S#m");background:url(/missing.png) url(//cdn.example/x.png) url(b.png)}')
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
		'app/views/Dot.meeko': `<script lang="ts">
import dot from '/dot.png'

const address = new URL('/dot.png', import.meta.url).href
const relative = new URL('./logo.svg', import.meta.url).href
const unknown = new URL('./data.bin9', import.meta.url).href
</script>

<template><img bind:src="dot" alt="" /><img bind:src="address" alt="" /><img bind:src="relative" alt="" /><p>{unknown}</p></template>
`,
		'app/views/data.bin9': 'BYTES',
	})
	const { html } = await buildStandalone({ root, entry: 'app/views/Dot.meeko', ui: true })
	const image = `data:image/png;base64,${btoa('PUBLIC')}`
	const sources = [...html.matchAll(/<img src="(data:[^"]+)"/g)].map((match) => match[1])
	assert.deepEqual(sources.slice(0, 2), [image, image])
	assert.match(sources[2] ?? '', /^data:image\/svg\+xml;base64,/)
	assert.ok(html.includes(`>data:application/octet-stream;base64,${btoa('BYTES')}<`), 'a file of unknown type is painted by the server too')
	const { styles, scripts } = inlineSources(html)
	assert.ok(styles[0]!.includes(`url("${image}")`))
	assert.ok(styles[0]!.includes(`url("data:font/woff2;base64,${btoa('FONT')}")`))
	assert.equal(scripts.length, 2, 'the theme and the component')
})

test('buildStandalone refuses the files of the server, by any way to inline them', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'standalone-private')
	const script = (code: string): string => `<script lang="ts">\n${code}\n</script>\n\n<template><p>x</p></template>\n`
	const style = (url: string): string => `<template><p>x</p></template>\n\n<style>p { background: url("${url}"); }</style>\n`
	const secret = 'PRIVATE_VALUE'
	await writeStandaloneApp(root, {
		'meeko.config.ts': "export default { layers: ['./layers/base'] }\n",
		'.env.local': secret,
		'server/secret.json': `"${secret}"`,
		'layers/base/server/secret.bin': secret,
		'layers/base/app/pages/base.meeko': '<template><p>base</p></template>\n',
		'public/.env': secret,
		'app/views/Address.meeko': script("const url = new URL('../../server/secret.json', import.meta.url).href"),
		'app/views/Layer.meeko': script("const url = new URL('../../layers/base/server/secret.bin', import.meta.url).href"),
		'app/views/AddressLinked.meeko': script("const url = new URL('./linked.png', import.meta.url).href"),
		'app/views/Raw.meeko': script("import text from '../../.env.local?raw'\nconst value = text"),
		'app/views/Style.meeko': style('../../.env.local'),
		'app/views/StyleServer.meeko': style('../../server/secret.json'),
		'app/views/StyleInline.meeko': style('../../server/secret.json?inline'),
		'app/views/StyleLinked.meeko': style('./linked.png'),
		'app/views/Public.meeko': style('/.env'),
	})
	await symlink(join(root, '.env.local'), join(root, 'app', 'views', 'linked.png'))
	const cases: [string, string][] = [
		['Address', '../../server/secret.json'],
		['Layer', '../../layers/base/server/secret.bin'],
		['AddressLinked', './linked.png'],
		['Raw', '.env.local'],
		['Style', '.env.local'],
		['StyleServer', 'server/secret.json'],
		['StyleInline', 'server/secret.json?inline'],
		['StyleLinked', 'linked.png'],
		['Public', '/.env'],
	]
	for (const [name, file] of cases) {
		await assert.rejects(buildStandalone({ root, entry: `app/views/${name}.meeko` }), (error: Error) => error.message.includes(`${file} es del servidor`) && !error.message.includes(secret), name)
	}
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
		'app/views/Whole.meeko': view("import * as fw from '@meekojs/meeko/framework'\nonMounted(() => void fw.navigate('/'))"),
		'app/views/Lazy.meeko': view("onMounted(async () => void (await import('@meekojs/meeko/framework')).navigate('/'))"),
		'app/views/Barrel.meeko': view("import { useApi as read } from './barrel'\nread('/api/orders')"),
		'app/views/barrel.ts': "export { useApi } from '@meekojs/meeko/framework'\n",
		'app/views/Address.meeko': view("const url = new URL('/missing.png', import.meta.url).href"),
		'app/views/Computed.meeko': view("const name = signal('logo')\nconst url = new URL(`./${name.value}.svg`, import.meta.url).href", '<img bind:src="url" alt="">'),
		'app/views/Source.meeko': view("const url = new URL('./late.ts', import.meta.url).href"),
		'.env': 'PRIVATE=1\n',
		'public/dot.png': 'PUBLIC',
		'app/views/Up.meeko': view('', '<p>x</p>', '<style>p { background: url("/../.env"); }</style>\n'),
		'app/views/Encoded.meeko': view('', '<p>x</p>', '<style>p { background: url("/%2e%2e/.env"); }</style>\n'),
		'app/views/Linked.meeko': view('', '<p>x</p>', '<style>p { background: url("/linked.txt"); }</style>\n'),
		'app/views/ImportUp.meeko': view("import env from '/../.env?raw'\nconst text = env"),
		'app/views/ImportLinked.meeko': view("import env from '/linked.txt?raw'\nconst text = env"),
		'app/views/Percent.meeko': view('', '<p>x</p>', '<style>p { background: url("/100%.png"); }</style>\n'),
		'app/views/Chosen.meeko': view("const VIEWS = defineLazyComponents({ remote: () => import('./Remote.meeko') })", '<component is="VIEWS.remote" />'),
		'app/views/Link.meeko': view('', '<MeekoLink to="/">Inicio</MeekoLink>'),
	})
	await symlink(join(root, '.env'), join(root, 'public', 'linked.txt'))
	const cases: [string, RegExp][] = [
		['Whole', /app\/views\/Whole\.meeko importa @meekojs\/meeko\/framework entero/],
		['Lazy', /app\/views\/Lazy\.meeko importa @meekojs\/meeko\/framework entero/],
		['Barrel', /app\/views\/barrel\.ts usa useApi/],
		['Address', /no caben en un único archivo HTML:\n- \/missing\.png/],
		['Computed', /Computed\.meeko pinta la dirección de un archivo local, .*logo\.svg/],
		['Source', /Source\.meeko pide la dirección de \.\/late\.ts/],
		['Up', /\/\.\.\/\.env sale de la carpeta public/],
		['Encoded', /\/%2e%2e\/\.env sale de la carpeta public/],
		['Linked', /\/linked\.txt sale de la carpeta public/],
		['ImportUp', /\/\.\.\/\.env\?raw sale de la carpeta public/],
		['ImportLinked', /\/linked\.txt\?raw sale de la carpeta public/],
		['Percent', /\/100%\.png no es una dirección válida/],
		['Worker', /no caben en un único archivo HTML:\n- .*task/],
		['Remote', /no caben en un único archivo HTML:\n- https:\/\/cdn\.example\/lib\.js/],
		['Font', /no caben en un único archivo HTML:\n- https:\/\/cdn\.example\/a\.png/],
		['Data', /app\/views\/Data\.meeko usa useApi/],
		['Chosen', /app\/views\/Chosen\.meeko usa defineLazyComponents.* no cabe en un único archivo HTML/],
		['Link', /app\/views\/Link\.meeko usa <MeekoLink>/],
		['Missing', /no existe el componente/],
	]
	for (const [name, error] of cases) await assert.rejects(buildStandalone({ root, entry: `app/views/${name}.meeko` }), error, name)
	await assert.rejects(buildStandalone({ root, entry: 'app/views/Panel.meeko', props: { start: new Date() } }), TypeError)
})
