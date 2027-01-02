import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ClientAppOptions, ClientComponent } from '../src/app/runtime/client.ts'

import { mountClientApp } from '../src/app/runtime/client.ts'
import { defineLazyComponents, identifyLazyComponents } from '../src/app/runtime/lazy-components.ts'
import { bindLazy, renderLazy } from '../src/app/runtime/lazy.ts'
import { leaveGuardsKey } from '../src/app/runtime/leave-guards.ts'
import { bindDynamic, renderComponent } from '../src/app/runtime/renderer.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { generateComponentRegistry } from '../src/autoimports/components.ts'
import { findContext, signal } from '../src/core/reactivity.ts'
import { createPageHandler } from '../src/server/runtime/framework-render.ts'
import { invalidateAll } from '../src/shared/invalidation.ts'

const ORIGIN = 'https://example.test'

const component = (name: string): ClientComponent => ({
	renderWithState: () => ({ html: `<p>${name}</p>`, state: {} }),
	renderToString: () => `<p>${name}</p>`,
	hydrateScope: () => () => {},
})

interface StaleTab {
	readonly app: Awaited<ReturnType<typeof mountClientApp>>
	readonly browser: HappyWindow
	/** The documents the tab asked for, in order: `[how, url]`. */
	readonly documents: Array<readonly [string, string]>
	readonly errors: unknown[]
}

/** A tab at `/start` whose deployment is gone: the code of `/next` fails to load with `failure`. */
async function withStaleTab(failure: unknown, run: (tab: StaleTab) => Promise<void>, options: Partial<ClientAppOptions> & { html?: string; interacted?: boolean; online?: boolean } = {}): Promise<void> {
	const { html = '<p>Start</p>', interacted = false, online = true, ...appOptions } = options
	const browser = new HappyWindow({ url: `${ORIGIN}/start` })
	const root = browser.document.createElement('main')
	root.innerHTML = html
	browser.document.body.append(root)
	const documents: Array<readonly [string, string]> = []
	const errors: unknown[] = []
	browser.location.assign = (url: string) => void documents.push(['assign', url])
	browser.location.replace = (url: string) => void documents.push(['replace', url])
	browser.location.reload = () => void documents.push(['reload', browser.location.href])
	Object.assign(browser, { fetch: async () => new Response('<!doctype html>'), stop() {} })
	Object.defineProperty(browser.navigator, 'onLine', { value: online })
	Object.defineProperty(browser.navigator, 'userActivation', { value: { hasBeenActive: interacted } })
	const app = await mountClientApp({
		routes: createRouteManifest([
			{ id: '/start', file: 'start.meeko', layouts: [] },
			{ id: '/next', file: 'next.meeko', layouts: [] },
		]),
		root: root as unknown as Element,
		payload: { v: 2, route: '/start', props: { params: {}, search: {} }, state: {} },
		loadPage: async (file) => {
			if (file === 'next.meeko') throw failure
			return component('Start')
		},
		browser: browser as unknown as Window,
		onError: (error) => void errors.push(error),
		...appOptions,
	})
	try {
		await run({ app, browser, documents, errors })
	} finally {
		app.dispose()
		await browser.happyDOM.abort()
	}
}

const missingChunks = [
	['Chromium', new TypeError(`Failed to fetch dynamically imported module: ${ORIGIN}/assets/next-a1b2.js`)],
	['Firefox', new TypeError(`error loading dynamically imported module: ${ORIGIN}/assets/next-a1b2.js`)],
	['Safari', new TypeError('Importing a module script failed.')],
	['the styles of the chunk, as Vite reports them', new Error('Unable to preload CSS for /assets/next-a1b2.css')],
] as const

for (const [name, failure] of missingChunks) {
	test(`a page whose code is gone after a deployment loads as a document: ${name}`, () =>
		withStaleTab(failure, async ({ app, documents, errors }) => {
			assert.equal(await app.navigate('/next?tab=1#details'), false)
			assert.deepEqual(documents, [['assign', `${ORIGIN}/next?tab=1#details`]])
			assert.deepEqual(errors, [], 'a recovered navigation is not a failure')
		}))
}

test('a page that is still missing after its document load reports the failure instead of looping', () =>
	withStaleTab(missingChunks[0][1], async ({ app, documents }) => {
		await app.navigate('/next')
		await assert.rejects(app.navigate('/next'), (error: unknown) => error === missingChunks[0][1])
		assert.equal(documents.length, 1)
	}))

test('a history traversal to a page whose code is gone replaces its entry, also with a fragment', () =>
	withStaleTab(missingChunks[0][1], async ({ browser, documents, errors }) => {
		browser.history.replaceState(null, '', '/next#details')
		browser.dispatchEvent(new browser.Event('popstate'))
		await new Promise((resolve) => setTimeout(resolve, 20))
		assert.deepEqual(documents, [['replace', `${ORIGIN}/next#details`]])
		assert.deepEqual(errors, [])
	}))

const unrecovered: ReadonlyArray<readonly [string, unknown, { online?: boolean }]> = [
	['the page itself throws while its module runs', new Error('boom'), {}],
	['the tab has no connection', missingChunks[0][1], { online: false }],
]

for (const [name, failure, options] of unrecovered) {
	test(`the page stays and the navigation fails when ${name}`, () =>
		withStaleTab(
			failure,
			async ({ app, documents }) => {
				await assert.rejects(app.navigate('/next'), (error: unknown) => error === failure)
				assert.deepEqual(documents, [])
			},
			options,
		))
}

/** A page with a field and `lazy` components that load when `open` is called and whose files are gone. */
function pageWithLazy(failure: unknown, { lazy = 1, guarded = false } = {}): { page: ClientComponent; open: () => Promise<void> } {
	let load!: () => void
	const opened = new Promise<void>((resolve) => {
		load = resolve
	})
	const ids = Array.from({ length: lazy }, (_, id) => id)
	const html = `<div><input>${ids.map(renderLazy).join('')}</div>`
	const page: ClientComponent = {
		renderWithState: () => ({ html, state: {} }),
		renderToString: () => html,
		hydrateScope: (scope) => {
			if (guarded) findContext(leaveGuardsKey)!.add({ active: () => true })
			const releases = ids.map((id) =>
				bindLazy(
					scope,
					id,
					'mount',
					() => opened.then(() => Promise.reject(failure)),
					() => '',
					() => () => {},
				),
			)
			return () => releases.forEach((release) => release())
		},
	}
	return {
		page,
		open: async () => {
			load()
			await new Promise((resolve) => setTimeout(resolve, 5))
		},
	}
}

/** Mounts `/start` with the page of `pageWithLazy`, whose HTML the server rendered. */
const withLazyPage = (page: ClientComponent, run: (tab: StaleTab) => Promise<void>, options: Parameters<typeof withStaleTab>[2] = {}): Promise<void> => withStaleTab(undefined, run, { ...options, html: page.renderToString({}), loadPage: async (file) => (file === 'next.meeko' ? component('Next') : page) })

test('components with load:lazy whose code is gone load the document again, once for all of them', () => {
	const { page, open } = pageWithLazy(missingChunks[0][1], { lazy: 2 })
	return withLazyPage(page, async ({ documents, errors }) => {
		await open()
		assert.deepEqual(documents, [['replace', `${ORIGIN}/start`]])
		assert.deepEqual(errors, [])
	})
})

test('a component with load:lazy that is still missing after the document load is reported', () => {
	const { page, open } = pageWithLazy(missingChunks[0][1])
	return withLazyPage(page, async ({ browser, documents, errors }) => {
		browser.sessionStorage.setItem('meeko:document-html-reload', JSON.stringify([[`${ORIGIN}/start`, Date.now()]]))
		await open()
		assert.deepEqual(documents, [])
		assert.deepEqual(errors, [missingChunks[0][1]])
	})
})

function type(browser: HappyWindow): void {
	browser.document.querySelector('input')!.dispatchEvent(new browser.Event('input', { bubbles: true }))
}

const keptPages: ReadonlyArray<readonly [string, unknown, { online?: boolean; guarded?: boolean; interacted?: boolean }, (browser: HappyWindow) => void]> = [
	['the person has typed in the page', missingChunks[0][1], {}, type],
	['the person used the page before it hydrated', missingChunks[0][1], { interacted: true }, () => {}],
	['a leave guard is active', missingChunks[0][1], { guarded: true }, () => {}],
	['the tab has no connection', missingChunks[0][1], { online: false }, () => {}],
	['the component itself throws while its module runs', new Error('boom'), {}, () => {}],
]

for (const [name, failure, { guarded = false, ...options }, before] of keptPages) {
	test(`a component with load:lazy that fails is reported without loading the document when ${name}`, () => {
		const { page, open } = pageWithLazy(failure, { guarded })
		return withLazyPage(
			page,
			async ({ browser, documents, errors }) => {
				before(browser)
				await open()
				assert.deepEqual(documents, [])
				assert.deepEqual(errors, [failure])
			},
			options,
		)
	})
}

test('what was typed in a page that is gone does not stop the recovery of the next one', () => {
	const { page, open } = pageWithLazy(missingChunks[0][1])
	return withStaleTab(
		undefined,
		async ({ app, browser, documents, errors }) => {
			type(browser)
			await app.navigate('/next')
			await open()
			assert.deepEqual(documents, [['replace', `${ORIGIN}/next`]])
			assert.deepEqual(errors, [])
		},
		{ html: '<input>', loadPage: async (file) => (file === 'next.meeko' ? page : component('Start')) },
	)
})

test('a component with load:lazy that fails after dispose neither loads the document nor is reported', () => {
	const { page, open } = pageWithLazy(missingChunks[0][1])
	return withLazyPage(page, async ({ app, documents, errors }) => {
		app.dispose()
		await open()
		assert.deepEqual(documents, [])
		assert.deepEqual(errors, [])
	})
})

/** The `resolveComponent` of a project whose `Gone` component lost its file in a deployment. */
async function staleRegistry(failure: Error, run: (resolveComponent: (name: string) => Promise<unknown>) => Promise<void>): Promise<void> {
	const root = await mkdtemp(join(tmpdir(), 'meeko-stale-registry-'))
	try {
		await mkdir(join(root, 'app', 'components'), { recursive: true })
		// As in a project: without it, Node loads the generated file as CommonJS, with a second copy of the runtime.
		await writeFile(join(root, 'package.json'), '{ "type": "module" }')
		await writeFile(join(root, 'app', 'components', 'Gone.meeko'), '<template><p>Gone</p></template>')
		const file = await generateComponentRegistry(root)
		// The generated file runs here as it is, with the sources of Meeko and a module that cannot be downloaded.
		const gone = join(root, 'gone.ts')
		await writeFile(gone, `throw new ${failure.constructor.name}(${JSON.stringify(failure.message)})`)
		const source = (await readFile(file, 'utf8')).replace('"@meekojs/meeko/internal"', JSON.stringify(pathToFileURL(join(import.meta.dirname, '..', 'src', 'internal.ts')).href)).replace(/import\("[^"]*Gone\.meeko"\)/, `import(${JSON.stringify(pathToFileURL(gone).href)})`)
		await writeFile(file, source)
		await run(((await import(pathToFileURL(file).href)) as { resolveComponent: (name: string) => Promise<unknown> }).resolveComponent)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
}

test('a component of resolveComponent whose code is gone loads the document again', () =>
	staleRegistry(missingChunks[0][1], (resolveComponent) =>
		withStaleTab(missingChunks[0][1], async ({ documents }) => {
			const outcome = await Promise.race([
				resolveComponent('Gone').then(
					() => 'resolved',
					() => 'rejected',
				),
				new Promise<string>((done) => setTimeout(done, 200, 'waiting')),
			])
			assert.deepEqual(documents, [['replace', `${ORIGIN}/start`]])
			assert.equal(outcome, 'waiting', 'the new document answers, not this one: nothing is left to report')
		}),
	))

test('a component of resolveComponent rejects with its error when someone uses the page before the new document comes', () =>
	staleRegistry(missingChunks[0][1], (resolveComponent) =>
		withStaleTab(missingChunks[0][1], async ({ browser, errors }) => {
			browser.fetch = (() => new Promise(() => {})) as unknown as typeof browser.fetch
			const component = resolveComponent('Gone')
			setTimeout(() => browser.dispatchEvent(new browser.Event('pointerdown')), 50)
			await assert.rejects(component, { message: missingChunks[0][1].message })
			assert.deepEqual(errors, [], 'its caller has the error')
		}),
	))

test('a component of resolveComponent that cannot be recovered rejects with its error', () =>
	staleRegistry(missingChunks[0][1], (resolveComponent) =>
		withStaleTab(
			missingChunks[0][1],
			async ({ documents }) => {
				await assert.rejects(resolveComponent('Gone'), { message: missingChunks[0][1].message })
				assert.deepEqual(documents, [])
			},
			{ online: false },
		),
	))

/** The options of a tab of the build `old` whose server answers the data of `/next` with the build `build`. */
function newerData(build: string | undefined): Partial<ClientAppOptions> {
	return {
		serverData: true,
		payload: { v: 2, build: 'old', route: '/start', props: { params: {}, search: {} }, state: {} },
		loadPage: async () => component('Start'),
		fetch: async () => new Response(JSON.stringify({ v: 2, ...(build === undefined ? {} : { build }), route: '/next', props: { params: {}, search: {} }, state: {} }), { headers: { 'content-type': 'application/meeko+json' } }),
	}
}

test('a navigation whose data comes from another build loads as a document', () =>
	withStaleTab(
		undefined,
		async ({ app, documents, errors }) => {
			assert.equal(await app.navigate('/next?tab=1'), false)
			assert.deepEqual(documents, [['assign', `${ORIGIN}/next?tab=1`]])
			assert.deepEqual(errors, [])
		},
		newerData('new'),
	))

for (const [name, build] of [
	['the same build', 'old'],
	['a server that names no build', undefined],
] as const) {
	test(`a navigation commits the data of ${name}`, () =>
		withStaleTab(
			undefined,
			async ({ app, documents }) => {
				assert.notEqual(await app.navigate('/next'), false)
				assert.deepEqual(documents, [])
			},
			newerData(build),
		))
}

test('a page payload names the code of the build of the server, or the build, only when it has one', async () => {
	const payloadOf = async (buildId: string | undefined, codeId?: string): Promise<{ build?: string }> => {
		const handle = createPageHandler({
			routes: createRouteManifest([{ id: '/', file: 'start.meeko', layouts: [] }]),
			loadPage: async () => component('Start'),
			...(buildId === undefined ? {} : { buildId }),
			...(codeId === undefined ? {} : { codeId }),
		})
		return (await (await handle(new Request(`${ORIGIN}/`, { headers: { accept: 'application/meeko+json' } }))).json()) as { build?: string }
	}
	assert.equal((await payloadOf('b1')).build, 'b1')
	assert.equal((await payloadOf('b1', 'c1')).build, 'c1')
	assert.equal('build' in (await payloadOf(undefined)), false)
})

test('a data refresh answered by another build applies its data and keeps the document', () => {
	let shown: Record<string, unknown> = {}
	const page: ClientComponent = {
		...component('Start'),
		hydrateScope: (_scope, props) => {
			shown = props
			return () => {}
		},
	}
	return withStaleTab(
		undefined,
		async ({ documents, errors }) => {
			await invalidateAll()
			assert.equal(shown.price, 2)
			assert.deepEqual(documents, [])
			assert.deepEqual(errors, [])
		},
		{
			...newerData('new'),
			loadPage: async () => page,
			fetch: async () => new Response(JSON.stringify({ v: 2, build: 'new', route: '/start', props: { params: {}, search: {}, price: 2 }, state: {} }), { headers: { 'content-type': 'application/meeko+json' } }),
		},
	)
})

test('a tab the browser restores with Back recovers a component whose code is gone', () => {
	const { page, open } = pageWithLazy(missingChunks[0][1])
	return withStaleTab(
		undefined,
		async ({ app, browser, documents }) => {
			await app.navigate('/next')
			const restored = new browser.Event('pageshow')
			Object.defineProperty(restored, 'persisted', { value: true })
			browser.dispatchEvent(restored)
			await open()
			assert.deepEqual(documents, [
				['assign', `${ORIGIN}/next`],
				['replace', `${ORIGIN}/start`],
			])
		},
		{ ...newerData('new'), html: page.renderToString({}), loadPage: async () => page },
	)
})

const [, , , [, missingStyles]] = missingChunks
const [[, missingModule]] = missingChunks

/** `import()` of a module whose stylesheet does not load: Vite rejects the first one and, as it asks for each stylesheet once, gives the module to the next. */
function unstyledImport<M>(module: M): () => Promise<M> {
	let asked = false
	return async () => {
		if (asked) return module
		asked = true
		throw missingStyles
	}
}

interface FirstLoad {
	readonly browser: HappyWindow
	/** Mounts the application in the document that the tab shows now. */
	readonly load: (loadPage: ClientAppOptions['loadPage'], lazy?: readonly string[]) => Promise<'hydrated' | 'reloading' | { readonly thrown: unknown }>
	readonly reloads: () => number
	readonly errors: unknown[]
}

/** The first load of `/start` in a tab, which `load` repeats as the documents that follow. */
async function withFirstLoad(run: (tab: FirstLoad) => Promise<void>, { interacted = false, online = true, arrives = true, answer = () => new Response('<!doctype html>') } = {}): Promise<void> {
	const browser = new HappyWindow({ url: `${ORIGIN}/start` })
	const errors: unknown[] = []
	let reloads = 0
	browser.location.replace = () => void reloads++
	Object.assign(browser, { fetch: async () => answer(), stop() {} })
	// The new document replaces the page before any timer; one that never comes lets them run out.
	if (!arrives) browser.setTimeout = ((done: () => void) => setTimeout(done, 5)) as unknown as typeof browser.setTimeout
	Object.defineProperty(browser.navigator, 'onLine', { value: online })
	Object.defineProperty(browser.navigator, 'userActivation', { value: { hasBeenActive: interacted } })
	const load: FirstLoad['load'] = async (loadPage, lazy = []) => {
		const root = browser.document.createElement('main')
		root.innerHTML = '<p>Start</p>'
		browser.document.body.replaceChildren(root)
		const before = reloads
		const mounted = mountClientApp({
			routes: createRouteManifest([{ id: '/start', file: 'start.meeko', layouts: ['layout.meeko'] }]),
			root: root as unknown as Element,
			payload: { v: 2, route: '/start', props: { params: {}, search: {} }, state: {}, lazy },
			loadPage,
			browser: browser as unknown as Window,
			onError: (error) => void errors.push(error),
		}).then(
			(app) => {
				app.dispose()
				return 'hydrated' as const
			},
			(thrown: unknown) => ({ thrown }),
		)
		const settled = await Promise.race([mounted, new Promise<undefined>((resolve) => setTimeout(resolve, 20))])
		return settled ?? (reloads > before ? 'reloading' : assert.fail('the application neither mounted nor failed'))
	}
	try {
		await run({ browser, load, reloads: () => reloads, errors })
	} finally {
		await browser.happyDOM.abort()
	}
}

/** The modules of `/start`: its layout without its styles, or without its code. */
const withoutStyles = (): ClientAppOptions['loadPage'] => {
	const layout = unstyledImport(component('Layout'))
	return async (file) => (file === 'layout.meeko' ? layout() : component('Start'))
}
const withoutCode: ClientAppOptions['loadPage'] = async (file) => {
	if (file === 'layout.meeko') throw missingModule
	return component('Start')
}

test('the first load whose styles do not arrive loads the document again, and hydrates without them if they are still missing', () =>
	withFirstLoad(async ({ load, reloads, errors }) => {
		assert.equal(await load(withoutStyles()), 'reloading')
		assert.deepEqual(errors, [])
		assert.equal(await load(withoutStyles()), 'hydrated')
		assert.equal(reloads(), 1)
		assert.deepEqual(errors, [missingStyles], 'the application hears about the style that is missing')
	}))

test('the first load whose code does not arrive loads the document again once, and then fails with its error', () =>
	withFirstLoad(async ({ load, reloads }) => {
		assert.equal(await load(withoutCode), 'reloading')
		assert.deepEqual(await load(withoutCode), { thrown: missingModule })
		assert.equal(reloads(), 1)
	}))

test('the first load goes on with what there is when the new document never comes', () =>
	withFirstLoad(
		async ({ browser, load, reloads, errors }) => {
			assert.deepEqual(await load(withoutCode), { thrown: missingModule })
			browser.sessionStorage.clear()
			assert.equal(await load(withoutStyles()), 'hydrated')
			assert.deepEqual([reloads(), errors], [2, [missingStyles]])
		},
		{ arrives: false },
	))

for (const [name, answer] of [
	['no document', () => new Response(null, { status: 204 })],
	['a failure', () => new Response('Bad gateway', { status: 502 })],
	['nothing', () => Promise.reject(new TypeError('Failed to fetch'))],
] as const) {
	test(`the first load keeps its document when the server answers ${name}`, () =>
		withFirstLoad(
			async ({ load, reloads }) => {
				assert.deepEqual(await load(withoutCode), { thrown: missingModule })
				assert.equal(reloads(), 0)
			},
			{ answer: answer as () => Response },
		))
}

for (const [name, options] of [
	['someone already used', { interacted: true }],
	['the tab loaded without connection', { online: false }],
] as const) {
	test(`the first load never loads again a document that ${name}`, () =>
		withFirstLoad(async ({ load, reloads }) => {
			assert.equal(await load(withoutStyles()), 'hydrated')
			assert.deepEqual(await load(withoutCode), { thrown: missingModule })
			assert.equal(reloads(), 0)
		}, options))
}

test('a page that throws while its module runs fails the first load without loading the document again', () =>
	withFirstLoad(async ({ load, reloads }) => {
		const failure = new Error('boom')
		assert.deepEqual(await load(() => Promise.reject(failure)), { thrown: failure })
		assert.equal(reloads(), 0)
	}))

test('a navigation to a page whose styles are still missing after its document load shows it without them', () => {
	const next = unstyledImport(component('Next'))
	return withStaleTab(
		undefined,
		async ({ app, browser, documents, errors }) => {
			assert.equal(await app.navigate('/next'), false, 'also when a prefetch saw the failure first')
			assert.deepEqual(documents, [['assign', `${ORIGIN}/next`]])
			assert.equal(await app.navigate('/next'), true)
			assert.equal(browser.document.querySelector('main')?.textContent, 'Next')
			assert.deepEqual(errors, [missingStyles])
		},
		{ ...newerData('old'), loadPage: async (file) => (file === 'next.meeko' ? next() : component('Start')) },
	)
})

/**
 * A page that chooses between `a`, in the document, and `b`, with `defineLazyComponents`; each load of
 * `b` settles as `loads` says, in order, and then gives the component.
 */
function pageWithChoice(...loads: Array<() => Promise<unknown>>) {
	const key = signal<'a' | 'b'>('a')
	let requested = 0
	const homes = defineLazyComponents({
		a: async () => component('a'),
		b: async () => {
			await loads[requested++]?.()
			return component('b')
		},
	})
	const element = { element: 0, content: false, svg: false, open: () => '', render: () => '', hydrate: () => () => {}, hydrateContent: () => () => {} }
	const render = (): string => `<div><input>${renderComponent(0, homes[key.value], {})}</div>`
	const page: ClientComponent = {
		renderWithState: () => ({ html: render(), state: {} }),
		renderToString: render,
		hydrateScope: (scope) => bindDynamic(scope, 0, () => homes[key.value], 'test', element, { read: () => ({}) }),
	}
	return { homes, key, page, requested: () => requested }
}
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))
const shownText = (browser: HappyWindow): string | undefined => browser.document.querySelector('main')?.textContent

/** Mounts `/start` with the page of `pageWithChoice`, hydrated with `a`. */
async function withChoice(choice: ReturnType<typeof pageWithChoice>, run: (tab: StaleTab) => Promise<void>, options: Parameters<typeof withStaleTab>[2] = {}): Promise<void> {
	try {
		choice.homes.a.renderToString({})
	} catch {
		// The first read loads it.
	}
	await settled()
	await withStaleTab(undefined, run, { ...options, html: choice.page.renderToString({}), loadPage: async () => choice.page })
}

test('a chosen component whose code is gone fails when someone uses the page and its document does not come, and loads if it is chosen again', () => {
	const choice = pageWithChoice(() => Promise.reject(missingChunks[0][1]))
	return withChoice(choice, async ({ browser, errors }) => {
		// The server takes its time: the click comes before the new document.
		browser.fetch = (() => new Promise(() => {})) as unknown as typeof browser.fetch
		choice.key.value = 'b'
		await settled()
		assert.deepEqual(errors, [], 'the document is on its way')
		browser.dispatchEvent(new browser.Event('pointerdown'))
		await settled()
		assert.deepEqual(errors, [missingChunks[0][1]], 'reported once')
		choice.key.value = 'a'
		choice.key.value = 'b'
		await settled()
		assert.equal(shownText(browser), 'b')
		assert.equal(errors.length, 1)
	})
})

test('a failed load that nobody waits for any more is forgotten: choosing that component again loads it', () => {
	let fail!: () => void
	const choice = pageWithChoice(() => new Promise((_, reject) => (fail = () => reject(missingChunks[0][1]))))
	return withChoice(choice, async ({ browser, documents, errors }) => {
		type(browser)
		choice.key.value = 'b'
		await settled()
		choice.key.value = 'a'
		fail()
		await settled()
		assert.equal(shownText(browser), 'a')
		choice.key.value = 'b'
		await settled()
		assert.equal(shownText(browser), 'b')
		assert.equal(choice.requested(), 2)
		assert.deepEqual([documents, errors], [[], []])
	})
})

test('a component that the document chose whose code is gone loads the document again once, and then fails with its error', () =>
	withFirstLoad(async ({ load, reloads }) => {
		const id = '/stale/Chosen.meeko'
		// Only the browser keeps the registries by their files.
		Object.defineProperty(globalThis, 'document', { value: {}, configurable: true })
		try {
			identifyLazyComponents(defineLazyComponents({ chosen: () => Promise.reject(missingModule) }), { chosen: id })
		} finally {
			Reflect.deleteProperty(globalThis, 'document')
		}
		const page = async (): Promise<ClientComponent> => component('Start')
		assert.equal(await load(page, [id]), 'reloading')
		assert.deepEqual(await load(page, [id]), { thrown: missingModule })
		assert.equal(reloads(), 1)
	}))
