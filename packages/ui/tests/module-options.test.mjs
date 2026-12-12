import { createRoot, provide } from '@meekojs/meeko'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import configPlugin from '../dist/app/plugins/config.js'
import { uiDefaults } from '../dist/app/utils/defaults.js'
import { normalizeDefaults } from '../dist/defaults.js'
import ui from '../dist/index.js'
import { tokenStyles, validateOptions } from '../dist/options.js'
import { detectThemeNames, guardTailwind, importsEntry, insertTokens, mergedNames } from '../dist/styles.js'

test('UI validates finite token and default options and keeps CSS values within declarations', () => {
	assert.doesNotThrow(() => validateOptions({ tokens: { primary: 'var(--pill)', font: 'Inter, sans-serif', fontMono: 'ui-monospace, monospace' }, defaults: { link: { radius: 'full', variant: 'outline', color: 'neutral' } } }))
	for (const options of [{ unknown: true }, { tokens: { colour: 'red' } }, { tokens: { primary: 'red; color: blue' } }, { defaults: { button: { size: 'huge' } } }, { defaults: { button: { variant: 'primary' } } }, { defaults: { button: { shape: 'pill' } } }, { defaults: { card: { shape: 'pill' } } }]) {
		assert.throws(() => validateOptions(options), /ui:/)
	}
	assert.equal(tokenStyles(undefined), '')
	assert.match(tokenStyles({ font: 'Inter, sans-serif', fontMono: 'JetBrains Mono, monospace' }), /--ui-font-sans: Inter, sans-serif;\n {2}--ui-font-mono: JetBrains Mono, monospace;/)
	assert.match(tokenStyles({ primary: 'var(--pill)' }), /:root, :root\[data-theme\], \[data-theme\] \{/)
	assert.match(tokenStyles({ primary: 'var(--pill)' }), /--ui-color-primary: var\(--pill\);/)
	assert.match(tokenStyles({ primary: 'var(--pill)', primaryHover: 'var(--pill-hover)' }), /--ui-color-primary-9: var\(--pill\);\n[^]*--ui-color-primary-10: var\(--pill-hover\);/, 'a solid button paints steps 9 and 10 of the scale')
	assert.match(tokenStyles({ surface: 'var(--panel)' }), /--ui-color-control: var\(--panel\);/, 'an option that predates controls also paints them')
	for (const removed of ['accent', 'accentHover', 'onAccent']) assert.throws(() => validateOptions({ tokens: { [removed]: 'red' } }), /ui: unknown token/, 'the options of the removed aliases are gone')
	assert.doesNotThrow(() => validateOptions({ base: false }))
	assert.throws(() => validateOptions({ base: 'no' }), /ui: base must be a boolean/)
})

test('ui.defaults accepts class and ui for every component, and the variants of a few, with clear errors', () => {
	assert.doesNotThrow(() =>
		validateOptions({
			defaults: {
				card: { padding: 'sm', density: 'compact', variant: 'soft', color: 'primary', radius: 'xl', elevation: 'md', actionsWrap: 'auto', ui: { header: 'my-card-header' } },
				linkCard: { variant: 'glass', color: 'info', radius: 'sm', elevation: 'none', ui: { title: 'my-link-card-title' } },
				table: { density: 'compact', class: 'my-table', ui: { base: 'my-scroll', cell: 'my-cell' } },
				stat: { ui: { value: 'my-stat-value' } },
				alert: { class: 'my-alert', ui: { title: 'my-alert-title' } },
				descriptionList: { ui: { label: 'my-label' } },
				button: { variant: 'ghost', color: 'neutral', size: 'xl', radius: 'none', class: 'my-button' },
				link: { radius: 'full' },
				toast: { ui: { base: 'my-toast' } },
				tooltip: { class: 'my-tooltip' },
				markdownEditor: { ui: { bar: 'my-bar' } },
				modal: { class: undefined },
			},
		}),
	)
	const errors = [
		[{ cards: {} }, /ui: unknown defaults component cards; use one of accordion, accountSwitcher, alert, aspectRatio, attachment, attachmentGroup, avatar, badge,/],
		[{ Card: {} }, /unknown defaults component Card/],
		[{ card: 'soft' }, /ui: defaults\.card must be an object/],
		[{ card: { ui: { head: 'x' } } }, /ui: unknown slot head in defaults\.card\.ui; its slots are base, header, title, description, actions, body, footer/],
		[{ card: { ui: 'x' } }, /ui: defaults\.card\.ui must be an object/],
		[{ card: { padding: 'xl' } }, /ui: invalid defaults\.card\.padding; use one of none, sm, md, lg/],
		[{ card: { density: 'dense' } }, /ui: invalid defaults\.card\.density; use one of compact, normal, comfortable/],
		[{ card: { shape: 'pill' } }, /ui: unknown option defaults\.card\.shape; card accepts class, ui, density, variant, color, radius, elevation, padding, actionsWrap/],
		[{ card: { variant: 'elevated' } }, /ui: invalid defaults\.card\.variant; use one of surface, outline, soft, subtle, solid, glass, plain/],
		[{ card: { variant: 'ghost' } }, /ui: invalid defaults\.card\.variant;/],
		[{ card: { color: 'crimson' } }, /ui: invalid defaults\.card\.color; use one of primary, secondary, neutral, success, info, warning, danger/],
		[{ card: { elevation: 'huge' } }, /ui: invalid defaults\.card\.elevation; use one of none, xs, sm, md, lg, xl, 2xl/],
		[{ card: { appearance: { variant: 'surface' } } }, /ui: unknown option defaults\.card\.appearance/],
		[{ linkCard: { padding: 'sm' } }, /ui: unknown option defaults\.linkCard\.padding; linkCard accepts class, ui, variant, color, radius, elevation/],
		[{ card: { actionsWrap: 'wrap' } }, /ui: invalid defaults\.card\.actionsWrap; use one of inline, below, auto/],
		[{ table: { layout: 'grid' } }, /ui: unknown option defaults\.table\.layout; table accepts class, ui, density/],
		[{ alert: { tone: 'danger' } }, /unknown option defaults\.alert\.tone/],
		[{ button: { ui: { base: 'x' } } }, /unknown option defaults\.button\.ui; button accepts class, variant, color, size, radius/],
		[{ button: { tone: 'danger' } }, /unknown option defaults\.button\.tone; button accepts class, variant, color, size, radius/],
		[{ button: { variant: 'secondary' } }, /invalid defaults\.button\.variant; use one of solid, soft, surface, outline, subtle, ghost, link/],
		[{ link: { color: 'crimson' } }, /invalid defaults\.link\.color; use one of primary, secondary, neutral, success, info, warning, danger/],
		[{ toast: { class: 'x' } }, /unknown option defaults\.toast\.class; toast accepts ui/],
		[{ stat: { class: '' } }, /ui: defaults\.stat\.class must be a non-empty string of classes/],
		[{ stat: { class: ['a'] } }, /defaults\.stat\.class must be a non-empty string/],
		[{ stat: { ui: { value: 3 } } }, /ui: defaults\.stat\.ui\.value must be a non-empty string/],
	]
	for (const [defaults, message] of errors) assert.throws(() => validateOptions({ defaults }), message)
})

test('only the validated plain values of ui.defaults reach the client', () => {
	const settings = Object.assign(Object.create({ inherited: 'no' }), { class: 'mine', ui: { header: 'h', body: undefined } })
	const options = { defaults: { card: settings, stat: { ui: { value: undefined } }, table: { class: undefined } } }
	validateOptions(options)
	const normalized = normalizeDefaults(options.defaults)
	assert.deepEqual(normalized, { card: { class: 'mine', ui: { header: 'h' } } })
	assert.equal(Object.getPrototypeOf(normalized.card), Object.prototype)
	assert.equal(JSON.stringify(normalized), '{"card":{"class":"mine","ui":{"header":"h"}}}')
	const plugins = []
	ui.setup({ defaults: { stat: { class: undefined } } }, { rootDir: '/consumer', addComponentsDir() {}, addStylesheet() {}, addAutoImports() {}, addPlugin: (plugin) => plugins.push(plugin), addVitePlugin() {}, addPublicFile() {}, addHead() {} })
	assert.ok(!plugins.some((plugin) => /plugins\/config\.js$/.test(String(plugin.src))), 'defaults with nothing left install no plugin')
})

test('the module loads the base unless asked not to, and serves the fonts from a path of its own, preloading only Geist', async () => {
	const load = (options) => {
		const stylesheets = [],
			publicFiles = [],
			heads = []
		ui.setup(options, {
			rootDir: '/consumer',
			addComponentsDir() {},
			addStylesheet: (file) => stylesheets.push(String(file)),
			addAutoImports() {},
			addPlugin() {},
			addVitePlugin() {},
			addPublicFile: (path, contents, options) => publicFiles.push({ path, contents, options }),
			addHead: (head) => heads.push(head),
		})
		return { stylesheets, publicFiles, heads }
	}
	const { stylesheets, publicFiles, heads } = load({})
	// The rest of the CSS is the entry that the app's sheet imports and compiles with its Tailwind.
	assert.equal(stylesheets.length, 1, 'no precompiled sheet')
	assert.match(stylesheets[0], /src\/app\/styles\/base\.css$/, 'first, so that its layer loses to those of the app')
	assert.deepEqual(
		publicFiles.map(({ path }) => path),
		['geist-sans-variable-3626eba5', 'geist-sans-cyrillic-ext-wght-2317fa4b', 'geist-sans-cyrillic-wght-68944396', 'geist-sans-vietnamese-wght-8fa40e5d', 'geist-sans-latin-ext-wght-824f485b', 'geist-sans-latin-wght-19f9c925', 'geist-mono-variable-5d93ee62', 'geist-mono-cyrillic-ext-wght-cd880099', 'geist-mono-cyrillic-wght-4866787f', 'geist-mono-symbols2-wght-5bb66d83', 'geist-mono-vietnamese-wght-d39b6088', 'geist-mono-latin-ext-wght-1a189eb9', 'geist-mono-latin-wght-684ad5b5'].map((name) => `_meeko-ui/fonts/${name}.woff2`),
	)
	for (const { options } of publicFiles) assert.equal(options.immutable, true, 'its name has the hash of its content, so it is cached for a year')
	// Only the Latin subset of Geist is on the critical path: the rest loads when a page shows its characters.
	assert.deepEqual(
		heads.flatMap((head) => head.link.map(({ href }) => href)),
		['/_meeko-ui/fonts/geist-sans-latin-wght-19f9c925.woff2'],
	)
	assert.equal(heads[0].link[0].crossorigin, 'anonymous', 'a font preload without it is fetched twice')
	// The stylesheet, the preload and the served files name the same URLs: the ones with the hash of the content.
	const sheet = await readFile(new URL('../src/app/styles/fonts.css', import.meta.url), 'utf8')
	for (const { path } of publicFiles) assert.ok(sheet.includes(`url('/${path}')`), `fonts.css references /${path}`)
	assert.deepEqual(load({ base: false }).stylesheets, [])
})

test('the module serves the real font files', async () => {
	const contents = []
	ui.setup(
		{},
		{
			rootDir: '/consumer',
			addComponentsDir() {},
			addStylesheet() {},
			addAutoImports() {},
			addPlugin() {},
			addVitePlugin() {},
			addPublicFile: (_, value) => contents.push(value),
			addHead() {},
		},
	)
	for (const read of contents) assert.equal(Buffer.from((await read()).subarray(0, 4)).toString('latin1'), 'wOF2')
})

test('ui.tokens.page sets the page neutral per theme', () => {
	const css = tokenStyles({ page: { light: { surface: '#f8fafc', text: '#0f172a' }, dark: { surface: '#0f172a' } } })
	assert.match(css, /:root, \[data-theme='light'\] \{\n {2}--ui-color-surface-1: #f8fafc;\n {2}--ui-color-surface-12: #0f172a;\n\}/)
	assert.match(css, /:root\[data-theme='dark'\], \[data-theme='dark'\] \{\n {2}--ui-color-surface-1: #0f172a;\n\}/)
	assert.equal(tokenStyles({ page: {} }), '')
	assert.doesNotThrow(() => validateOptions({ tokens: { page: { dark: { text: 'var(--x)' } } } }))
	for (const page of [{ sepia: {} }, { light: { color: 'red' } }, { light: { surface: 'red; x: y' } }, { light: 'red' }, 'red']) {
		assert.throws(() => validateOptions({ tokens: { page } }), TypeError)
	}
})

test('configured UI installs only a static defaults plugin and puts its tokens in the sheet that imports UI', () => {
	const plugins = [],
		vite = []
	ui.setup(
		{ tokens: { primary: 'var(--pill)' }, defaults: { link: { radius: 'full' } } },
		{
			rootDir: '/consumer',
			addComponentsDir() {},
			addStylesheet() {},
			addAutoImports() {},
			addPlugin(plugin) {
				plugins.push(plugin)
			},
			addVitePlugin(plugin) {
				vite.push(plugin)
			},
			addPublicFile() {},
			addHead() {},
		},
	)
	assert.equal(plugins.length, 4)
	assert.deepEqual(plugins[0].options, { link: { radius: 'full' } })
	assert.match(String(plugins[0].src), /app\/plugins\/config\.js$/)
	const tokens = vite.find((plugin) => plugin.name === 'meeko-ui:tokens')
	// Before Tailwind inlines the imports, whichever instance of @tailwindcss/vite compiles the sheet.
	assert.equal(tokens.enforce, 'pre')
	assert.equal(tokens.transform.order, 'pre')
	const transform = (code, id) => tokens.transform.handler(code, id)
	assert.equal(transform('body {}', '/consumer/app/styles/main.css'), undefined, 'a sheet that does not import UI')
	assert.equal(transform("@import '@meekojs/ui';", '/consumer/app/components/Card.meeko?meeko&type=script'), undefined, 'only CSS')
	const { code } = transform("@import 'tailwindcss';\n@import '@meekojs/ui';\n:root { --ui-color-primary: red; }\n", '/consumer/app/styles/main.css?direct')
	assert.match(code, /@import '@meekojs\/ui';\n+:root, :root\[data-theme\], \[data-theme\] \{\n {2}--ui-color-primary: var\(--pill\);/)
	assert.ok(code.indexOf('var(--pill)') < code.indexOf('--ui-color-primary: red'), 'the rules of the sheet itself still win')
})

test('the tokens of ui.tokens go after the imports of the sheet, which keeps them valid CSS', () => {
	const tokens = ':root { --ui-color-primary: blue; }\n'
	assert.equal(insertTokens("@import 'tailwindcss';\n.a {}", tokens), undefined)
	assert.equal(insertTokens("@import '@meekojs/ui/hues';", tokens), undefined, 'the optional entry alone is not the stylesheet of UI')
	assert.equal(insertTokens("/* @import '@meekojs/ui'; */ .a {}", tokens), undefined, 'a commented import')
	assert.equal(insertTokens("@import url('@meekojs/ui');", tokens), "@import url('@meekojs/ui');\n" + tokens)
	const css = "@import 'tailwindcss';\n/* UI; */\n@import \"@meekojs/ui\";\n@import '@meekojs/ui/hues';\n@import './brand.css';\n.app { color: red; }\n"
	const result = insertTokens(css, tokens)
	assert.equal(result, css.replace("@import './brand.css';", "@import './brand.css';\n" + tokens))
	assert.equal(importsEntry(undefined), false)
	assert.equal(importsEntry("@import 'tailwindcss';"), false)
	assert.equal(importsEntry("@import 'tailwindcss';\n@import '@meekojs/ui';"), true)
	// Tailwind without its preflight: the theme and the utilities in their layers, then UI.
	const withoutPreflight = "@layer theme, base, components, utilities;\n@import 'tailwindcss/theme.css' layer(theme);\n@import 'tailwindcss/utilities.css' layer(utilities);\n@import '@meekojs/ui';\n.app {}\n"
	assert.equal(importsEntry(withoutPreflight), true)
	assert.equal(insertTokens(withoutPreflight, tokens), withoutPreflight.replace("@import '@meekojs/ui';", "@import '@meekojs/ui';\n" + tokens))
})

test('the tokens and the check of meeko dev follow the local imports of the sheet, without looping on a cycle', async (context) => {
	const tokens = ':root { --ui-color-primary: blue; }\n'
	const sheets = {
		'/app/styles/main.css': "@import 'tailwindcss';\n@import './ui.css';\n.app {}\n",
		'/app/styles/ui.css': "@import './theme/base.css';\n",
		'/app/styles/theme/base.css': "/* @import './nothing.css'; */\n@import '@meekojs/ui';\n",
		'/app/styles/a.css': "@import './b.css';",
		'/app/styles/b.css': '@import "./a.css";\n@import url(\'../styles/a.css\');',
		'/app/styles/deep.css': "@import './d1.css';",
	}
	for (let level = 1; level <= 10; level++) sheets[`/app/styles/d${level}.css`] = level === 10 ? "@import '@meekojs/ui';" : `@import './d${level + 1}.css';`
	const reads = []
	const read = (path) => {
		const key = path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
		reads.push(key)
		return sheets[key]
	}
	const main = sheets['/app/styles/main.css']
	assert.equal(importsEntry(main, '/app/styles/main.css', read), true, 'main.css → ui.css → theme/base.css → @meekojs/ui')
	assert.equal(importsEntry(main), false, 'without the path of the sheet only a direct import counts')
	assert.equal(insertTokens(main, tokens, '/app/styles/main.css', read), main.replace("@import './ui.css';", "@import './ui.css';\n" + tokens), 'after the imports of the sheet that Vite loads')
	assert.ok(!reads.includes('/app/styles/nothing.css'), 'a commented import is not followed')
	reads.length = 0
	assert.equal(importsEntry(sheets['/app/styles/a.css'], '/app/styles/a.css', read), false, 'a cycle ends')
	assert.deepEqual(reads, ['/app/styles/b.css'], 'each sheet is read once')
	assert.equal(insertTokens(sheets['/app/styles/a.css'], tokens, '/app/styles/a.css', read), undefined)
	assert.equal(importsEntry(sheets['/app/styles/deep.css'], '/app/styles/deep.css', read), false, 'the depth is bounded')
	assert.equal(importsEntry("@import './missing.css';", '/app/styles/main.css', read), false)

	// The module, on disk: no warning, and the transform of meeko-ui:tokens inserts them in main.css.
	const root = await mkdtemp(join(tmpdir(), 'meeko-ui-import-'))
	context.after(() => rm(root, { recursive: true, force: true }))
	await mkdir(join(root, 'app', 'styles'), { recursive: true })
	await writeFile(join(root, 'app', 'styles', 'main.css'), "@import 'tailwindcss';\n@import './ui.css';\n")
	await writeFile(join(root, 'app', 'styles', 'ui.css'), "@import '@meekojs/ui';\n")
	const vite = [],
		warnings = []
	await ui.setup({ tokens: { primary: 'var(--pill)' } }, { rootDir: root, dev: true, addComponentsDir() {}, addStylesheet() {}, addAutoImports() {}, addPlugin() {}, addVitePlugin: (plugin) => vite.push(plugin), addPublicFile() {}, addHead() {}, warn: (message) => warnings.push(message) })
	assert.deepEqual(warnings, [], 'main.css reaches UI through ui.css')
	const transform = vite.find((plugin) => plugin.name === 'meeko-ui:tokens').transform.handler
	const { code } = transform("@import 'tailwindcss';\n@import './ui.css';\n", join(root, 'app', 'styles', 'main.css') + '?direct')
	assert.match(code, /@import '\.\/ui\.css';\n+:root, :root\[data-theme\], \[data-theme\] \{\n {2}--ui-color-primary: var\(--pill\);/)
	await writeFile(join(root, 'app', 'styles', 'ui.css'), '.nothing {}\n')
	await ui.setup({}, { rootDir: root, dev: true, addComponentsDir() {}, addStylesheet() {}, addAutoImports() {}, addPlugin() {}, addVitePlugin() {}, addPublicFile() {}, addHead() {}, warn: (message) => warnings.push(message) })
	assert.match(warnings[0] ?? '', /no importa @meekojs\/ui/, 'and it still warns when nothing reaches UI')
})

test('UI registers @tailwindcss/vite once, lazily, and no precompiled sheet', async () => {
	const vite = [],
		stylesheets = [],
		warnings = []
	const context = (dev, rootDir) => ({ rootDir, dev, addComponentsDir() {}, addStylesheet: (file) => stylesheets.push(String(file)), addAutoImports() {}, addPlugin() {}, addVitePlugin: (plugin) => vite.push(plugin), addPublicFile() {}, addHead() {}, warn: (message) => warnings.push(message) })
	await ui.setup({}, context(false, '/consumer'))
	assert.ok(!stylesheets.some((file) => /main\.css$/.test(file)), 'the app compiles the entry of UI')
	const pending = vite.filter((plugin) => typeof plugin.then === 'function')
	assert.equal(pending.length, 1, 'one entry of plugins for Tailwind')
	assert.ok(!vite.some((plugin) => typeof plugin.name === 'string' && plugin.name.startsWith('@tailwindcss/')), 'nothing of Tailwind is loaded during setup')
	const plugins = await pending[0]
	assert.deepEqual(
		plugins.map((plugin) => plugin.name),
		['@tailwindcss/vite:scan', '@tailwindcss/vite:generate:serve', '@tailwindcss/vite:generate:build'],
	)
	assert.notEqual((await pending[0])[0], plugins[0], 'each configuration of Vite gets its own instances')
	assert.deepEqual(warnings, [], 'only meeko dev warns')
	await ui.setup({}, context(true, '/consumer'))
	assert.match(warnings[0], /app\/styles\/main\.css no importa @meekojs\/ui/)
})

test('UI declares Tailwind as the class provider of the editor, also on a Meeko without class providers', async () => {
	const providers = []
	const context = { rootDir: '/consumer', addComponentsDir() {}, addStylesheet() {}, addAutoImports() {}, addPlugin() {}, addVitePlugin() {}, addPublicFile() {}, addHead() {} }
	await ui.setup({}, { ...context, addClassProvider: (provider) => providers.push(provider) })
	assert.deepEqual(providers, [{ name: 'Tailwind CSS', vscode: ['bradlc.vscode-tailwindcss'], languages: ['tailwindcss'] }])
	// Meeko 1.8 to 1.11, which UI supports, has no addClassProvider.
	await assert.doesNotReject(async () => ui.setup({}, context))
})

test('the plugins of Tailwind step aside when the configuration of Vite already has another instance', () => {
	const calls = []
	const original = [
		{ name: '@tailwindcss/vite:scan', enforce: 'pre', configResolved: (config) => calls.push(config) },
		{ name: '@tailwindcss/vite:generate:serve', apply: 'serve', enforce: 'pre', transform: { filter: { id: /\.css$/ }, handler: () => 'compiled' } },
	]
	const plugins = guardTailwind(original)
	assert.deepEqual(
		plugins.map(({ name, enforce, apply }) => ({ name, enforce, apply })),
		original.map(({ name, enforce, apply }) => ({ name, enforce, apply })),
	)
	assert.equal(plugins[1].transform.filter, original[1].transform.filter)
	const alone = { plugins: [{ name: 'vite:css' }, ...plugins] }
	plugins[0].configResolved(alone)
	assert.deepEqual(calls, [alone])
	assert.equal(plugins[1].transform.handler('a {}', 'main.css'), 'compiled')
	const twice = { plugins: [{ name: '@tailwindcss/vite:scan' }, { name: '@tailwindcss/vite:generate:serve' }, ...plugins] }
	plugins[0].configResolved(twice)
	assert.deepEqual(calls, [alone], 'the other instance resolves its configuration')
	assert.equal(plugins[1].transform.handler('a {}', 'main.css'), undefined, 'and compiles the sheet alone')
})

test('ui.merge.textSizes accepts the names of the sizes of the project, and rejects anything else with a clear error', () => {
	assert.doesNotThrow(() => validateOptions({ merge: { textSizes: ['body', 'lead', '2xs', 'display-lg'] } }))
	assert.doesNotThrow(() => validateOptions({ merge: {} }))
	const errors = [
		[{ merge: 'body' }, /ui: merge must be an object/],
		[{ merge: { sizes: ['body'] } }, /ui: unknown option merge\.sizes; merge accepts textSizes, trackings, fontWeights, radii/],
		[{ merge: { textSizes: 'body' } }, /ui: merge\.textSizes must be an array of size names such as "body"/],
		[{ merge: { textSizes: [''] } }, /ui: invalid merge\.textSizes\[0\] ""; use the name of the size, such as "body"/],
		[{ merge: { textSizes: ['body', 'lead large'] } }, /ui: invalid merge\.textSizes\[1\] "lead large"/],
		[{ merge: { textSizes: ['text-body'] } }, /ui: merge\.textSizes\[0\] "text-body" names the class; write the size alone, "body"/],
	]
	for (const [options, message] of errors) assert.throws(() => validateOptions(options), message)
})

test('with ui.merge.textSizes the recipes and mergeClasses keep a size of the project beside a color, on the server and the client', async (context) => {
	const vite = []
	ui.setup({ merge: { textSizes: ['body', 'lead'] } }, { rootDir: '/consumer', addComponentsDir() {}, addStylesheet() {}, addAutoImports() {}, addPlugin() {}, addVitePlugin: (plugin) => vite.push(plugin), addPublicFile() {}, addHead() {} })
	const merge = vite.find((plugin) => plugin.name === 'meeko-ui:merge')
	const { createServer } = await import(pathToFileURL(fileURLToPath(new URL('../../meeko/node_modules/vite/dist/node/index.js', import.meta.url))).href)
	const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, plugins: [merge], server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
	context.after(() => server.close())
	const { mergeClasses, textTheme } = await server.ssrLoadModule(fileURLToPath(new URL('../dist/app/theme/index.js', import.meta.url)))
	assert.equal(mergeClasses('text-ui-muted', 'text-body'), 'text-ui-muted text-body')
	assert.equal(mergeClasses('text-body', 'text-lead'), 'text-lead', 'two sizes are still one group')
	assert.match(textTheme({ color: 'muted', class: 'text-lead' }), /\btext-ui-muted\b.*\btext-lead\b/)
	// The client loads the same module of the package, with the same sizes.
	assert.match((await server.transformRequest('/dist/app/utils/merge-options.js')).code, /\["body","lead"\]/)
	const unconfigured = await import('../dist/app/theme/index.js')
	assert.equal(unconfigured.mergeClasses('text-ui-muted', 'text-body'), 'text-body', 'without the option, a size of the project is a color')
})

test('the @theme of the sheet of the app registers its text sizes, trackings, weights and radii for Tailwind Merge without ui.merge', () => {
	const sheets = {
		'/app/main.css': "@import 'tailwindcss';\n@import '@meekojs/ui';\n@import './theme.css';\n/* @theme { --text-ghost: 1rem; } */\n@theme { --text-body: 1rem; --text-body--line-height: 1.5; --radius-pill: 2rem; }",
		'/app/theme.css': "@theme inline { --text-*: initial; --text-lead: 1.25rem; --tracking-wide-xl: 0.1em; --font-weight-heavy: 850; }\n@import './cycle.css';",
		'/app/cycle.css': "@import './main.css';\n@theme static { --text-lead: 1.25rem; --color-brand: red; }",
	}
	const detected = detectThemeNames('/app/main.css', (path) => sheets[path])
	assert.deepEqual({ ...detected, files: undefined }, { textSizes: ['lead', 'body'], trackings: ['wide-xl'], fontWeights: ['heavy'], radii: ['pill'], files: undefined }, 'a modifier and a color are not names, a comment is not a theme, and a reset drops what came before')
	assert.deepEqual(detected.files, ['/app/main.css', '/app/theme.css', '/app/cycle.css'])
	assert.equal(
		mergedNames(
			undefined,
			detectThemeNames('/app/none.css', () => undefined),
		).code,
		undefined,
		'without names the module of the package stays as it is',
	)
	assert.equal(mergedNames({ textSizes: ['body', 'x'], radii: ['pill'] }, detected).code, 'export const projectTextSizes = ["body","x","lead"]\nexport const projectTrackings = ["wide-xl"]\nexport const projectFontWeights = ["heavy"]\nexport const projectRadii = ["pill"]\n', 'ui.merge and the sheet add up, once each')
})

test('ui.merge validates trackings, fontWeights and radii like the text sizes', () => {
	assert.doesNotThrow(() => validateOptions({ merge: { trackings: ['wide-xl'], fontWeights: ['heavy'], radii: ['pill'] } }))
	assert.throws(() => validateOptions({ merge: { radii: ['rounded-pill'] } }), /merge\.radii\[0\] "rounded-pill" names the class; write the name alone, "pill"/)
	assert.throws(() => validateOptions({ merge: { fontWeights: 'heavy' } }), /merge\.fontWeights must be an array of names/)
})

test('with the names of the project the recipes keep a tracking, a weight and a radius of the project apart from the ones of Tailwind', async (context) => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-ui-theme-'))
	context.after(() => rm(root, { recursive: true, force: true }))
	await mkdir(join(root, 'app', 'styles'), { recursive: true })
	await writeFile(join(root, 'app', 'styles', 'main.css'), "@import 'tailwindcss';\n@import '@meekojs/ui';\n@theme { --text-body: 1rem; --radius-pill: 2rem; --font-weight-heavy: 850; --tracking-wide-xl: 0.1em; }")
	const vite = []
	ui.setup({}, { rootDir: root, addComponentsDir() {}, addStylesheet() {}, addAutoImports() {}, addPlugin() {}, addVitePlugin: (plugin) => vite.push(plugin), addPublicFile() {}, addHead() {} })
	const merge = vite.find((plugin) => plugin.name === 'meeko-ui:merge')
	const { createServer } = await import(pathToFileURL(fileURLToPath(new URL('../../meeko/node_modules/vite/dist/node/index.js', import.meta.url))).href)
	const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, plugins: [merge], server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
	context.after(() => server.close())
	const { mergeClasses } = await server.ssrLoadModule(fileURLToPath(new URL('../dist/app/theme/index.js', import.meta.url)))
	assert.equal(mergeClasses('text-ui-muted', 'text-body'), 'text-ui-muted text-body', 'detected from the @theme, no ui.merge')
	assert.equal(mergeClasses('rounded-md', 'rounded-pill'), 'rounded-pill')
	assert.equal(mergeClasses('rounded-pill', 'rounded-md'), 'rounded-md')
	assert.equal(mergeClasses('tracking-tight', 'tracking-wide-xl'), 'tracking-wide-xl')
	assert.equal(mergeClasses('font-sans', 'font-heavy'), 'font-sans font-heavy', 'a weight is not a family')
	assert.equal(mergeClasses('font-bold', 'font-heavy'), 'font-heavy')
})

test('UI defaults remain isolated between providers and fall back outside a configured application', () => {
	assert.deepEqual(
		createRoot((dispose) => {
			const result = uiDefaults()
			dispose()
			return result
		}),
		{},
	)
	for (const radius of ['full', 'md']) {
		const values = new Map()
		configPlugin.setup({ provide: (key, value) => values.set(key, value) }, { link: { radius } })
		createRoot((dispose) => {
			for (const [key, value] of values) provide(key, value)
			assert.equal(uiDefaults().link.radius, radius)
			dispose()
		})
	}
})

test('UI module configuration and action variants have checked public types', () => {
	const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url))
	execFileSync(process.execPath, [tsc, '--ignoreConfig', '--noEmit', '--strict', '--skipLibCheck', '--module', 'nodenext', '--target', 'es2022', fileURLToPath(new URL('./types/ui-options.ts', import.meta.url))], { stdio: 'pipe' })
})
