import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ComponentRelease } from '../src/app/runtime/renderer.ts'
import type { AutoImport } from '../src/autoimports/registry.ts'
import type { CompileOptions } from '../src/compiler.ts'

import { idleFallbackDelay } from '../src/app/runtime/lazy.ts'
import { applyAutoImports, autoImportComponentSpecifier } from '../src/autoimports/transform.ts'
import { checkSource } from '../src/check.ts'
import { compile } from '../src/compiler.ts'
import { MeekoCompileError } from '../src/compiler/parser/sfc.ts'

interface RuntimeModule {
	renderToString(props: Record<string, unknown>): string
	hydrate(root: Element, props: Record<string, unknown>): () => void
	hydrateScope(scope: { root: Element }, props: Record<string, unknown>): ComponentRelease
}

const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)

/** Each `<Dialog load:lazy>` of these tests loads `./Dialog.meeko`, as an autoimport would. */
const options: CompileOptions = { componentSpecifier: (name) => `./${name}.meeko` }

/**
 * Compiles `.meeko` sources against the source runtime, as `tests/teleport.test.ts` does, and
 * imports every module first: the `import()` of a lazy tag then resolves from the module cache.
 */
async function load(sources: Record<string, string>): Promise<{ modules: Record<string, RuntimeModule>; cleanup: () => Promise<void> }> {
	const directory = await mkdtemp(join(tmpdir(), 'meeko-lazy-'))
	await writeFile(join(directory, 'package.json'), '{"type":"module"}\n')
	for (const [name, source] of Object.entries(sources)) {
		const file = join(directory, name)
		await mkdir(dirname(file), { recursive: true })
		await writeFile(
			file.replace(/\.meeko$/, '.ts'),
			compile(source, file, options)
				.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
				.replaceAll(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
				.replaceAll(/import\("\.\/(\w+)\.meeko"\)/g, 'import("./$1.ts")'),
		)
	}
	const modules: Record<string, RuntimeModule> = {}
	for (const name of Object.keys(sources)) modules[name.replace(/\.meeko$/, '')] = (await import(pathToFileURL(join(directory, name.replace(/\.meeko$/, '.ts'))).href)) as RuntimeModule
	return { modules, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

const flush = async (): Promise<void> => {
	for (let index = 0; index < 5; index++) await new Promise((done) => setTimeout(done, 0))
}

function compileError(source: string, compileOptions: CompileOptions = options): { code: string; offset: number; message: string } | undefined {
	try {
		compile(source, '/project/app/pages/index.meeko', compileOptions)
		return undefined
	} catch (error) {
		if (!(error instanceof MeekoCompileError)) throw error
		return { code: error.diagnostic.code, offset: error.diagnostic.location.offset, message: error.message }
	}
}

const mounted = globalThis as typeof globalThis & { __lazyMounted?: number; __lazyReleased?: number }

/** The lazy child: props, an event, the default snippet and lifecycle counters. */
const dialog = `<script lang="ts">
import { onMounted } from "@meekojs/meeko";
const props = defineProps<{ title: string; count: number }>();
const emit = defineEmits<{ close: [reason: string] }>();
const snippets = defineSnippets<{ default: [] }>();
onMounted(() => {
	const counters = globalThis as typeof globalThis & { __lazyMounted?: number; __lazyReleased?: number };
	counters.__lazyMounted = (counters.__lazyMounted ?? 0) + 1;
	return () => { counters.__lazyReleased = (counters.__lazyReleased ?? 0) + 1; };
});
</script>
<template><div class="dialog"><h2>{props.title}</h2><output>{props.count}</output><render snippet="snippets.default" /><button type="button" class="close" on:click="() => emit('close', props.title)">x</button></div></template>
`

/** A page whose `<Dialog>` loads with `directive`, inside `<section class="zone">`. */
const page = (directive: string): string => `<script lang="ts">
import { signal } from "@meekojs/meeko";
const title = signal("Hola");
const count = signal(0);
const closed = signal("");
</script>
<template><main><p class="state">{closed.value}</p><button type="button" class="more" on:click="() => count.value++">+</button><button type="button" class="rename" on:click="() => title.value = 'Adiós'">r</button><section class="zone"><span class="inside">i</span><Dialog ${directive} bind:title="title.value" bind:count="count.value" on:close="(reason) => closed.value = reason"><em class="slot">{title.value}</em></Dialog></section></main></template>
`

/** Renders `Page` in the server, puts the HTML in a document and hydrates it. */
function hydrated(modules: Record<string, RuntimeModule>, window: Window): { root: Element; release: () => void } {
	const root = window.document.createElement('div') as unknown as Element
	window.document.body.appendChild(root as never)
	root.innerHTML = modules['Page']!.renderToString({})
	return { root, release: modules['Page']!.hydrate(root, {}) }
}

function click(root: Element, selector: string): void {
	;(root.querySelector(selector) as HTMLButtonElement).click()
}

test('load:lazy compiles to an empty region in SSR and a direct import() of the module, outside the static imports', () => {
	const source = page('load:lazy="idle"')
	const { code } = compile(source, '/project/app/pages/index.meeko', options)
	// The server never renders the child: its region is the empty one of a condition.
	assert.match(code, /"<\/span>" \+ __meeko\.renderLazy\(\d+\) \+ "<\/section>"/)
	assert.doesNotMatch(code.slice(0, code.indexOf('export function hydrateScope')), /Dialog/, 'neither the setup nor the SSR read the module')
	assert.match(code, /__meeko\.bindLazy\(__scope, \d+, "idle", \(\) => import\("\.\/Dialog\.meeko"\), \(Dialog\) => __meeko\.renderComponent<any>\(\d+, Dialog,/)
	// A navigation does not wait for a child that mounts later.
	assert.match(code, /__meekoChildren: \(\(\) => readonly unknown\[\]\) \| null = \(\) => \[\];/)
	// The autoimport finds no free reference to the component: only the import() reaches its module.
	const registry: AutoImport[] = [{ name: 'Dialog', imported: '*', file: '/project/app/components/Dialog.meeko', scope: 'app', typeOnly: false, component: true }]
	const filename = '/project/app/pages/index.meeko'
	const autoimported = compile(source, filename, { projectComponents: ['Dialog'], componentSpecifier: autoImportComponentSpecifier(registry, filename) }).code
	assert.match(autoimported, /import\("\.\.\/components\/Dialog\.meeko"\)/)
	assert.doesNotMatch(applyAutoImports(autoimported, filename, registry, 'client'), /import \* as Dialog/)
	// Without a value it loads when the parent mounts; each value is its own mode.
	for (const [directive, mode] of [
		['load:lazy', 'mount'],
		['load:lazy=""', 'mount'],
		['load:lazy="visible"', 'visible'],
		['load:lazy="interaction"', 'interaction'],
	] as const) {
		assert.match(compile(page(directive), filename, options).code, new RegExp(`bindLazy\\(__scope, \\d+, "${mode}"`), directive)
	}
	// A namespace import of the script gives the specifier, and the import binding is read nowhere else.
	const imported = compile(`<script lang="ts">\nimport * as Card from "../widgets/Card.meeko";\n</script>\n<template><Card load:lazy title="x" /></template>\n`, filename).code
	assert.match(imported, /import\("\.\.\/widgets\/Card\.meeko"\), \(Card\) =>/)
	assert.doesNotMatch(imported, /Promise\.resolve\(Card\)|__meekoChildren[^\n]*Card/, 'outside the callbacks nothing reads the import, which the compiler then drops')
	// Without the project's autoimports (prettier, `meeko compile`), the loader reads the name in scope.
	assert.match(compile(page('load:lazy'), filename).code, /bindLazy\(__scope, \d+, "mount", \(\) => Promise\.resolve\(Dialog\)/)
	// The type check reads the name in scope too, so the props are checked as on any tag.
	assert.match(compile(source, filename, { ...options, typeCheck: true }).code, /bindLazy\(__scope, \d+, "idle", \(\) => Promise\.resolve\(Dialog\)/)
})

test('the compiler drops the import * as that only load:lazy tags read, so verbatimModuleSyntax keeps no static import, and keeps it when anything else reads it', () => {
	const filename = '/project/app/pages/index.meeko'
	const cardImport = 'import * as Card from "../widgets/Card.meeko";'
	const component = (script: string, template: string): string => `<script lang="ts">\nimport { signal } from "@meekojs/meeko";\n${cardImport}\nimport "./polyfill";\nimport * as Other from "../widgets/Other.meeko";\nconst title = signal("Hola");\n${script}</script>\n<template>${template}</template>\n`
	const lazyOnly = component('', '<Card load:lazy bind:title="title.value"><b>{title.value}</b></Card><section><Card load:lazy="visible" title="y" /></section>')
	for (const compileOptions of [{}, { hot: true }]) {
		const { code, mappings } = compile(lazyOnly, filename, compileOptions)
		assert.doesNotMatch(code, /import \* as Card\b/, 'only the callbacks of bindLazy read Card, under their own parameter')
		assert.equal(code.match(/import\("\.\.\/widgets\/Card\.meeko"\)/g)?.length, 2)
		// Every other import stays: a side effect, a namespace import that no lazy tag loads, the runtime.
		assert.match(code, /^import \{ signal \} from "@meekojs\/meeko";$/m)
		assert.match(code, /^import "\.\/polyfill";$/m)
		assert.match(code, /^import \* as Other from "\.\.\/widgets\/Other\.meeko";$/m)
		// The mappings are taken after the removal: each one that copies its source still points at it.
		const copied = mappings.filter((mapping) => mapping.generatedEnd - mapping.generatedStart === mapping.originalLength)
		assert.ok(copied.some((mapping) => code.slice(mapping.generatedStart, mapping.generatedEnd) === 'const title = signal("Hola");'))
		for (const mapping of copied) assert.equal(code.slice(mapping.generatedStart, mapping.generatedEnd), lazyOnly.slice(mapping.originalStart, mapping.originalStart + mapping.originalLength))
	}
	// Anything else that reads the binding keeps the import: the module then travels with this one.
	for (const [label, script, template] of [
		['a tag without load:lazy', '', '<Card load:lazy title="x" /><Card title="y" />'],
		['the script', 'console.log(Card.css);\n', '<Card load:lazy title="x" />'],
		['a template expression', '', '<Card load:lazy title="x" /><p>{Card.css}</p>'],
		['an event handler', '', '<Card load:lazy title="x" /><button type="button" on:click="() => console.log(Card)">x</button>'],
	] as const) {
		assert.match(compile(component(script, template), filename).code, new RegExp(`^${cardImport.replace(/[.*]/g, '\\$&')}$`, 'm'), label)
	}
	// The type check reads the name in scope, so its import stays.
	assert.match(compile(lazyOnly, filename, { typeCheck: true }).code, /^import \* as Card from/m)
})

test('MEEK142 rejects load:lazy where nothing can load lazily, an unknown value and what it cannot combine with', () => {
	const cases: Array<[string, string, RegExp]> = [
		['<template><div load:lazy>x</div></template>', 'load:lazy', /sólo se usa en la etiqueta de un componente.*<div> no es un componente/],
		['<template><component is="Dialog" load:lazy /></template>', 'load:lazy', /no se admite en <component is>.*resolveComponent/],
		['<template><Dialog load:lazy="hover" /></template>', 'load:lazy', /no admite "hover": escribe load:lazy \(al montar el padre\), load:lazy="idle", load:lazy="visible" o load:lazy="interaction"/],
		['<template><Dialog load:lazy="{mode}" /></template>', 'load:lazy', /no admite "\{mode\}".*no una expresión/],
		['<template><Dialog load:eager /></template>', 'load:eager', /Directiva desconocida: load:eager; la única es load:lazy/],
		['<template><Dialog load:lazy ref:dialog /></template>', 'ref:dialog', /no admite ref:/],
		['<template><MeekoLink to="/" load:lazy>x</MeekoLink></template>', 'load:lazy', /no se admite en <MeekoLink>: es una etiqueta propia de Meeko/],
		['<template><MeekoAwait for="items" load:lazy>x</MeekoAwait></template>', 'load:lazy', /no se admite en <MeekoAwait>/],
		['<script lang="ts">\nconst Dialog = {};\n</script>\n<template><Dialog load:lazy /></template>', 'Dialog load', /Dialog es un valor del script, no el import de un componente/],
		['<script lang="ts">\nimport { Dialog } from "./kit";\n</script>\n<template><Dialog load:lazy /></template>', 'Dialog load', /impórtalo con import \* as Dialog from/],
	]
	for (const [source, at, message] of cases) {
		const error = compileError(source)
		assert.equal(error?.code, 'MEEK142', `${source}: ${error?.message}`)
		assert.equal(error.offset, source.indexOf(at), `${source}: ${error.message}`)
		assert.match(error.message, message, source)
	}
	// Any other load: attribute of an element is still its own text, as before 1.14.
	assert.match(compile('<template><img load:priority="high" src="a.png"></template>', '/project/app/pages/index.meeko').code, /load:priority=\\"high\\"/)
	// A project component named like a built-in tag is a component like any other.
	assert.match(compile('<template><MeekoLink load:lazy /></template>', '/project/app/pages/index.meeko', { ...options, projectComponents: ['MeekoLink'] }).code, /import\("\.\/MeekoLink\.meeko"\)/)
})

test('without a value the child mounts once the parent hydrates, and then reacts like a child that SSR rendered', async () => {
	const { modules, cleanup } = await load({ 'Dialog.meeko': dialog, 'Page.meeko': page('load:lazy') })
	const window = new Window()
	mounted.__lazyMounted = 0
	mounted.__lazyReleased = 0
	try {
		const html = modules['Page']!.renderToString({})
		assert.match(html, /<section class="zone"><span class="inside">i<\/span><!--mi\d+--><!--\/m--><\/section>/)
		assert.doesNotMatch(html, /dialog/)
		const { root, release } = hydrated(modules, window)
		assert.equal(root.querySelector('.dialog'), null, 'hydration keeps the empty region of the server')
		await flush()
		const box = root.querySelector('.zone .dialog')
		assert.ok(box, root.innerHTML)
		assert.equal(mounted.__lazyMounted, 1)
		assert.equal(box.querySelector('h2')!.textContent, 'Hola')
		assert.equal(box.querySelector('output')!.textContent, '0')
		assert.equal(box.querySelector('.slot')!.textContent, 'Hola', 'the snippet of the parent renders inside the child')
		// New props reach the same instance: no remount, the same nodes.
		click(root, '.more')
		click(root, '.more')
		assert.equal(box.querySelector('output')!.textContent, '2')
		click(root, '.rename')
		assert.equal(box.querySelector('h2')!.textContent, 'Adiós')
		assert.equal(box.querySelector('.slot')!.textContent, 'Adiós')
		assert.equal(root.querySelector('.dialog'), box)
		assert.equal(mounted.__lazyMounted, 1)
		// Its event reaches the parent's handler.
		click(root, '.close')
		assert.equal(root.querySelector('.state')!.textContent, 'Adiós')
		release()
		assert.equal(mounted.__lazyReleased, 1, 'releasing the parent releases the loaded child')
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('a lazy tag in each:of rows and in an if:when that appears in the browser mounts each instance, and releases it with its region', async () => {
	const regions = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const shown = signal(false);
const items = signal(["a", "b"]);
</script>
<template><button type="button" class="show" on:click="() => shown.value = !shown.value">s</button><div class="later" if:when="shown.value"><Dialog load:lazy="interaction" bind:title="'late'" bind:count="1" /></div><ul><li each:of="items.value" each:as="item" each:key="item"><Dialog load:lazy bind:title="item" bind:count="items.value.length" /></li></ul><button type="button" class="add" on:click="() => items.value = [...items.value, 'c']">+</button></template>
`
	const { modules, cleanup } = await load({ 'Dialog.meeko': dialog, 'Page.meeko': regions })
	const window = new Window()
	mounted.__lazyMounted = 0
	mounted.__lazyReleased = 0
	try {
		const { root, release } = hydrated(modules, window)
		await flush()
		const titles = (): string[] => [...root.querySelectorAll('li .dialog h2')].map((title) => title.textContent ?? '')
		assert.deepEqual(titles(), ['a', 'b'])
		click(root, '.add')
		await flush()
		assert.deepEqual(titles(), ['a', 'b', 'c'], 'a new row loads its own instance')
		assert.deepEqual(
			[...root.querySelectorAll('li .dialog output')].map((output) => output.textContent),
			['3', '3', '3'],
		)
		// A region that appears after hydration renders the empty hole, then waits for its mode.
		click(root, '.show')
		await flush()
		assert.ok(root.querySelector('.later'))
		assert.equal(root.querySelector('.later .dialog'), null)
		root.querySelector('.later')!.dispatchEvent(new window.Event('pointerdown', { bubbles: true }) as unknown as Event)
		await flush()
		assert.equal(root.querySelector('.later .dialog h2')!.textContent, 'late')
		assert.equal(mounted.__lazyMounted, 4)
		click(root, '.show')
		assert.equal(mounted.__lazyReleased, 1, 'the condition releases the child it loaded')
		release()
		assert.equal(mounted.__lazyReleased, 4)
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
	assert.match(compile(regions, '/project/app/pages/index.meeko', { ...options, hot: true }).code, /bindLazy\(__scope, \d+, "interaction", \(\) => import\("\.\/Dialog\.meeko"\)/)
})

test('a parent released before the module arrives mounts nothing', async () => {
	const { modules, cleanup } = await load({ 'Dialog.meeko': dialog, 'Page.meeko': page('load:lazy') })
	const window = new Window()
	mounted.__lazyMounted = 0
	try {
		const { root, release } = hydrated(modules, window)
		release()
		await flush()
		assert.equal(root.querySelector('.dialog'), null)
		assert.equal(mounted.__lazyMounted, 0)
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('load:lazy="idle" waits for requestIdleCallback, or a timer without it, and cancels the wait when the parent goes away', async () => {
	const { modules, cleanup } = await load({ 'Dialog.meeko': dialog, 'Page.meeko': page('load:lazy="idle"') })
	const window = new Window()
	const idle = window as unknown as { requestIdleCallback?: (callback: () => void) => number; cancelIdleCallback?: (handle: number) => void }
	const callbacks: Array<() => void> = []
	const cancelled: number[] = []
	try {
		idle.requestIdleCallback = (callback) => callbacks.push(callback)
		idle.cancelIdleCallback = (handle) => cancelled.push(handle)
		const first = hydrated(modules, window)
		await flush()
		assert.equal(first.root.querySelector('.dialog'), null, 'nothing before the browser is idle')
		assert.equal(callbacks.length, 1)
		callbacks[0]!()
		await flush()
		assert.ok(first.root.querySelector('.dialog'))
		click(first.root, '.more')
		assert.equal(first.root.querySelector('.dialog output')!.textContent, '1')
		first.release()
		// Released before the idle callback: its handle is cancelled and a late call mounts nothing.
		const second = hydrated(modules, window)
		second.release()
		assert.deepEqual(cancelled, [2])
		callbacks[1]!()
		await flush()
		assert.equal(second.root.querySelector('.dialog'), null)
		// Without requestIdleCallback, a timer.
		delete idle.requestIdleCallback
		delete idle.cancelIdleCallback
		const third = hydrated(modules, window)
		await flush()
		assert.equal(third.root.querySelector('.dialog'), null)
		await new Promise((done) => setTimeout(done, idleFallbackDelay + 50))
		await flush()
		assert.ok(third.root.querySelector('.dialog'))
		third.release()
		const fourth = hydrated(modules, window)
		fourth.release()
		await new Promise((done) => setTimeout(done, idleFallbackDelay + 50))
		assert.equal(fourth.root.querySelector('.dialog'), null, 'the timer is cleared')
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('load:lazy="visible" observes the element that holds the region and disconnects once it loads or the parent goes away', async () => {
	const { modules, cleanup } = await load({ 'Dialog.meeko': dialog, 'Page.meeko': page('load:lazy="visible"') })
	const window = new Window()
	const observers: Array<{ callback: (entries: Array<{ isIntersecting: boolean }>) => void; targets: Element[]; disconnected: boolean }> = []
	class FakeObserver {
		readonly record: (typeof observers)[number]
		constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
			this.record = { callback, targets: [], disconnected: false }
			observers.push(this.record)
		}
		observe(target: Element): void {
			this.record.targets.push(target)
		}
		disconnect(): void {
			this.record.disconnected = true
		}
	}
	Object.defineProperty(window, 'IntersectionObserver', { value: FakeObserver, configurable: true })
	try {
		const { root, release } = hydrated(modules, window)
		assert.equal(observers.length, 1)
		assert.deepEqual(observers[0]!.targets, [root.querySelector('.zone')])
		observers[0]!.callback([{ isIntersecting: false }])
		await flush()
		assert.equal(root.querySelector('.dialog'), null, 'outside the viewport it waits')
		observers[0]!.callback([{ isIntersecting: true }])
		assert.equal(observers[0]!.disconnected, true)
		await flush()
		assert.ok(root.querySelector('.zone .dialog'))
		click(root, '.rename')
		assert.equal(root.querySelector('.dialog h2')!.textContent, 'Adiós')
		release()
		const early = hydrated(modules, window)
		early.release()
		assert.equal(observers[1]!.disconnected, true)
		observers[1]!.callback([{ isIntersecting: true }])
		await flush()
		assert.equal(early.root.querySelector('.dialog'), null)
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('load:lazy="interaction" loads with the first pointerdown, focusin or keydown inside the element that holds the region', async () => {
	const { modules, cleanup } = await load({ 'Dialog.meeko': dialog, 'Page.meeko': page('load:lazy="interaction"') })
	const window = new Window()
	const dispatch = (target: Element, type: string): void => {
		target.dispatchEvent(new window.Event(type, { bubbles: true }) as unknown as Event)
	}
	try {
		for (const type of ['pointerdown', 'focusin', 'keydown']) {
			const { root, release } = hydrated(modules, window)
			// Outside the element that holds it, an interaction does not count.
			dispatch(root.querySelector('.more')!, type)
			await flush()
			assert.equal(root.querySelector('.dialog'), null, type)
			dispatch(root.querySelector('.inside')!, type)
			await flush()
			assert.ok(root.querySelector('.zone .dialog'), type)
			click(root, '.more')
			assert.equal(root.querySelector('.dialog output')!.textContent, '1', type)
			release()
		}
		const early = hydrated(modules, window)
		early.release()
		dispatch(early.root.querySelector('.inside')!, 'pointerdown')
		await flush()
		assert.equal(early.root.querySelector('.dialog'), null)
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('a module that fails to load goes to the error handler and leaves the region empty', async () => {
	const window = new Window()
	const directory = await mkdtemp(join(tmpdir(), 'meeko-lazy-missing-'))
	const errors: unknown[][] = []
	const original = console.error
	console.error = (...args: unknown[]) => errors.push(args)
	try {
		await writeFile(join(directory, 'package.json'), '{"type":"module"}\n')
		const file = join(directory, 'Page.ts')
		await writeFile(
			file,
			compile(page('load:lazy'), join(directory, 'Page.meeko'), { componentSpecifier: () => './Missing.ts' })
				.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
				.replaceAll(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`),
		)
		const modules = { Page: (await import(pathToFileURL(file).href)) as RuntimeModule }
		const { root, release } = hydrated(modules, window)
		for (let attempt = 0; attempt < 50 && !errors.length; attempt++) await new Promise((done) => setTimeout(done, 10))
		assert.equal(errors.length, 1)
		assert.match(String(errors[0]![1]), /Missing\.ts/)
		assert.equal(root.querySelector('.dialog'), null)
		release()
	} finally {
		console.error = original
		window.happyDOM.abort()
		await rm(directory, { recursive: true, force: true })
	}
})

test('a lazy child that throws while it mounts goes to the error handler, not to an unhandled rejection', async () => {
	const window = new Window()
	const errors: unknown[][] = []
	const rejections: unknown[] = []
	const original = console.error
	const onRejection = (reason: unknown): void => void rejections.push(reason)
	console.error = (...args: unknown[]) => errors.push(args)
	process.on('unhandledRejection', onRejection)
	const bad = `<script lang="ts">
const props = defineProps<{ title: string; count: number }>();
if (props.title === "Hola") throw new Error("child setup boom");
</script>
<template><div class="dialog">{props.title}</div></template>
`
	const { modules, cleanup } = await load({ 'Dialog.meeko': bad, 'Page.meeko': page('load:lazy') })
	try {
		const { root, release } = hydrated(modules, window)
		await flush()
		await flush()
		assert.deepEqual(rejections, [])
		assert.equal(errors.length, 1)
		assert.match(errors[0]!.map(String).join(' '), /child setup boom/)
		assert.equal(root.querySelector('.dialog'), null)
		release()
	} finally {
		process.off('unhandledRejection', onRejection)
		console.error = original
		window.happyDOM.abort()
		await cleanup()
	}
})

test('meeko check reads a load:lazy tag as any component tag: its props, events and snippets', { timeout: 120_000 }, async () => {
	const parentDirectory = resolve('.meeko')
	await mkdir(parentDirectory, { recursive: true })
	const root = await mkdtemp(join(parentDirectory, 'lazy-check-'))
	try {
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		await writeFile(join(root, 'tsconfig.json'), `${JSON.stringify({ compilerOptions: { types: ['node'], paths: { '@meekojs/meeko/internal': ['../../src/internal.ts'], '@meekojs/meeko/framework': ['../../src/framework.ts'], '@meekojs/meeko': ['../../src/index.ts'] } } })}\n`)
		await writeFile(join(root, 'Dialog.meeko'), dialog)
		let count = 0
		const check = async (template: string): Promise<Array<{ code: string; offset: number; message: string }>> => {
			const source = `<script lang="ts">\nimport { signal } from "@meekojs/meeko";\nimport * as Dialog from "./Dialog.meeko";\nconst title = signal("Hola");\n</script>\n<template>${template}</template>\n`
			const file = join(root, `Case${count++}.meeko`)
			await writeFile(file, source)
			const start = source.indexOf('<template>') + '<template>'.length
			return (await checkSource(source, file)).map((item) => ({ code: item.code, offset: item.location.offset - start, message: item.message }))
		}
		assert.deepEqual(await check('<section><Dialog load:lazy="visible" bind:title="title.value" bind:count="1" on:close="(reason) => title.value = reason"><em>{title.value}</em></Dialog></section>'), [])
		// The same diagnostics, at the same places, as the tag without load:lazy.
		for (const tag of [`<Dialog load:lazy bind:title="title.value" bind:count="'1'" />`, '<Dialog load:lazy bind:count="1" />', '<Dialog load:lazy bind:title="title.value" bind:count="1" on:open="() => {}" />']) {
			const lazy = await check(tag)
			const eager = await check(tag.replace(' load:lazy', ''))
			assert.ok(lazy.length > 0, tag)
			assert.deepEqual(
				lazy,
				eager.map((item) => ({ ...item, offset: item.offset < '<Dialog'.length ? item.offset : item.offset + ' load:lazy'.length })),
				tag,
			)
		}
		assert.equal((await check(`<Dialog load:lazy bind:title="title.value" bind:count="'1'" />`))[0]!.code, 'TS2322')
		const invalid = await check('<Dialog load:lazy="soon" bind:title="title.value" bind:count="1" />')
		assert.deepEqual(
			invalid.map((item) => item.code),
			['MEEK142'],
		)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
