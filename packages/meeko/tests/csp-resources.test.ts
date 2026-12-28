import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import type { ContentSecurityPolicy } from '../src/server/runtime/csp.ts'

import { configuredContentSecurityPolicy, warnBlockedResources } from '../src/framework/csp-build-warnings.ts'
import { blockedResourceLines, blockedResources, type PageResource, resourcesOfCss, resourcesOfHead, resourcesOfHtml } from '../src/framework/csp-resources.ts'
import { secureDefaultPolicy } from '../src/framework/secure-defaults.ts'

const SITE = 'https://shop.example'

/** The `[kind, url]` pairs that the CSP would block, with the directive that blocks them. */
function blockedOf(html: string, policy: ContentSecurityPolicy | undefined, site: string | null = SITE): Array<readonly [string, string, string]> {
	return blockedResources(policy, resourcesOfHtml(html), { site: site ?? undefined }).map((entry) => [entry.resource.kind, entry.resource.url, entry.suggestion] as const)
}

const withDefaults = (directives: ContentSecurityPolicy = {}): ContentSecurityPolicy => ({ ...secureDefaultPolicy, ...directives })

test('the base policy of secureDefaults blocks each kind of resource from another origin', () => {
	const cases: Array<[string, string, string, string]> = [
		['external script', '<script src="https://cdn.example/a.js"></script>', 'script', "script-src 'self' https://cdn.example"],
		['external stylesheet', '<link rel="stylesheet" href="https://fonts.example/c.css">', 'style', "style-src 'self' 'unsafe-inline' https://fonts.example"],
		['external image', '<img src="https://images.example/a.png" alt="">', 'image', "img-src 'self' data: https://images.example"],
		['external iframe', '<iframe src="https://maps.example/embed"></iframe>', 'frame', "frame-src 'self' https://maps.example"],
		['external video', '<video src="https://media.example/v.mp4"></video>', 'media', "media-src 'self' https://media.example"],
		['external embed', '<embed src="https://files.example/a.pdf">', 'object', 'object-src https://files.example'],
		['external icon', '<link rel="icon" href="https://icons.example/f.ico">', 'image', "img-src 'self' data: https://icons.example"],
		['external preload font', '<link rel="preload" as="font" href="https://fonts.example/f.woff2" crossorigin>', 'font', "font-src 'self' https://fonts.example"],
		['modulepreload of another origin', '<link rel="modulepreload" href="https://cdn.example/m.js">', 'script', "script-src 'self' https://cdn.example"],
		['external srcset candidate', '<img src="/a.png" srcset="/a.png 1x, https://images.example/a2.png 2x" alt="">', 'image', "img-src 'self' data: https://images.example"],
		['external font in a style element', '<style>@font-face{font-family:A;src:url("https://fonts.example/a.woff2") format("woff2")}</style>', 'font', "font-src 'self' https://fonts.example"],
		['external background in a style element', '<style>.a{background:url(https://images.example/b.png)}</style>', 'image', "img-src 'self' data: https://images.example"],
	]
	for (const [name, html, kind, suggestion] of cases) {
		const [blocked, ...rest] = blockedOf(html, secureDefaultPolicy)
		assert.deepEqual(rest, [], name)
		assert.equal(blocked?.[0], kind, name)
		assert.equal(blocked?.[2], suggestion, name)
	}
})

test('what the policy admits is not reported', () => {
	const cases: Array<[string, string, ContentSecurityPolicy | undefined]> = [
		['a relative script', '<script src="/assets/app.js" type="module"></script>', secureDefaultPolicy],
		['a script of the site origin', '<script src="https://shop.example/assets/app.js"></script>', secureDefaultPolicy],
		['an image from a root-relative path', '<img src="/logo.png" alt="">', secureDefaultPolicy],
		['an inline script and style', '<script>1</script><style>a{color:red}</style>', secureDefaultPolicy],
		['the empty data URL of the default icon', '<link rel="icon" href="data:,">', secureDefaultPolicy],
		['a data image', '<img src="data:image/png;base64,AAAA" alt="">', secureDefaultPolicy],
		['a link that loads nothing', '<link rel="canonical" href="https://other.example/"><link rel="preconnect" href="https://cdn.example"><a href="https://other.example/">a</a>', secureDefaultPolicy],
		['an inert template', '<template><img src="https://images.example/a.png"></template>', secureDefaultPolicy],
		['a URL fragment of a style', '<style>.a{filter:url(#blur)}</style>', secureDefaultPolicy],
		['an external script without a policy', '<script src="https://cdn.example/a.js"></script><img src="https://images.example/a.png">', undefined],
		['an external image with an img-src of the project', '<img src="https://images.example/a.png">', withDefaults({ 'img-src': ["'self'", 'https://images.example'] })],
		['a data image with img-src data:', '<img src="data:image/png;base64,AAAA">', withDefaults({ 'img-src': ["'self'", 'data:'] })],
		['a wildcard host', '<script src="https://a.cdn.example/x.js"></script>', withDefaults({ 'script-src': ["'self'", 'https://*.cdn.example'] })],
		['a host without scheme', '<script src="https://cdn.example/x.js"></script>', withDefaults({ 'script-src': ["'self'", 'cdn.example'] })],
		['a scheme source', '<img src="https://images.example/a.png">', withDefaults({ 'img-src': ['https:'] })],
		['a path prefix', '<script src="https://cdn.example/lib/x.js"></script>', withDefaults({ 'script-src': ["'self'", 'https://cdn.example/lib/'] })],
		['an exact path', '<script src="https://cdn.example/lib/x.js?v=1"></script>', withDefaults({ 'script-src': ['https://cdn.example/lib/x.js'] })],
		['an explicit port', '<img src="https://images.example:8443/a.png">', withDefaults({ 'img-src': ['https://images.example:8443'] })],
		['any port', '<img src="https://images.example:8443/a.png">', withDefaults({ 'img-src': ['https://images.example:*'] })],
		['the star source', '<img src="https://images.example/a.png">', withDefaults({ 'img-src': ['*'] })],
		['a directive the policy does not have, with no default-src', '<img src="https://images.example/a.png"><iframe src="https://maps.example"></iframe>', { 'script-src': ["'self'"] }],
		['an iframe with a child-src that lists it', '<iframe src="https://maps.example/e"></iframe>', withDefaults({ 'child-src': ['https://maps.example'] })],
		['a script under strict-dynamic, which ignores host sources', '<script src="https://cdn.example/a.js"></script>', { 'script-src': ["'strict-dynamic'", "'nonce-abc'"] }],
	]
	for (const [name, html, policy] of cases) assert.deepEqual(blockedOf(html, policy), [], name)
})

test('the most specific directive of the policy decides, and the suggestion extends that one', () => {
	const cases: Array<[string, string, ContentSecurityPolicy, string, string]> = [
		['script-src-elem over script-src', '<script src="https://cdn.example/a.js"></script>', { 'script-src': ['https://cdn.example'], 'script-src-elem': ["'self'"] }, 'script-src-elem', "script-src-elem 'self' https://cdn.example"],
		['style-src-elem over style-src', '<link rel="stylesheet" href="https://f.example/a.css">', { 'style-src': ['https://f.example'], 'style-src-elem': ["'self'"] }, 'style-src-elem', "style-src-elem 'self' https://f.example"],
		['child-src for a frame', '<iframe src="https://maps.example"></iframe>', { 'default-src': ["'self'"], 'child-src': ["'self'"] }, 'child-src', "child-src 'self' https://maps.example"],
		['an empty-ish directive that is only none', '<img src="https://images.example/a.png">', { 'img-src': ["'none'"] }, 'img-src', 'img-src https://images.example'],
		['the fallback to default-src, which gets its own directive', '<img src="https://images.example/a.png">', { 'default-src': ["'self'", 'https://app.example'] }, 'default-src', "img-src 'self' https://app.example https://images.example"],
	]
	for (const [name, html, policy, directive, suggestion] of cases) {
		const [blocked, ...rest] = blockedResources(policy, resourcesOfHtml(html), { site: SITE })
		assert.deepEqual(rest, [], name)
		assert.equal(blocked?.directive, directive, name)
		assert.equal(blocked?.suggestion, suggestion, name)
	}
})

test('a script-src of the project does not admit what only default-src covers for images', () => {
	const policy = withDefaults({ 'script-src': ["'self'", 'https://cdn.example'] })
	assert.deepEqual(blockedOf('<script src="https://cdn.example/a.js"></script><img src="https://cdn.example/a.png">', policy), [['image', 'https://cdn.example/a.png', "img-src 'self' data: https://cdn.example"]])
})

test('without a site only relative URLs are known to be of the same origin', () => {
	const html = '<img src="/a.png"><img src="//cdn.example/b.png"><img src="https://shop.example/c.png">'
	assert.deepEqual(
		blockedOf(html, secureDefaultPolicy, null).map(([, url]) => url),
		['//cdn.example/b.png', 'https://shop.example/c.png'],
	)
	assert.deepEqual(
		blockedOf(html, secureDefaultPolicy).map(([, url]) => url),
		['//cdn.example/b.png'],
	)
})

test('the head of the document is read as the resources it declares', () => {
	const resources = resourcesOfHead({
		link: [
			{ rel: 'stylesheet', href: 'https://fonts.example/c.css' },
			{ rel: 'preload', as: 'font', href: '/f.woff2' },
			{ rel: 'canonical', href: 'https://x.example/' },
		],
		script: [{ src: 'https://analytics.example/a.js', defer: true }, { children: 'console.log(1)' }],
		style: [{ children: '.a{background:url(data:image/svg+xml;base64,AAAA)}' }],
	})
	assert.deepEqual(
		resources.map(({ kind, url }) => [kind, url]),
		[
			['style', 'https://fonts.example/c.css'],
			['font', '/f.woff2'],
			['script', 'https://analytics.example/a.js'],
			['image', 'data:image/svg+xml;base64,AAAA'],
		],
	)
})

test('a stylesheet is read for fonts, images and imports, and only the declared fonts count as fonts', () => {
	const css = `
		/* url(https://ignored.example/comment.png) */
		@import url("https://fonts.example/base.css");
		@import "/local.css";
		@font-face { font-family: A; src: url(/f.woff2) format("woff2"), url('https://fonts.example/a.woff2'); }
		.a { background: url( "https://images.example/a.png" ) }
		.b { mask: url(data:image/svg+xml;base64,AAAA) }
		.c { cursor: url(/c.cur), auto }
	`
	const found = resourcesOfCss(css).map(({ kind, url }) => `${kind} ${url}`)
	assert.deepEqual(found.sort(), [
		'font /f.woff2',
		'font https://fonts.example/a.woff2',
		'image /c.cur',
		'image data:image/svg+xml;base64,AAAA',
		'image https://images.example/a.png',
		'style /local.css',
		'style https://fonts.example/base.css',
	])
})

test('the warning names the directive, the source to add and where the resource is', () => {
	const policy = secureDefaultPolicy
	const analytics: PageResource = { kind: 'script', url: 'https://analytics.example/a.js?id=1', tag: '<script src>' }
	const lines = blockedResourceLines([
		{ location: 'la página /', blocked: blockedResources(policy, [analytics], { site: SITE }) },
		{ location: 'la página /docs', blocked: blockedResources(policy, [analytics, { kind: 'image', url: 'https://images.example/a.png', tag: '<img src>' }], { site: SITE }) },
		{ location: 'la página /about', blocked: blockedResources(policy, [analytics], { site: SITE }) },
		{ location: 'la página /blog', blocked: blockedResources(policy, [analytics], { site: SITE }) },
		{ location: 'la página /contact', blocked: blockedResources(policy, [analytics], { site: SITE }) },
	])
	assert.equal(lines.length, 2)
	assert.match(lines[0]!, /^\[meeko\] Aviso: la CSP bloquearía <script src> de https:\/\/analytics\.example\/a\.js\?id=1 \(la rige default-src\)/)
	assert.match(lines[0]!, /en la página \/, la página \/docs, la página \/about y 2 más/)
	assert.match(lines[0]!, /añade https:\/\/analytics\.example a script-src: script-src 'self' https:\/\/analytics\.example\n$/)
	assert.match(lines[1]!, /<img src> de https:\/\/images\.example\/a\.png .*en la página \/docs/)
	assert.match(lines[1]!, /img-src 'self' data: https:\/\/images\.example\n$/)
})

test('the policy of the build is the one the adapter sends', () => {
	const cases: Array<[string, Parameters<typeof configuredContentSecurityPolicy>[0], Parameters<typeof configuredContentSecurityPolicy>[1], ContentSecurityPolicy | undefined]> = [
		['no server', {}, 'node', undefined],
		['secureDefaults', { server: { adapter: 'node', secureDefaults: true } }, 'node', secureDefaultPolicy],
		['secureDefaults with a directive of the project', { server: { adapter: 'node', secureDefaults: true, contentSecurityPolicy: { 'img-src': ["'self'", 'data:'] } } }, 'node', { ...secureDefaultPolicy, 'img-src': ["'self'", 'data:'] }],
		['secureDefaults with the policy turned off', { server: { adapter: 'node', secureDefaults: true, contentSecurityPolicy: false } }, 'node', undefined],
		['a policy of the project', { server: { adapter: 'cloudflare', contentSecurityPolicy: { 'default-src': ["'self'"] } } }, 'cloudflare', { 'default-src': ["'self'"] }],
		['a static policy', { server: { adapter: 'static', contentSecurityPolicy: { 'default-src': ["'self'"] } } }, 'static', { 'default-src': ["'self'"] }],
		['a node configuration built as static', { server: { adapter: 'node', secureDefaults: true } }, 'static', undefined],
	]
	for (const [name, config, adapter, expected] of cases) assert.deepEqual(configuredContentSecurityPolicy(config, adapter), expected, name)
})

test('warnBlockedResources reads the prerendered pages, the client stylesheets and the document head', async (context) => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-csp-resources-'))
	context.after(() => rm(root, { recursive: true, force: true }))
	const prerender = join(root, 'prerender')
	const client = join(root, 'client')
	await mkdir(join(prerender, 'docs'), { recursive: true })
	await mkdir(join(client, 'assets'), { recursive: true })
	await writeFile(join(prerender, 'manifest.json'), JSON.stringify({ version: 1, pages: { '/': { file: 'index.html' }, '/docs': { file: 'docs/index.html' } } }))
	await writeFile(join(prerender, 'index.html'), '<!doctype html><html><head><script src="https://analytics.example/a.js"></script></head><body><img src="/ok.png"></body></html>')
	await writeFile(join(prerender, 'docs', 'index.html'), '<!doctype html><html><head></head><body><iframe src="https://maps.example/e"></iframe></body></html>')
	await writeFile(join(client, 'assets', 'app.css'), '@font-face{font-family:A;src:url(https://fonts.example/a.woff2)}')
	await writeFile(join(client, 'assets', 'app.js'), 'const a = "url(https://ignored.example/x.png)"')

	const written: string[] = []
	await warnBlockedResources({
		policy: secureDefaultPolicy,
		site: SITE,
		prerenderDirectory: prerender,
		clientDirectory: client,
		head: { script: [{ src: 'https://analytics.example/a.js' }] },
		write: (text) => written.push(text),
	})
	const text = written.join('')
	// The same script is reported once, from the configuration, and not again from each page.
	assert.equal(written.filter((line) => line.includes('analytics.example')).length, 1)
	assert.match(text, /<script src> de https:\/\/analytics\.example\/a\.js .*en document\.head/)
	assert.match(text, /<iframe src> de https:\/\/maps\.example\/e .*en la página \/docs/)
	assert.match(text, /@font-face de https:\/\/fonts\.example\/a\.woff2 .*en assets\/app\.css/)
	assert.doesNotMatch(text, /ignored\.example/)
})

test('warnBlockedResources stays quiet without a policy and with nothing blocked', async (context) => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-csp-resources-'))
	context.after(() => rm(root, { recursive: true, force: true }))
	await mkdir(join(root, 'prerender'), { recursive: true })
	await mkdir(join(root, 'client'), { recursive: true })
	await writeFile(join(root, 'prerender', 'manifest.json'), JSON.stringify({ version: 1, pages: { '/': { file: 'index.html' } } }))
	await writeFile(join(root, 'prerender', 'index.html'), '<img src="https://images.example/a.png"><script src="/a.js"></script>')
	const options = { site: SITE, prerenderDirectory: join(root, 'prerender'), clientDirectory: join(root, 'client') }

	const withoutPolicy: string[] = []
	await warnBlockedResources({ ...options, policy: undefined, write: (text) => withoutPolicy.push(text) })
	assert.deepEqual(withoutPolicy, [])

	const allowed: string[] = []
	await warnBlockedResources({ ...options, policy: withDefaults({ 'img-src': ["'self'", 'https://images.example'] }), write: (text) => allowed.push(text) })
	assert.deepEqual(allowed, [])
})
