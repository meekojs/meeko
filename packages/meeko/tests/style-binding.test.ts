import type { Element as HappyElement } from 'happy-dom'

import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { parseStyle } from '../src/app/runtime/inline-style.ts'
import { compile } from '../src/compiler.ts'

interface RuntimeModule {
	renderWithState(props: Record<string, unknown>): { html: string; state: Record<string, unknown> }
	hydrate(root: Element, props: Record<string, unknown>, state?: Record<string, unknown>): () => void
}

const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)

/** Compiles one component inside the repository; the runtime is imported by file URL, as one instance. */
async function load(name: string, source: string): Promise<{ component: RuntimeModule; cleanup: () => Promise<void> }> {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(join(parent, 'style-binding-test-'))
	const code = compile(source, join(directory, `${name}.meeko`))
		.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
		.replaceAll(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
	await writeFile(join(directory, `${name}.ts`), code)
	const component = (await import(pathToFileURL(join(directory, `${name}.ts`)).href)) as RuntimeModule
	return { component, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

/** The inline declarations of `element` among `names` that have a value, as the DOM keeps them. */
function declared(element: object, names: readonly string[]): string {
	const style = (element as HTMLElement).style
	return names
		.filter((name) => style.getPropertyValue(name))
		.map((name) => `${name}: ${style.getPropertyValue(name)}`)
		.join('; ')
}

const names = ['margin', 'padding', 'color', 'background-color', '--tone', '--space', '--imperative']

const styled = `<script lang="ts">
import { signal, type StyleValue } from "@meekojs/meeko";
const on = signal(true);
const text = signal<string | undefined>("color: red; --tone: 1");
const object = signal<StyleValue>({ backgroundColor: "red", "--space": "4px" });
const attrs = signal<Record<string, string>>({ style: "padding: 1px", title: "a" });
</script>
<template><div><p k="text" bind:style="text.value">a</p><p k="object" bind:style="object.value">b</p><p k="joined" style="margin: 0" bind:style="text.value">c</p><p k="spread" style="margin: 0" bind="attrs.value">d</p><component is="on.value ? 'em' : 'span'" class="tag" bind:style="text.value">e</component><i k="bare" bind:style="text.value">f</i><button id="text" on:click="() => text.value = 'color: blue'">1</button><button id="clear" on:click="() => text.value = undefined">2</button><button id="object" on:click="() => object.value = { color: 'blue', '--space': 8 }">3</button><button id="attrs" on:click="() => attrs.value = { title: 'b' }">4</button><button id="tag" on:click="() => on.value = !on.value">5</button></div></template>`

test('SSR still writes bind:style, static style and the style of bind="obj" as one attribute', async () => {
	const { component, cleanup } = await load('StyleSsr', styled)
	try {
		const { html } = component.renderWithState({})
		assert.match(html, /<p k="text" style="color: red; --tone: 1"/)
		assert.match(html, /<p k="object" style="background-color: red; --space: 4px"/)
		assert.match(html, /<p k="joined" style="margin: 0; color: red; --tone: 1"/)
		assert.match(html, /<p k="spread" style="padding: 1px; margin: 0" title="a"/)
		assert.match(html, /<em class="tag" style="color: red; --tone: 1"/)
		assert.doesNotMatch(html, /style="[^"]*"[^>]*style=/)
	} finally {
		await cleanup()
	}
})

test('bind:style updates property by property through CSSOM and keeps the properties other code set', async () => {
	const { component, cleanup } = await load('StyleUpdates', styled)
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const at = (key: string): HappyElement => root.querySelector(key === 'tag' ? '.tag' : `[k='${key}']`)!
		const click = (id: string): void => (root.querySelector(`#${id}`) as unknown as HTMLElement).click()
		// Another script writes on the same elements, as a popover writes its offset.
		for (const key of ['text', 'object', 'joined', 'spread', 'tag']) (at(key) as unknown as HTMLElement).style.setProperty('--imperative', '1')

		click('text')
		assert.equal(declared(at('text'), names), 'color: blue; --imperative: 1')
		assert.equal(declared(at('joined'), names), 'margin: 0px; color: blue; --imperative: 1')
		assert.equal(at('tag').localName, 'em')
		assert.equal(declared(at('tag'), names), 'color: blue; --imperative: 1')
		assert.equal(declared(at('bare'), names), 'color: blue')

		click('object')
		assert.equal(declared(at('object'), names), 'color: blue; --space: 8; --imperative: 1')

		click('attrs')
		assert.equal(declared(at('spread'), names), 'margin: 0px; --imperative: 1')
		assert.equal(at('spread').getAttribute('title'), 'b')

		// The dynamic value is gone: the static declarations and the foreign ones stay.
		click('clear')
		assert.equal(declared(at('text'), names), '--imperative: 1')
		assert.equal(declared(at('joined'), names), 'margin: 0px; --imperative: 1')
		// With nothing inline left, the attribute goes away, as when the whole text was written.
		assert.equal(at('bare').hasAttribute('style'), false)

		// A new tag is a new element: it starts from the current value and keeps updating.
		click('text')
		click('tag')
		assert.equal(at('tag').localName, 'span')
		assert.equal(declared(at('tag'), names), 'color: blue')
		click('clear')
		assert.equal(at('tag').hasAttribute('style'), false)

		release()
		// Released: the bindings no longer follow the signals.
		click('text')
		assert.equal(declared(at('text'), names), '--imperative: 1')
		assert.equal(at('bare').hasAttribute('style'), false)
	} finally {
		await window.happyDOM.abort()
		await cleanup()
	}
})

test('hydration leaves applied declarations alone and applies them through CSSOM when the attribute was blocked', async () => {
	const { component, cleanup } = await load('StyleHydration', styled)
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const applied = root.querySelector("[k='text']") as unknown as HTMLElement
		const writes: string[] = []
		const setProperty = applied.style.setProperty.bind(applied.style)
		applied.style.setProperty = (name: string, value: string | null, priority?: string) => {
			writes.push(name)
			setProperty(name, value, priority)
		}
		// A strict CSP keeps the attribute but leaves the element without its declarations.
		const blocked = root.querySelector("[k='joined']")!
		const empty = window.document.createElement('p').style
		Object.defineProperty(blocked, 'style', { value: empty })
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		assert.deepEqual(writes, [])
		assert.equal(blocked.getAttribute('style'), 'margin: 0; color: red; --tone: 1')
		assert.equal(declared({ style: empty } as unknown as Element, names), 'margin: 0px; color: red; --tone: 1')
		;(root.querySelector('#text') as unknown as HTMLElement).click()
		assert.equal(declared({ style: empty } as unknown as Element, names), 'margin: 0px; color: blue')
		assert.deepEqual(writes, ['color'])
		release()
	} finally {
		await window.happyDOM.abort()
		await cleanup()
	}
})

test('hydration still reports a style that differs from the server HTML', async () => {
	const { component, cleanup } = await load('StyleMismatch', `<template><p bind:style="'color: red'">a</p></template>`)
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html.replace('color: red', 'color: blue')
		assert.throws(() => component.hydrate(root as unknown as Element, {}, rendered.state), /Hydration mismatch/)
	} finally {
		await window.happyDOM.abort()
		await cleanup()
	}
})

test('a shorthand and its longhands keep the result of the text after a removal or a change', async () => {
	const source = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const value = signal("margin: 1px; margin-top: 2px; color: red");
</script>
<template><div><p bind:style="value.value">a</p><button id="drop" on:click="() => value.value = 'margin: 1px; color: red'">1</button><button id="late" on:click="() => value.value = 'margin-top: 3px; margin: 4px; color: red'">2</button></div></template>`
	const { component, cleanup } = await load('StyleShorthand', source)
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const paragraph = root.querySelector('p')!
		assert.equal(declared(paragraph, ['margin-top', 'margin-left']), 'margin-top: 2px; margin-left: 1px')
		;(root.querySelector('#drop') as unknown as HTMLElement).click()
		assert.equal(declared(paragraph, ['margin-top', 'margin-left']), 'margin-top: 1px; margin-left: 1px')
		;(root.querySelector('#late') as unknown as HTMLElement).click()
		assert.equal(declared(paragraph, ['margin-top', 'margin-left', 'color']), 'margin-top: 4px; margin-left: 4px; color: red')
		release()
	} finally {
		await window.happyDOM.abort()
		await cleanup()
	}
})

test('a shorthand and a longhand without a shared prefix keep the result of the text after a change', async () => {
	const source = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const value = signal("gap: 1px; row-gap: 5px; font: 12px serif; line-height: 3; --tone: 1");
</script>
<template><div><p bind:style="value.value">a</p><button id="gap" on:click="() => value.value = 'gap: 2px; row-gap: 5px; font: 12px serif; line-height: 3; --tone: 1'">1</button><button id="font" on:click="() => value.value = 'gap: 2px; row-gap: 5px; font: 13px serif; line-height: 3; --tone: 1'">2</button><button id="tone" on:click="() => value.value = 'gap: 2px; row-gap: 5px; font: 13px serif; line-height: 3; --tone: 2'">3</button><button id="drop" on:click="() => value.value = 'row-gap: 5px; font: 13px serif; line-height: 3; --tone: 2'">4</button></div></template>`
	const { component, cleanup } = await load('StyleUnrelated', source)
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const paragraph = root.querySelector('p') as unknown as HTMLElement
		const writes: string[] = []
		const setProperty = paragraph.style.setProperty.bind(paragraph.style)
		paragraph.style.setProperty = (name: string, value: string | null, priority?: string) => {
			writes.push(name)
			setProperty(name, value, priority)
		}
		const click = (id: string): void => (root.querySelector(`#${id}`) as unknown as HTMLElement).click()
		// `gap` resets `row-gap`: the longhand after it is written again, in text order, although it did not change.
		click('gap')
		assert.deepEqual(writes, ['gap', 'row-gap', 'font', 'line-height'])
		// `font` resets `line-height`, which keeps the value of the text.
		writes.length = 0
		click('font')
		assert.deepEqual(writes, ['gap', 'row-gap', 'font', 'line-height'])
		assert.equal(declared(paragraph, ['font-size', 'line-height']), 'font-size: 13px; line-height: 3')
		// A custom property is only itself: nothing else is written again.
		writes.length = 0
		click('tone')
		assert.deepEqual(writes, ['--tone'])
		// Removing the shorthand clears its longhands: those of the text come back.
		writes.length = 0
		click('drop')
		assert.deepEqual(writes, ['row-gap', 'font', 'line-height'])
		assert.equal(declared(paragraph, ['row-gap', 'line-height', '--tone']), 'row-gap: 5px; line-height: 3; --tone: 2')
		release()
	} finally {
		await window.happyDOM.abort()
		await cleanup()
	}
})

test('parseStyle splits declarations outside strings, comments, escapes and parentheses', () => {
	const parsed = Object.fromEntries([...parseStyle(`COLOR: Red; --Brand: "a;b" ; background: url(data:image/png;base64,AA==) /* x; y: z */; content: 'it\\'s; ok' !important; width: 1px; width: 2px; height: 1px !IMPORTANT; height: 2px; broken; : nothing; empty:`)].map(([name, { value, priority }]) => [name, priority ? `${value} !${priority}` : value]))
	assert.deepEqual(parsed, {
		color: 'Red',
		'--Brand': '"a;b"',
		background: 'url(data:image/png;base64,AA==)',
		content: "'it\\'s; ok' !important",
		width: '2px',
		height: '1px !important',
	})
	assert.deepEqual([...parseStyle(null)], [])
	assert.deepEqual([...parseStyle('margin: var(--a, 1px)')], [['margin', { value: 'var(--a, 1px)', priority: '' }]])
})
