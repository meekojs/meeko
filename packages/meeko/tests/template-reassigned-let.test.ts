import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import type { DevtoolsHook } from '../src/app/runtime/devtools.ts'
import type * as devtools_tsTypes from '../src/app/runtime/devtools.ts'
import type * as hmr_tsTypes from '../src/app/runtime/hmr.ts'
import type * as reactivity_tsTypes from '../src/core/reactivity.ts'

import { checkSource } from '../src/check.ts'
import { compile } from '../src/compiler.ts'
import { originalOffset } from '../src/compiler/mapping.ts'
import { stripMarkers } from './helpers/markers.ts'

/** The runtime as the compiled components import it, by file URL: one instance of every module. */
const runtimeUrl = (path: string): string => pathToFileURL(resolve(path)).href
const { enableHotModule, replaceHotModule } = (await import(runtimeUrl('src/app/runtime/hmr.js'))) as typeof hmr_tsTypes
const { devtoolsLiveInstance, registerDevtoolsInstance } = (await import(runtimeUrl('src/app/runtime/devtools.js'))) as typeof devtools_tsTypes
const { signal } = (await import(runtimeUrl('src/core/reactivity.js'))) as typeof reactivity_tsTypes

interface Module {
	renderToString(props: object): string
	renderWithState(props: object): { html: string; state: Record<string, unknown> }
	hydrate(root: Element, props: object, state?: Record<string, unknown>): () => void
	readonly __hotId?: string
}

const component = (script: string, template: string): string => `<script lang="ts">\n${script}\n</script>\n<template>${template}</template>`

/** Compiles components inside the package, so they share the runtime modules of this file. */
async function load(t: TestContext, sources: Record<string, string>, hot = false): Promise<Record<string, Module>> {
	await mkdir(resolve('.meeko'), { recursive: true })
	const directory = await mkdtemp(resolve('.meeko', 'reassigned-let-test-'))
	t.after(() => rm(directory, { recursive: true, force: true }))
	for (const [name, source] of Object.entries(sources)) {
		// An edited version of a component, `Counter.edited`, is the same module for HMR.
		const code = compile(source, `/app/${name.split('.')[0]}.meeko`, { hot })
			.code.replace('from "@meekojs/meeko/internal"', `from ${JSON.stringify(runtimeUrl('src/internal.ts'))}`)
			.replace('from "@meekojs/meeko"', `from ${JSON.stringify(runtimeUrl('src/index.ts'))}`)
			.replaceAll(/from "\.\/(\w+)\.meeko"/g, 'from "./$1.ts"')
		await writeFile(join(directory, `${name}.ts`), code)
	}
	const modules: Record<string, Module> = {}
	for (const name of Object.keys(sources)) modules[name] = (await import(pathToFileURL(join(directory, `${name}.ts`)).href)) as Module
	return modules
}

/** The server HTML of `module` in a document, hydrated. */
function mount(t: TestContext, module: Module, props: object = {}) {
	const window = new Window()
	t.after(() => window.happyDOM.abort())
	const root = window.document.createElement('main')
	window.document.body.appendChild(root)
	const { html, state } = module.renderWithState(props)
	assert.equal(stripMarkers(module.renderToString(props)), stripMarkers(html))
	root.innerHTML = html
	const served = root.innerHTML
	const release = module.hydrate(root as unknown as Element, props, state)
	assert.equal(root.innerHTML, served, 'the hydration keeps the server HTML')
	return {
		window,
		root,
		html: stripMarkers(html),
		release,
		click: (id: string): void => (root.querySelector(`#${id}`) as unknown as HTMLElement).click(),
		text: (id: string): string | null | undefined => root.querySelector(`#${id}`)?.textContent,
	}
}

test('a template handler calls the value that the script assigned after the setup', async (t) => {
	const { Page } = await load(t, {
		Page: component(
			`import { onMounted, signal } from "@meekojs/meeko";
let handle: { go: () => void } | undefined
const seen = signal('nothing')
onMounted(() => {
	handle = { go: () => (seen.value = 'called') }
	return () => { handle = undefined }
})`,
			`<button id="go" type="button" on:click="() => handle?.go()">go</button><p id="seen">{seen.value}</p>`,
		),
	})
	const page = mount(t, Page!)
	assert.match(page.html, /<p id="seen"[^>]*>nothing<\/p>/)
	page.click('go')
	assert.equal(page.text('seen'), 'called')
	const button = page.root.querySelector('#go') as unknown as HTMLElement
	page.release()
	assert.doesNotThrow(() => button.click())
})

test('every place of the template reads the current value when its expression runs', async (t) => {
	const { Page } = await load(t, {
		Child: component(
			`import type { Snippet } from "@meekojs/meeko";
const props = defineProps<{ label: string; read: () => string }>();
const emit = defineEmits<{ press: [text: string] }>();
const snippets = defineSnippets<{ default: [] }>();`,
			`<button id="child" type="button" on:click="() => emit('press', props.read())">{props.label}</button><render snippet="snippets.default" />`,
		),
		Page: component(
			`import { signal } from "@meekojs/meeko";
import * as Child from "./Child.meeko";
let value = 'initial'
let onPress = (text: string): void => { log.value += 'old:' + text }
let format = function (this: unknown, text: string): string { return text }
const log = signal('')
const tick = signal(0)
const open = signal(false)
function change(): void {
	value = 'current'
	onPress = (text) => { log.value += 'new:' + text }
	format = function (text) { return this === undefined ? text.toUpperCase() : 'receiver' }
}`,
			`<button id="change" type="button" on:click="change">change</button>
<button id="tick" type="button" on:click="() => { tick.value++; open.value = true }">tick</button>
<p id="plain">{value}</p>
<p id="text" bind:title="tick.value + value">{tick.value + value}</p>
<p id="format">{tick.value + format(value)}</p>
<p id="shorthand">{JSON.stringify({ tick: tick.value, value })}</p>
<p id="shadow">{tick.value + ['a', 'b'].map((value) => value).join()}</p>
<ul id="list"><li each:of="[tick.value]" each:as="value">{value}</li></ul>
<i id="branch" if:when="open.value">{value}</i>
<Child bind:label="tick.value + value" bind:read="() => value" on:press="onPress"><b id="slot">{tick.value + value}</b></Child>
<p id="log">{log.value}</p>`,
		),
	})
	const page = mount(t, Page!)
	const values = () => ({
		plain: page.text('plain'),
		text: page.text('text'),
		title: page.root.querySelector('#text')!.getAttribute('title'),
		format: page.text('format'),
		shorthand: page.text('shorthand'),
		shadow: page.text('shadow'),
		list: page.text('list'),
		branch: page.text('branch'),
		child: page.text('child'),
		slot: page.text('slot'),
	})
	const initial = { plain: 'initial', text: '0initial', title: '0initial', format: '0initial', shorthand: '{"tick":0,"value":"initial"}', shadow: '0a,b', list: '0', branch: undefined, child: '0initial', slot: '0initial' }
	assert.deepEqual(values(), initial)
	page.click('change')
	assert.deepEqual(values(), initial, 'a let is not reactive')
	page.click('tick')
	assert.deepEqual(values(), { plain: 'initial', text: '1current', title: '1current', format: '1CURRENT', shorthand: '{"tick":1,"value":"current"}', shadow: '1a,b', list: '1', branch: 'current', child: '1current', slot: '1current' })
	page.click('child')
	assert.equal(page.text('log'), 'new:current')
	page.release()
})

test('a component handler that the script assigns after the mount runs', async (t) => {
	const { Page } = await load(t, {
		Child: component('const emit = defineEmits<{ press: [] }>();', `<button id="child" type="button" on:click="() => emit('press')">x</button>`),
		Page: component(
			`import { onMounted, signal } from "@meekojs/meeko";
import * as Child from "./Child.meeko";
let save: (() => void) | undefined
const seen = signal(0)
const arm = (): void => { save = () => seen.value++ }`,
			`<Child on:press="save" /><button id="arm" type="button" on:click="arm">arm</button><p id="seen">{seen.value}</p>`,
		),
	})
	const page = mount(t, Page!)
	page.click('child')
	assert.equal(page.text('seen'), '0')
	page.click('arm')
	page.click('child')
	assert.equal(page.text('seen'), '1')
	page.release()
})

test('a call at the start of a line without semicolons stays a statement of its own', async (t) => {
	const { Page } = await load(t, {
		Page: component(
			`import { signal } from "@meekojs/meeko";
const log = signal('')
let run = (): void => {}
const arm = (): void => { run = () => { log.value += 'run' } }`,
			`<button id="go" type="button" on:click="() => {
	arm()
	run()
}">go</button><p id="log">{log.value}</p>`,
		),
	})
	const page = mount(t, Page!)
	page.click('go')
	assert.equal(page.text('log'), 'run')
	page.release()
})

test('a component whose let is never written after the setup keeps its output', () => {
	const cases = {
		'const only': 'const label = "a";',
		'never reassigned': 'let label = "a";',
		'reassigned by the setup itself': 'let label = "a";\nif (label === "a") label = "b";\nfor (const next of ["c"]) label = next;',
		'a parameter with the same name': 'let label = "a";\nfunction set(label: string): string { label = "b"; return label; }',
		'a local with the same name': 'let label = "a";\nfunction set(): void { let label = "b"; label = "c"; void label; }',
		'a property with the same name': 'let label = "a";\nconst state = { label };\nfunction set(): void { state.label = "b"; }',
		'not read by the template': 'const label = "a";\nlet other = 0;\nfunction set(): void { other++; }',
	}
	for (const [name, script] of Object.entries(cases)) {
		const { code } = compile(component(script, '<p>{label}</p>'), 'Page.meeko')
		assert.doesNotMatch(code, /\bget \w+\(\)|__bindings\.label/, name)
		assert.match(code, /return \{ label\b.* \};\n/, name)
		assert.match(code, /const \{ label\b.* \} = __bindings;/, name)
	}
})

test('a let that the template writes stays a constant, which the bundler rejects', () => {
	const { code } = compile(component('let open = false;\nfunction toggle(): void { open = !open; }', '<button on:click="() => { open = true }">{open}</button>'), 'Page.meeko')
	assert.match(code, /const \{ open, toggle \} = __bindings;/)
	assert.match(code, /\(\) => \{ open = true \}/)
})

test('every way of writing a let after the setup makes the template read it through a getter', () => {
	const cases = {
		assignment: 'function set(): void { label = "b"; }',
		compound: 'const set = (): void => { label += "b"; };',
		update: 'const set = (): void => { count++; };',
		'array destructuring': 'const set = (): void => { [label] = ["b"]; };',
		'object destructuring': 'const set = (): void => { ({ label, x: count } = { label: "b", x: 1 }); };',
		loop: 'const set = (): void => { for (label of ["b"]) void 0; };',
		'class method': 'const store = new (class { set(): void { label = "b"; } })();',
		'browser continuation': 'import { useElementRef } from "@meekojs/meeko";\nconst box = await useElementRef("box");\nlabel = box.id;',
	}
	for (const [name, script] of Object.entries(cases)) {
		const { code } = compile(component(`let label = "a";\nlet count = 0;\n${script}`, '<p ref:box>{label}{count}</p>'), 'Page.meeko')
		assert.match(code, /return \{.*\bget (label|count)\(\) \{ return \1; \}/, name)
	}
})

test('the source map places a rewritten read at its name', () => {
	const source = component('let handle: { go: () => void } | undefined;\nfunction set(): void { handle = undefined; }', '<button on:click="() => handle?.go()">x</button>')
	const { code, mappings } = compile(source, 'Page.meeko')
	const generated = code.indexOf('__bindings.handle?.go')
	assert.ok(generated > 0)
	assert.equal(originalOffset(mappings, generated + '__bindings.'.length), source.indexOf('handle?.go'))
	assert.equal(originalOffset(mappings, generated + '__bindings.handle?.'.length), source.indexOf('go()"'))
})

test('HMR keeps the signals of a component with a reassigned let', async (t) => {
	const counter = component(
		`import { signal } from "@meekojs/meeko";
let step = 1
const count = signal(0)
const faster = (): void => { step = 10 }`,
		`<button id="add" type="button" on:click="() => { count.value += step }">+</button><button id="faster" type="button" on:click="faster">f</button><p id="count">{count.value}</p>`,
	)
	const modules = await load(t, { Counter: counter, 'Counter.edited': counter.replace('id="count"', 'id="count" class="edited"') }, true)
	const hotId = modules.Counter!.__hotId!
	enableHotModule(hotId)
	const page = mount(t, modules.Counter!)
	page.click('faster')
	page.click('add')
	assert.equal(page.text('count'), '10')
	replaceHotModule(hotId, modules['Counter.edited']!)
	assert.equal(page.root.querySelector('.edited')?.textContent, '10')
	page.click('add')
	assert.equal(page.text('count'), '11', 'the new setup starts with its own let')
	page.release()
})

test('DevTools forgets the signal that a reassigned binding held when it registered', (t) => {
	const window = new Window()
	const globals = { window, Node: window.Node }
	const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
	Object.assign(globalThis, globals)
	t.after(() => {
		for (const [name, descriptor] of previous) {
			if (descriptor) Object.defineProperty(globalThis, name, descriptor)
			else Reflect.deleteProperty(globalThis, name)
		}
		window.happyDOM.abort()
	})
	const register = (name: string, bindings: Record<string, unknown>): (() => void) => {
		const root = window.document.createElement('div') as unknown as Element
		return registerDevtoolsInstance({ componentId: name, name, file: `/app/${name}.meeko`, scope: { root }, props: {}, bindings, sites: {} })
	}
	const shared = signal('first')
	let current = shared
	const stop = register('Owner', {
		get current() {
			return current
		},
	})
	current = signal('second')
	stop()
	const stopNext = register('Next', { shared })
	const [instance] = (window as unknown as { __MEEKO_DEVTOOLS__: DevtoolsHook }).__MEEKO_DEVTOOLS__.snapshot().instances
	assert.equal(devtoolsLiveInstance(instance!.id)?.signals[0]?.alias, undefined)
	stopNext()
})

test('meeko check reads a reassigned let with its declared type', { timeout: 120_000 }, async (t) => {
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko', 'reassigned-let-check-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await writeFile(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { types: ['node'], paths: { '@meekojs/meeko/internal': ['../../src/internal.ts'], '@meekojs/meeko': ['../../src/index.ts'] } } }))
	const script = 'let handle: { go: () => void } | null = null\nfunction arm(): void { handle = { go: () => {} } }'
	const cases = [
		{ name: 'Optional', source: component(script, '<button on:click="() => handle?.go()">x</button><i on:click="arm">y</i>'), codes: [] },
		{ name: 'Narrowed', source: component(script, '<button if:when="handle" on:click="() => handle.go()">x</button><i on:click="arm">y</i>'), codes: [] },
		{ name: 'Unchecked', source: component(script, '<button on:click="() => handle.go()">x</button><i on:click="arm">y</i>'), codes: ['TS18047'], at: 'handle.go()' },
		{ name: 'Untyped', source: component('let timer\nfunction arm(): void { timer = 1 }', '<p on:click="arm">{String(timer)}</p>'), codes: ['TS7034', 'TS7005'], at: 'timer' },
		{ name: 'Assigned', source: component(script, '<button on:click="() => { handle = null }">x</button><i on:click="arm">y</i>'), codes: ['TS2588'], at: 'handle = null }' },
	]
	for (const { name, source, codes, at } of cases) {
		const diagnostics = await checkSource(source, join(root, `${name}.meeko`))
		assert.deepEqual(
			diagnostics.map((diagnostic) => diagnostic.code),
			codes,
			`${name}: ${JSON.stringify(diagnostics)}`,
		)
		if (at) assert.equal(diagnostics[0]!.location.offset, source.indexOf(at), name)
	}
})
