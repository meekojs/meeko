import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { Component, ComponentModule } from '../src/app/runtime/renderer.ts'

import { collectLazyComponents, defineLazyComponents, identifyLazyComponents, loadLazyComponents } from '../src/app/runtime/lazy-components.ts'
import { bindDynamic, renderComponent } from '../src/app/runtime/renderer.ts'
import { renderWithSuspense, SuspendedRenderError } from '../src/app/runtime/suspense.ts'
import { compileWithAutoImports } from '../src/autoimports/transform.ts'
import { compile } from '../src/compiler.ts'
import { lazyRegistries } from '../src/compiler/transforms/lazy-components.ts'
import { signal } from '../src/core/reactivity.ts'

/** A component that paints `name` in a tag and counts its hydrations. */
function component(name: string, hydrations: string[] = []): Component<object> {
	return {
		renderToString: () => `<b>${name}</b>`,
		renderWithState: () => ({ html: `<b>${name}</b>`, state: {} }),
		hydrateScope: () => {
			hydrations.push(name)
			return () => {}
		},
	}
}

const flush = async (): Promise<void> => {
	for (let index = 0; index < 10; index++) await new Promise((done) => setTimeout(done, 0))
}

/** Runs `work` as in a browser: registries share there the modules that hydration loads. */
async function inBrowser(work: (window: Window) => Promise<void>): Promise<void> {
	const window = new Window()
	const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
	Object.defineProperty(globalThis, 'document', { value: window.document, configurable: true })
	try {
		await work(window)
	} finally {
		if (previous) Object.defineProperty(globalThis, 'document', previous)
		else Reflect.deleteProperty(globalThis, 'document')
		await window.happyDOM.close()
	}
}

test('a server render waits for the component that the key chooses, loads no other and names it', async () => {
	const loaded: string[] = []
	const load = (name: string) => async () => {
		loaded.push(name)
		return component(name)
	}
	const homes = defineLazyComponents({ a: load('a'), b: load('b') })
	identifyLazyComponents(homes, { a: '/app/A.meeko', b: '/app/B.meeko' })
	const ids = new Set<string>()
	const html = await renderWithSuspense(() => collectLazyComponents(ids, () => renderComponent(0, homes.b, {})))
	assert.match(html, /<b>b<\/b>/)
	assert.deepEqual(loaded, ['b'])
	assert.deepEqual([...ids], ['/app/B.meeko'])
})

test('a registry that the Vite plugin did not see fails on the server, and not when the browser hydrates', async () => {
	const homes = defineLazyComponents({ a: async () => component('a') })
	await assert.rejects(
		renderWithSuspense(() => collectLazyComponents(new Set(), () => renderComponent(0, homes.a, {}))),
		/defineLazyComponents\["a"\]: .*constante del primer nivel/,
	)
})

test('a render that cannot wait says so instead of painting nothing', () => {
	const homes = defineLazyComponents({ a: async () => component('a') })
	assert.throws(() => homes.a.renderToString({}), SuspendedRenderError)
})

test('a key that is not in the registry throws an error with the ones that are', () => {
	const homes = defineLazyComponents({ a: async () => component('a'), b: async () => component('b') }) as unknown as Record<string, unknown>
	for (const key of ['c', 'constructor', '__proto__']) assert.throws(() => homes[key], new RegExp(`no existe la clave "${key}"; las del registro son "a", "b"`))
	assert.ok('a' in homes && !('c' in homes), 'in checks a key without reading it')
})

test('a failed load reaches the render, and the next one tries again', async () => {
	let attempts = 0
	const homes = defineLazyComponents({
		a: async () => {
			if (++attempts === 1) throw new Error('offline')
			return component('a')
		},
	})
	const render = (): Promise<string> => renderWithSuspense(() => renderComponent(0, homes.a, {}))
	await assert.rejects(render(), /offline/)
	assert.match(await render(), /<b>a<\/b>/)
})

test('a failed load reaches every render that waited for it, and only those', async () => {
	let attempts = 0
	const homes = defineLazyComponents({
		a: async () => {
			if (++attempts === 1) throw new Error('offline')
			return component('a')
		},
	})
	const render = (): Promise<string> => renderWithSuspense(() => renderComponent(0, homes.a, {}))
	const results = await Promise.allSettled(Array.from({ length: 25 }, render))
	assert.deepEqual([...new Set(results.map((result) => (result.status === 'rejected' ? String(result.reason) : result.value)))], ['Error: offline'])
	assert.equal(attempts, 1, 'one load for all of them')
	assert.match(await render(), /<b>a<\/b>/)
})

test('lazy components nested deeper than the passes of a stalled render all load', async () => {
	const depth = 25
	let inner: Component<object> = component('core')
	for (let level = 0; level < depth; level++) {
		const child = inner
		const registry = defineLazyComponents({
			next: async (): Promise<Component<object>> => ({ ...component('level'), renderToString: () => `<i>${child.renderToString({})}</i>` }),
		})
		inner = registry.next
	}
	const html = await renderWithSuspense(() => inner.renderToString({}))
	assert.equal(html, `${'<i>'.repeat(depth)}<b>core</b>${'</i>'.repeat(depth)}`)
})

test('the browser loads the components of the document before hydrating, also one whose registry another brings', async () => {
	await inBrowser(async () => {
		const inner = { registry: undefined as Record<string, ComponentModule<object>> | undefined }
		const outer = defineLazyComponents({
			home: async () => {
				inner.registry = defineLazyComponents({ badge: async () => component('badge') })
				identifyLazyComponents(inner.registry, { badge: '/nested/Badge.meeko' })
				return component('home')
			},
		})
		identifyLazyComponents(outer, { home: '/nested/Home.meeko' })
		await loadLazyComponents(['/nested/Home.meeko', '/nested/Badge.meeko'])
		assert.equal(outer.home.renderToString({}), '<b>home</b>')
		assert.equal(inner.registry!.badge!.renderToString({}), '<b>badge</b>')
		// Another registry with the same file, such as the module evaluated again by HMR, finds it loaded.
		const again = defineLazyComponents({ other: () => Promise.reject(new Error('loaded twice')) })
		identifyLazyComponents(again, { other: '/nested/Home.meeko' })
		assert.equal((again.other as Component<object>).renderToString({}), '<b>home</b>')
	})
})

test('changing the key in the browser loads the new component and mounts it', async () => {
	await inBrowser(async (window) => {
		const hydrations: string[] = []
		const homes = defineLazyComponents({ a: async () => component('a', hydrations), b: async () => component('b', hydrations) })
		identifyLazyComponents(homes, { a: '/swap/A.meeko', b: '/swap/B.meeko' })
		await loadLazyComponents(['/swap/A.meeko'])
		const root = window.document.createElement('div') as unknown as Element
		root.innerHTML = renderComponent(0, homes.a, {})
		const key = signal<'a' | 'b'>('a')
		const element = { element: 0, content: false, svg: false, open: () => '', render: () => '', hydrate: () => () => {}, hydrateContent: () => () => {} }
		const release = bindDynamic({ root }, 0, () => homes[key.value], 'test', element, { read: () => ({}) })
		assert.deepEqual(hydrations, ['a'])
		key.value = 'b'
		await flush()
		assert.equal(root.textContent, 'b')
		key.value = 'a'
		assert.equal(root.textContent, 'a', 'a loaded component mounts at once')
		assert.deepEqual(hydrations, ['a', 'b', 'a'])
		release()
	})
})

test('the registry of a script goes to module level, where its type is usable and every instance shares it', () => {
	const { code } = compile(
		`<script lang="ts">
const props = defineProps<{ design: keyof typeof HOMES }>();
const HOMES = defineLazyComponents({ a: () => import('./A.meeko') });
</script>
<template><component is="HOMES[props.design]" /></template>`,
		'/project/app/pages/index.meeko',
		{},
	)
	const declaration = code.indexOf(`const HOMES: { readonly "a": typeof import("./A.meeko") } = defineLazyComponents({ a: () => import('./A.meeko') });`)
	assert.ok(declaration !== -1 && declaration < code.indexOf('function __setup('), code)
	assert.match(code, /return \{ props \};/)
})

test('the build reads the file of each key, and rejects a registry that it or the browser could not find', () => {
	const from = 'import { defineLazyComponents } from "@meekojs/meeko/framework";\n'
	assert.deepEqual(lazyRegistries(`${from}export const HOMES = defineLazyComponents({ a: () => import('./A.meeko'), 'b-c': () => import("./B.meeko") });`, 'homes.ts'), [{ name: 'HOMES', specifiers: { a: './A.meeko', 'b-c': './B.meeko' } }])
	// What only shares the name of the import is not a use of it.
	const renamed = 'import { defineLazyComponents as lazy } from "@meekojs/meeko/framework";\n'
	const declared = "export const HOMES = lazy({ a: () => import('./A.meeko') });\n"
	for (const other of [
		'export const load = (lazy: boolean): boolean => !lazy;',
		'export class Image { lazy = true; eager() { return !this.lazy; } }',
		'export interface ImageOptions { lazy: boolean; }',
		'export function size() { const lazy = 1; return { lazy }; }',
		'export const { lazy: first } = { lazy: 1 };',
	]) {
		assert.deepEqual(lazyRegistries(renamed + declared + other, 'homes.ts'), [{ name: 'HOMES', specifiers: { a: './A.meeko' } }], other)
	}
	for (const use of ['export const tools = { lazy };', 'export default lazy;', 'export const load = (run = lazy) => run;']) assert.throws(() => lazyRegistries(renamed + declared + use, 'homes.ts'), /constante del primer nivel/, use)
	// A function of the project with the same name is not Meeko's.
	assert.deepEqual(lazyRegistries('import { defineLazyComponents } from "./own";\nexport default defineLazyComponents(1);', 'homes.ts'), [])
	for (const wrong of [
		'export default defineLazyComponents({ a: () => import("./A.meeko") });',
		'export let homes = defineLazyComponents({ a: () => import("./A.meeko") });',
		'export const homes = () => defineLazyComponents({ a: () => import("./A.meeko") });',
		'export const homes = defineLazyComponents({ a: () => import(path) });',
		'export const homes = defineLazyComponents({ ...others });',
		'export const homes = defineLazyComponents(loaders);',
		'const define = defineLazyComponents;\nexport const homes = define({ a: () => import("./A.meeko") });',
		'export const tools = { defineLazyComponents };',
		'export { defineLazyComponents };',
		'export { defineLazyComponents as define } from "@meekojs/meeko/framework";',
		'import * as F from "@meekojs/meeko/framework";\nexport const homes = F.defineLazyComponents({ a: () => import("./A.meeko") });',
		'import * as F from "@meekojs/meeko/framework";\nexport const homes = F["defineLazyComponents"]({ a: () => import("./A.meeko") });',
		'import * as F from "@meekojs/meeko/framework";\nconst { defineLazyComponents: define } = F;',
	]) {
		assert.throws(() => lazyRegistries(from + wrong, 'homes.ts'), /homes\.ts: declara defineLazyComponents en una constante del primer nivel/, wrong)
	}
})

test('only the function of Meeko goes to module level: one of the project with the same name stays in the setup', async () => {
	const registry = "const HOMES = defineLazyComponents({ a: () => import('./A.meeko') });"
	const compiled = (script: string): string => compile(`<script lang="ts">\n${script}\n</script>\n<template><p /></template>`, '/project/app/pages/index.meeko').code
	const hoisted = (code: string): boolean => code.indexOf('const HOMES') < code.indexOf('function __setup(')
	assert.ok(hoisted(compiled(registry)))
	assert.ok(hoisted(compiled(`import { defineLazyComponents as define } from '@meekojs/meeko/framework';\n${registry.replace('defineLazyComponents', 'define')}`)))
	const own = { name: 'defineLazyComponents', imported: 'defineLazyComponents', file: '/project/app/utils/own.ts', scope: 'app', typeOnly: false, component: false } as const
	const autoImported = await compileWithAutoImports(`<script lang="ts">\n${registry}\n</script>\n<template><p /></template>`, '/project/app/pages/index.meeko', {}, 'client', [own], { aliases: [], sourceRoots: ['/project'] })
	assert.match(autoImported.code, /from "\.\.\/utils\/own/)
	for (const code of [autoImported.code, compiled(`import { defineLazyComponents } from '../own';\n${registry}`), compiled(`function defineLazyComponents(loaders: object) { return loaders; }\n${registry}`)]) {
		assert.ok(!hoisted(code), code)
		assert.doesNotMatch(code, /typeof import\(/)
	}
})
