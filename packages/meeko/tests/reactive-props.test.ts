import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type * as useSnippets_tsTypes from '../src/app/composables/useSnippets.ts'
import type * as channels_tsTypes from '../src/app/runtime/channels.ts'
import type { DevtoolsHook } from '../src/app/runtime/devtools.ts'
import type * as hmr_tsTypes from '../src/app/runtime/hmr.ts'
import type * as props_tsTypes from '../src/app/runtime/props.ts'
import type * as snippets_tsTypes from '../src/app/runtime/snippets.ts'
import type * as reactivity_tsTypes from '../src/core/reactivity.ts'

import { compile } from '../src/compiler.ts'
import { MeekoCompileError } from '../src/compiler/parser/sfc.ts'
import { assertRouteBlockPlacement } from '../src/compiler/transforms/route-block.ts'

/** The runtime as the compiled components import it, by file URL: one instance of every module. */
const runtimeUrl = (path: string): string => pathToFileURL(resolve(path)).href
const { enableHotModule, replaceHotModule } = (await import(runtimeUrl('src/app/runtime/hmr.js'))) as typeof hmr_tsTypes
const { isReactiveProps, reactiveProps, resolveProps } = (await import(runtimeUrl('src/app/runtime/props.js'))) as typeof props_tsTypes
const { effect, signal } = (await import(runtimeUrl('src/core/reactivity.js'))) as typeof reactivity_tsTypes

interface Module {
	renderToString(props: object): string
	hydrate(root: Element, props: object): () => void
	readonly __hotId?: string
	readonly __meekoReactiveProps?: boolean
}

const textField = `<script lang="ts">
import { computed } from "@meekojs/meeko";
const props = defineProps<{ label: string; error?: string; hint?: string }>({ hint: "Escribe tu nombre" });
const value = defineModel<string>("value");
const { label: initialLabel } = props;
const upper = computed(() => props.label.toUpperCase());
</script>
<template><label class="field"><span class="label">{props.label}</span><span class="initial">{initialLabel}</span><span class="upper">{upper.value}</span><input class="input" model="value" bind:aria-invalid="props.error ? 'true' : 'false'" /></label><p class="error" if="props.error">{props.error}</p><small class="hint">{props.hint}</small></template>`

const card = `<script lang="ts">
const props = defineProps<{ title: string }>();
const snippets = defineSnippets<{ default: [] }>();
</script>
<template><section class="card"><h2 class="title">{props.title}</h2><render snippet="snippets.default" /></section></template>`

const leaf = `<script lang="ts">
const props = defineProps<{ text: string }>();
</script>
<template><em class="leaf">{props.text}</em></template>`

const row = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Leaf from "./Leaf.meeko";
const props = defineProps<{ label: string }>();
const count = signal(0);
</script>
<template><button class="row" on:click="() => count.value++">{props.label}:{count.value}</button><Leaf bind:text="props.label" /></template>`

const form = `<script lang="ts">
import type { Signal } from "@meekojs/meeko";
import * as TextField from "./TextField.meeko";
import * as Card from "./Card.meeko";
import * as Row from "./Row.meeko";
const props = defineProps<{ store: {
  name: Signal<string>;
  label: Signal<string>;
  error: Signal<string | undefined>;
  hint: Signal<string | undefined>;
  title: Signal<string>;
  rows: Signal<Array<{ id: string; label: string }>>;
} }>();
const store = props.store;
</script>
<template><form><TextField model:value="store.name" bind:label="store.label.value" bind:error="store.error.value" bind:hint="store.hint.value" /><Card bind:title="store.title.value"><input class="inner" /></Card><ul><li each:of="store.rows.value" each:as="item" each:key="item.id"><Row bind:label="item.label" /></li></ul></form></template>`

const first = `<script lang="ts">
const props = defineProps<{ label: string }>();
</script>
<template><b class="first">{props.label}</b></template>`

const second = `<script lang="ts">
const props = defineProps<{ label: string }>();
</script>
<template><i class="second">{props.label}</i></template>`

const switcher = `<script lang="ts">
import type { Signal } from "@meekojs/meeko";
import * as First from "./First.meeko";
import * as Second from "./Second.meeko";
const props = defineProps<{ which: Signal<"first" | "second">; label: Signal<string> }>();
const which = props.which;
const label = props.label;
</script>
<template><div><component is="which.value === 'first' ? First : Second" bind:label="label.value" /></div></template>`

const runtime = (path: string): string => JSON.stringify(runtimeUrl(path))

/** Compiles `source` as `<name>.meeko` of `directory` against the source runtime, into `<output>.ts`. */
async function writeModule(directory: string, name: string, output: string, source: string, hot: boolean): Promise<void> {
	const code = compile(source, join(directory, `${name}.meeko`), { hot })
		.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
		.replace(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
		.replaceAll(/from "\.\/(\w+)\.meeko"/g, `from "./$1.ts"`)
	await writeFile(join(directory, `${output}.ts`), code)
}

async function loadModule(directory: string, name: string, output: string, source: string, hot: boolean): Promise<Module> {
	await writeModule(directory, name, output, source, hot)
	return (await import(pathToFileURL(join(directory, `${output}.ts`)).href)) as Module
}

/**
 * Compiles components inside the package, as `late-mount.test.ts` does: outside it, the test
 * loader gives them other instances of the runtime modules than the signals of this file.
 */
async function load(sources: Record<string, string>, hot = false): Promise<{ modules: Record<string, Module>; directory: string; cleanup: () => Promise<void> }> {
	await mkdir(resolve('.meeko'), { recursive: true })
	const directory = await mkdtemp(resolve('.meeko', 'reactive-props-test-'))
	for (const [name, source] of Object.entries(sources)) await writeModule(directory, name, name, source, hot)
	const modules: Record<string, Module> = {}
	for (const name of Object.keys(sources)) modules[name] = (await import(pathToFileURL(join(directory, `${name}.ts`)).href)) as Module
	return { modules, directory, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

function createStore() {
	return {
		name: signal(''),
		label: signal('Nombre'),
		error: signal<string | undefined>('Obligatorio'),
		hint: signal<string | undefined>(undefined),
		title: signal('Alta'),
		rows: signal([
			{ id: 'a', label: 'A' },
			{ id: 'b', label: 'B' },
		]),
	}
}

/** Node identity, without printing DOM trees on failure. */
function same(actual: unknown, expected: unknown, message: string): void {
	assert.ok(actual === expected, `${message} is not the same node`)
}

function sameList(actual: readonly unknown[], expected: readonly unknown[], message: string): void {
	assert.ok(actual.length === expected.length && actual.every((node, index) => node === expected[index]), `${message} are not the same nodes`)
}

function text(root: { querySelector(selector: string): { textContent: string | null } | null }, selector: string): string | null | undefined {
	return root.querySelector(selector)?.textContent
}

test('a prop change updates a mounted child in place: focus, caret, snippets and nested children survive', async () => {
	const { modules, cleanup } = await load({ TextField: textField, Card: card, Leaf: leaf, Row: row, Form: form })
	const window = new Window()
	const document = window.document
	try {
		const store = createStore()
		const root = document.createElement('main')
		document.body.appendChild(root)
		const html = modules.Form!.renderToString({ store })
		root.innerHTML = html
		// The default applies in SSR to an undefined prop.
		assert.equal(text(root, '.hint'), 'Escribe tu nombre')
		assert.equal(text(root, '.error'), 'Obligatorio')
		const release = modules.Form!.hydrate(root as unknown as Element, { store })
		// Hydration does not touch the server's markup.
		assert.equal(root.innerHTML, html)

		const input = root.querySelector('.input') as unknown as HTMLInputElement
		const labelNode = root.querySelector('.label')!
		input.focus()
		input.value = 'Ada'
		input.setSelectionRange(1, 1)
		input.dispatchEvent(new window.Event('input', { bubbles: true }) as unknown as Event)
		assert.equal(store.name.value, 'Ada')
		same(document.activeElement, input, 'the focused element')

		// A sibling prop changes while the user types: same input, focus and caret.
		store.error.value = undefined
		same(root.querySelector('.input'), input, 'the .input element')
		same(document.activeElement, input, 'the focused element')
		assert.equal(input.selectionStart, 1)
		assert.equal(input.value, 'Ada')
		assert.equal(input.getAttribute('aria-invalid'), 'false')
		assert.ok(root.querySelector('.error') === null)
		store.error.value = 'Demasiado corto'
		assert.equal(text(root, '.error'), 'Demasiado corto')
		assert.equal(input.getAttribute('aria-invalid'), 'true')
		same(document.activeElement, input, 'the focused element')

		// Defaults: a passed value wins, undefined shows the default again.
		store.hint.value = 'Como en tu DNI'
		assert.equal(text(root, '.hint'), 'Como en tu DNI')
		store.hint.value = undefined
		assert.equal(text(root, '.hint'), 'Escribe tu nombre')

		// Template reads and computed follow the prop; a value destructured in setup does not.
		store.label.value = 'Nombre completo'
		same(root.querySelector('.label'), labelNode, 'the .label element')
		assert.equal(labelNode.textContent, 'Nombre completo')
		assert.equal(text(root, '.upper'), 'NOMBRE COMPLETO')
		assert.equal(text(root, '.initial'), 'Nombre')
		same(document.activeElement, input, 'the focused element')

		// The snippet content of the parent stays: same input, still focused.
		const inner = root.querySelector('.inner') as unknown as HTMLInputElement
		const title = root.querySelector('.title')!
		inner.focus()
		inner.value = 'nota'
		store.title.value = 'Edición'
		same(root.querySelector('.title'), title, 'the .title element')
		assert.equal(title.textContent, 'Edición')
		same(root.querySelector('.inner'), inner, 'the .inner element')
		same(document.activeElement, inner, 'the focused element')
		assert.equal(inner.value, 'nota')

		// Keyed rows keep their child instances, their state and their nested children.
		const [rowA, rowB] = [...root.querySelectorAll('.row')] as unknown as HTMLButtonElement[]
		const [leafA, leafB] = [...root.querySelectorAll('.leaf')]
		rowB!.click()
		store.rows.value = [
			{ id: 'b', label: 'B2' },
			{ id: 'a', label: 'A' },
		]
		sameList([...root.querySelectorAll('.row')], [rowB, rowA], 'rows')
		sameList([...root.querySelectorAll('.leaf')], [leafB, leafA], 'leaves')
		assert.equal(rowB!.textContent, 'B2:1')
		assert.equal(leafB!.textContent, 'B2')
		assert.equal(rowA!.textContent, 'A:0')

		release()
		store.error.value = 'Tras liberar'
		assert.equal(text(root, '.error'), 'Demasiado corto', 'a released child no longer follows its props')
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('another component in <component is> still mounts again', async () => {
	const { modules, cleanup } = await load({ First: first, Second: second, Switcher: switcher })
	const window = new Window()
	try {
		const which = signal<'first' | 'second'>('first')
		const label = signal('uno')
		const root = window.document.createElement('main')
		root.innerHTML = modules.Switcher!.renderToString({ which, label })
		const release = modules.Switcher!.hydrate(root as unknown as Element, { which, label })
		const bold = root.querySelector('.first')!
		label.value = 'dos'
		same(root.querySelector('.first'), bold, 'the .first element')
		assert.equal(bold.textContent, 'dos')
		which.value = 'second'
		assert.ok(root.querySelector('.first') === null)
		assert.equal(text(root, '.second'), 'dos')
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('compiled modules mark reactive props, except those whose top-level data await reads a prop', () => {
	assert.match(compile(leaf, 'Leaf.meeko').code, /export const __meekoReactiveProps: boolean = true;/)
	const awaiting = `<script lang="ts">
const props = defineProps<{ q: string }>();
const notes = await useApi("/api/notes", { query: { q: props.q } });
</script><template>{String(notes.data.value)}</template>`
	assert.match(compile(awaiting, 'Notes.meeko').code, /export const __meekoReactiveProps: boolean = false;/)
	const requestOnProps = `<script lang="ts">
const props = defineProps<{ q: string }>();
const notes = await useApi("/api/notes", () => ({ query: { q: props.q } }));
</script><template>{String(notes.data.value)}</template>`
	assert.match(compile(requestOnProps, 'Notes.meeko').code, /export const __meekoReactiveProps: boolean = false;/)
	const copied = `<script lang="ts">
const props = defineProps<{ q: string }>();
const notes = await useApi("/api/notes");
const first = props.q;
</script><template>{String(notes.data.value)}</template>`
	assert.match(compile(copied, 'Notes.meeko').code, /export const __meekoReactiveProps: boolean = false;/)
	// Props that only the template reads: the data does not depend on them, so the DOM stays.
	const templateOnly = `<script lang="ts">
const props = defineProps<{ items: string[] }>();
const session = await useApi("/api/notes");
</script><template>{props.items.length}{String(session.data.value)}</template>`
	assert.match(compile(templateOnly, 'Notes.meeko').code, /export const __meekoReactiveProps: boolean = true;/)
})

/** A component whose script awaits data, with `props` or a destructured `q`. */
const awaitingData = (script: string, attribute = '', declaration = 'const props = defineProps<{ q: string; ids: string[] }>();'): string => `<script lang="ts"${attribute}>
${declaration}
${script}
</script><template><p>x</p></template>`

const derivedRequests: ReadonlyArray<readonly [name: string, script: string, declaration?: string]> = [
	['a computed', 'const q = computed(() => props.q);\nconst notes = await useApi("/api/notes", { query: { q: q.value } });'],
	['a computed of a computed in a template literal', 'const q = computed(() => props.q);\nconst text = computed(() => q.value.trim());\nconst notes = await useApi("/api/notes", { query: { q: `*${text.value}` } });'],
	['a function', 'function query() { return { q: props.q }; }\nconst notes = await useApi("/api/notes", { query: query() });'],
	['an arrow function', 'const query = () => ({ q: props.q });\nconst notes = await useApi("/api/notes", { query: query() });'],
	['a helper that takes the props', 'const pick = (from: { q: string }) => ({ q: from.q });\nconst notes = await useApi("/api/notes", { query: pick(props) });'],
	['Promise.all', 'const q = computed(() => props.q);\nconst [notes] = await Promise.all([useApi("/api/notes", { query: { q: q.value } })]);'],
	['destructured props', 'const text = computed(() => q);\nconst notes = await useApi("/api/notes", { query: { q: text.value } });', 'const { q } = defineProps<{ q: string }>();'],
	['the rest of destructured props', 'const text = computed(() => rest.q);\nconst notes = await useApi("/api/notes", { query: { q: text.value } });', 'const { ids, ...rest } = defineProps<{ q: string; ids: string[] }>();'],
	['an object that holds the props', 'const store = { props };\nconst notes = await useApi("/api/notes", { query: { q: store.props.q } });'],
	['an object that holds a computed', 'const filters = { q: computed(() => props.q) };\nconst { q } = filters;\nconst notes = await useApi("/api/notes", { query: { q: q.value } });'],
	['a getter', 'const filters = { get q() { return props.q; } };\nconst notes = await useApi("/api/notes", { query: { q: filters.q } });'],
	['another name of the props', 'const own = props;\nconst notes = await useApi("/api/notes", { query: { q: own.q } });'],
	['a signal that an effect writes', 'const q = signal("");\neffect(() => { q.value = props.q; });\nconst notes = await useApi("/api/notes", { query: { q: q.value } });'],
	['a callback that runs at once', 'const notes = await useApi("/api/notes", { query: { q: ["a"].map((id) => props.q + id).join() } });'],
	['a method of the value', 'const q = computed(() => props.q);\nconst notes = await useApi("/api/notes", { query: { q: q.value.trim() } });'],
	['props behind an assertion', 'const notes = await useApi("/api/notes", { query: { q: (props as { q: string }).q } });'],
	['a signal of a composable of the project', 'const customer = useCustomer(() => props.q);\nconst notes = await useApi("/api/notes", { query: { q: customer.id.value } });'],
	['a state of a module that an effect writes from a computed', 'const q = computed(() => props.q);\neffect(() => { setFilter(q.value); });\nconst notes = await useApi("/api/notes", { query: { q: filter.value } });'],
	['a state that a composable of the project writes', 'const q = computed(() => props.q);\nuseFolderFilter(q);\nconst notes = await useApi("/api/notes", { query: { q: filter.value } });'],
	['a signal that the function of an effect writes', 'const q = signal("");\nfunction sync() { q.value = props.q; }\neffect(sync);\nconst notes = await useApi("/api/notes", { query: { q: q.value } });'],
	['a function given to a method that calls it at once', 'const toKey = (id: string) => props.q + id;\nconst notes = await useApi("/api/notes", { query: { q: ["a"].map(toKey).join() } });'],
	['a model', 'const q = defineModel<string>("text");\nconst notes = await useApi("/api/notes", { query: { q: q.value } });'],
	['a model without defineProps', 'const q = defineModel<string>("text");\nconst notes = await useApi("/api/notes", { query: { q: q.value } });', ''],
	['a function given to onMounted', 'const draft = signal("");\nfunction init() { draft.value = props.q; }\nonMounted(init);\nconst notes = await useApi("/api/notes");'],
	['a method given to onMounted', 'const draft = signal("");\nconst actions = { init() { draft.value = props.q; } };\nonMounted(actions.init);\nconst notes = await useApi("/api/notes");'],
	['the data of another request', 'const user = await useApi("/api/user", () => ({ query: { q: props.q } }));\nconst notes = await useApi("/api/notes", { query: { q: user.data.value.id } });'],
]

test('a request that reaches a prop through other names mounts again, and with keep-mounted MEEK101 reports the read', () => {
	for (const [name, script, declaration] of derivedRequests) {
		const plain = compile(awaitingData(script, '', declaration), 'Notes.meeko')
		assert.match(plain.code, /__meekoReactiveProps: boolean = false;/, name)
		assert.deepEqual(plain.warnings ?? [], [], name)
		const kept = compile(awaitingData(script, ' keep-mounted', declaration), 'Notes.meeko')
		assert.match(kept.code, /__meekoReactiveProps: boolean = true;/, name)
		assert.deepEqual(
			(kept.warnings ?? []).map((warning) => warning.code),
			['MEEK101'],
			name,
		)
	}
})

test('a component that awaits data mounts again whenever its request or its setup may have used a prop', () => {
	for (const [name, script] of [
		['a signal given to the request', 'const q = computed(() => props.q);\nconst notes = await useApi("/api/notes", { query: { q } });'],
		['the input function of the request', 'const q = computed(() => props.q);\nconst notes = await useApi("/api/notes", () => ({ query: { q: q.value } }));'],
		['an initial value', 'const q = signal(props.q);\nconst notes = await useApi("/api/notes", { query: { q: q.value } });'],
		['untrack', 'const notes = await useApi("/api/notes", { query: { q: untrack(() => props.q) } });'],
		['a function that changes what the request reads', 'const filters = { q: "" };\nfunction fill() { filters.q = props.q; }\nfill();\nconst notes = await useApi("/api/notes", { query: filters });'],
		['a computed that writes what the request reads', 'const q = signal("");\nconst done = computed(() => { q.value = props.q; return true; });\nconst notes = await useApi("/api/notes", () => ({ query: { q: q.value } }));'],
		['a computed that calls a function that writes it', 'const q = signal("");\nconst fill = (next: string) => { q.value = next; };\nconst done = computed(() => fill(props.q));\nconst notes = await useApi("/api/notes", () => ({ query: { q: q.value } }));'],
		['a state shared with the application', 'const q = useState("q", () => "");\nfunction pick() { q.value = props.q; }\nconst notes = await useApi("/api/notes", () => ({ query: { q: q.value } }));'],
		['an option of the request', 'const on = () => props.q !== "";\nconst notes = await useApi("/api/notes", {}, { enabled: on });'],
		['a composable that writes a state for another one', 'const q = computed(() => props.q);\nuseFolderFilter(() => q.value);\nconst notes = await useFolderNotes();'],
		['a hook of the project that may run its callback once', 'const draft = signal("");\nonReady(() => { draft.value = props.q; });\nconst notes = await useApi("/api/notes");'],
		['a function that a condition gives to onMounted', 'const draft = signal("");\nconst init = () => { draft.value = props.q; };\nonMounted(draft.value ? () => {} : init);\nconst notes = await useApi("/api/notes");'],
		['a computed inside an object given to a function', 'const q = computed(() => props.q);\nconst view = createView({ q });\nconst notes = await useApi("/api/notes");'],
		['a model in the function of the request', 'const q = defineModel<string>("text");\nconst notes = await useApi("/api/notes", () => ({ query: { q: q.value } }));'],
		['a composable of the project that receives the props', 'const notes = await useNotes(props);'],
		['a module that the script gives a prop', 'effect(() => setFolder(props.q));\nconst notes = await useNotes();'],
		['a copy of a computed outside the request', 'const q = computed(() => props.q);\nconst first = q.value;\nconst notes = await useApi("/api/notes");'],
		['props given to a composable that may read them once', 'const form = useNotesForm(props);\nconst notes = await useApi("/api/notes");'],
	] as const) {
		assert.match(compile(awaitingData(script), 'Notes.meeko').code, /__meekoReactiveProps: boolean = false;/, name)
	}
})

test('a component that awaits data mounts again when the rest of its setup may keep an old prop', () => {
	for (const [name, script] of [
		['a signal that starts with it', 'const user = signal(props.q);'],
		['untrack', 'const user = untrack(() => props.q);'],
		['the state of the application', 'const user = useState("user", () => props.q);'],
		['an effect', 'effect(() => { const next = props.q.trim(); user.value = next; });'],
		['the function of an effect', 'const q = computed(() => props.q);\nfunction sync() { users.push(q.value); }\neffect(sync);'],
		['a function inside onMounted', 'onMounted(() => { const go = async () => { await fetch(`/x?q=${props.q}`); }; void go(); });'],
		['a function declaration inside onMounted', 'onMounted(() => { function go() { return fetch(`/x?q=${props.q}`); } void go(); });'],
		['a listener of onMounted', 'onMounted(() => { addEventListener("focus", () => { void load(props.q); }); });'],
		['a property that keeps a function', 'store.read = () => props.q;'],
		['a computed that fills a map', 'const users = new Map<string, string>();\nconst size = computed(() => users.set("q", props.q).size);'],
		['a computed that writes a module', 'const done = computed(() => { Object.assign(store, { q: props.q }); return true; });'],
		['a computed that calls an imported setter', 'const done = computed(() => setStore(props.q));'],
		['a handler that writes what another request reads', 'const user = signal("");\nfunction pick() { user.value = props.q; }\nconst notes = useApi("/api/notes", { query: { q: user.value } });'],
		['a handler that writes an imported state that another request reads', 'function pick() { setStore(props.q); }\nconst notes = useApi("/api/notes", { query: { q: store.value } });'],
		['a handler that writes what a composable of the project receives', 'const user = signal("");\nfunction pick() { user.value = props.q; }\nconst notes = useNotes(user.value);'],
		['the result of a form', 'const form = useForm({ initial: { a: "" }, onSubmit: () => save(props.q) });\nvoid form.submit();'],
	] as const) {
		const { code, warnings = [] } = compile(awaitingData(`const cats = await useApi("/api/cats");\n${script}`), 'Notes.meeko')
		assert.match(code, /__meekoReactiveProps: boolean = false;/, name)
		assert.deepEqual(warnings, [], name)
	}
})

test('a component that awaits data stays mounted when nothing of its request comes from a prop', () => {
	for (const [name, script] of [
		['props in a computed, a handler and a composable function', 'const session = await useRpcQuery("auth.me", {});\nconst title = computed(() => props.q + String(session.data.value));\nfunction save() { console.log(props.ids, title.value); }\nuseHead(() => ({ title: props.q }));'],
		['a request on a signal of the component', 'const page = signal(1);\nconst notes = await useApi("/api/notes", () => ({ query: { page: page.value } }));\nconst label = computed(() => props.q + page.value);\nfunction next() { page.value++; }'],
		['a model that the request does not use', 'const open = defineModel<boolean>("open");\nconst session = await useRpcQuery("auth.me", {});\nfunction close() { open.value = false; }\nonMounted(() => { open.value = true; });'],
		['props given to what Meeko follows', 'const notes = await useApi("/api/notes");\nconst q = computed(() => props.q);\nconst related = useApi("/api/related", { query: { q } });\nconst view = { q };\nprovide(key, q);\nonCleanup(() => console.log(props.q));'],
		['a computed with variables of its own', 'const cats = await useApi("/api/cats");\nconst total = computed(() => { const out: string[] = []; let size = 0; for (const id of props.ids) { out.push(id + props.q); size += 1; } return out.join() + size; });'],
		['a computed that formats', 'const cats = await useApi("/api/cats");\nconst label = computed(() => format(props.q));\nconst toast = useToast();\nfunction save() { toast.show(label.value); }'],
		['a form and a request that read the props later', 'const cats = await useApi("/api/cats");\nconst form = useForm({ initial: { a: "" }, onSubmit: () => save(props.q) });\nconst name = form.fields.a;\nconst notes = useApi("/api/notes", () => ({ query: { q: props.q } }));\nconst { data } = useApi("/api/notes", () => ({ query: { q: props.q } }));\nfunction edit() { form.reset(); }\ndefineExpose({ edit });'],
		['a composable of the project and a computed that formats', 'const session = await useRpcQuery("auth.session");\nconst user = computed(() => session.data.value);\nconst badges = useMenuBadges(() => Boolean(user.value));\nconst label = computed(() => format(props.q) + badges.value);'],
		['an effect and onMounted without props', 'const cats = await useApi("/api/cats");\nconst emit = defineEmits<{ ready: []; save: [q: string] }>();\nfunction save() { emit("save", props.q); }\neffect(() => { document.title = String(cats.data.value); });\nonMounted(() => { emit("ready"); });'],
		['Promise.all without props', 'const [notes, user] = await Promise.all([useApi("/api/notes"), useRpcQuery("auth.me", {})]);\nconst label = computed(() => props.q);'],
		['a composable of the project, with props only in computed', 'const session = await useSession();\nconst label = computed(() => props.q);'],
		['a parameter with the name of a derived value', 'const q = computed(() => props.q);\nconst notes = await useApi("/api/notes", { query: { q: ["a"].map((q) => q.trim()).join() } });'],
	] as const) {
		for (const attribute of ['', ' keep-mounted']) {
			const { code, warnings = [] } = compile(awaitingData(script, attribute), 'Notes.meeko')
			assert.match(code, /__meekoReactiveProps: boolean = true;/, name)
			assert.deepEqual(warnings, [], name)
		}
	}
})

test('keep-mounted accepts a request that follows the prop through other names, without MEEK101', () => {
	for (const script of [
		'const q = computed(() => props.q);\nconst notes = await useApi("/api/notes", { query: { q } });',
		'const q = computed(() => props.q);\nconst notes = await useApi("/api/notes", () => ({ query: { q: q.value } }));',
		'const query = () => ({ query: { q: props.q } });\nconst notes = await useApi("/api/notes", query);',
		'const notes = await useNotes(props);',
		'const notes = await useNotes(() => props.q);',
		'const q = computed(() => props.q);\nconst notes = await useApi("/api/notes", { query: { q: untrack(() => q.value) } });',
		'const q = computed(() => props.q);\nconst draft = signal(q.value);\nconst notes = await useApi("/api/notes", { query: { q: draft } });',
	]) {
		assert.deepEqual(compile(awaitingData(script, ' keep-mounted'), 'Notes.meeko').warnings ?? [], [], script)
	}
})

test('keep-mounted marks reactive props despite the data await, and MEEK101 reports the props read once', () => {
	const component = (attribute: string, request: string, rest = ''): string => `<script lang="ts"${attribute}>
const props = defineProps<{ q: string }>();
const notes = await useApi("/api/notes", ${request});
${rest}</script><template>{String(notes.data.value)}</template>`
	const tracked = '() => ({ query: { q: props.q } })'
	const once = '{ query: { q: props.q } }'
	for (const [name, source, reactive, codes] of [
		['a request that follows the prop', component(' keep-mounted', tracked), true, []],
		['a request built once', component(' keep-mounted', once), true, ['MEEK101']],
		['a copy in the setup', component(' keep-mounted', tracked, 'const first = props.q;\n'), true, ['MEEK101']],
		['the same copy without the option', component('', tracked, 'const first = props.q;\n'), false, []],
	] as const) {
		const { code, warnings = [] } = compile(source, 'Notes.meeko')
		assert.match(code, new RegExp(`__meekoReactiveProps: boolean = ${reactive};`), name)
		assert.deepEqual(
			warnings.map((warning) => warning.code),
			codes,
			name,
		)
	}
})

test('keep-mounted reports MEEK163 with a value, in <script server> and where Meeko passes the props', () => {
	const component = (attribute: string): string => `<script lang="ts" ${attribute}>\nconst x = 1;\n</script><template><p>{x}</p></template>`
	const misplaced = (source: string) => (error: unknown) => error instanceof MeekoCompileError && error.diagnostic.code === 'MEEK163' && error.diagnostic.location.offset === source.indexOf('keep-mounted')
	const block = (server: string, client: string): string => `<script server lang="ts"${server}>\nexport const x = 1;\n</script><script lang="ts"${client}>\n</script><template><p>{x}</p></template>`
	for (const source of [component('keep-mounted="false"'), block(' keep-mounted', ''), block('', ' keep-mounted')]) {
		assert.throws(() => compile(source, 'Kept.meeko'), misplaced(source), source)
	}
	const root = resolve('project')
	const kept = component('keep-mounted')
	for (const file of ['app/pages/index.meeko', 'app/pages/+layout.meeko', 'app/layouts/main.meeko', 'app/app.meeko', 'app/error.meeko']) {
		assert.throws(() => assertRouteBlockPlacement(kept, join(root, file), [root]), misplaced(kept), file)
	}
	assert.doesNotThrow(() => assertRouteBlockPlacement(kept, join(root, 'app/components/list.meeko'), [root]))
})

test('the props view is read-only, tracks names and values, and applies defaults on every read', () => {
	const channels = Symbol('channels')
	const source = reactiveProps<Record<string | symbol, unknown>>({ label: 'a', [channels]: 'models' })
	const props = source.props
	assert.equal(isReactiveProps(props), true)
	assert.equal(isReactiveProps({ label: 'a' }), false)
	assert.throws(() => {
		;(props as { label: string }).label = 'b'
	}, /read-only/)
	assert.throws(() => {
		delete (props as { label?: string }).label
	}, /read-only/)
	assert.equal(props[channels], 'models')
	assert.deepEqual({ ...props }, { label: 'a', [channels]: 'models' })

	const seen: string[] = []
	const names: string[][] = []
	const stopValue = effect(() => {
		seen.push(String(props.label))
	})
	const stopNames = effect(() => {
		names.push(Object.keys(props))
	})
	source.update({ label: 'a', [channels]: 'models' })
	assert.deepEqual(seen, ['a'], 'an equal value notifies nobody')
	source.update({ label: 'b', extra: 1 })
	assert.deepEqual(seen, ['a', 'b'])
	assert.deepEqual(names, [['label'], ['label', 'extra']])
	assert.equal('extra' in props, true)
	stopValue()
	stopNames()

	const defaults = { hint: 'default', count: 0 }
	const view = resolveProps(props, defaults) as Record<string, unknown>
	assert.equal(isReactiveProps(view), true)
	assert.equal(view.hint, 'default')
	source.update({ label: 'b', hint: 'custom' })
	assert.equal(view.hint, 'custom')
	source.update({ label: 'b', hint: undefined })
	assert.equal(view.hint, 'default')
	assert.deepEqual(Object.keys(view), ['hint', 'count', 'label'])
	assert.throws(() => {
		view.hint = 'x'
	}, /read-only/)

	// Plain props are copied as before: SSR and a root hydrate keep their behaviour.
	const plain = resolveProps({ label: 'x', hint: undefined }, defaults)
	assert.equal(isReactiveProps(plain), false)
	assert.deepEqual(plain, { hint: 'default', count: 0, label: 'x' })
})

test('the snippets of a props view follow a snippet that appears or disappears, and keep their identity', async () => {
	const { withChannels } = (await import(runtimeUrl('src/app/runtime/channels.js'))) as typeof channels_tsTypes
	const { snippet } = (await import(runtimeUrl('src/app/runtime/snippets.js'))) as typeof snippets_tsTypes
	const { useSnippets } = (await import(runtimeUrl('src/app/composables/useSnippets.js'))) as typeof useSnippets_tsTypes
	const tag = (footer: boolean): Record<string, unknown> => withChannels({ label: 'a' }, undefined, { default: snippet(() => 'd'), footer: footer ? snippet(() => 'f') : undefined })
	const source = reactiveProps(tag(false))
	// Through the defaults view too, as a compiled child with defineProps defaults reads them.
	const snippets = useSnippets<{ default: []; footer?: [] }>(resolveProps(source.props, { hint: 'x' }))
	const first = snippets.default
	assert.ok(first)
	assert.equal(snippets.footer, undefined)
	assert.equal('footer' in snippets, false)
	assert.deepEqual(Object.keys(snippets), ['default'])
	assert.throws(() => {
		;(snippets as Record<string, unknown>).footer = first
	}, /read-only/)

	const reads: boolean[] = []
	const keys: string[][] = []
	const stopRead = effect(() => {
		reads.push(snippets.footer !== undefined)
	})
	const stopKeys = effect(() => {
		keys.push(Object.keys(snippets))
	})
	source.update(tag(false))
	assert.deepEqual(reads, [false], 'a snippet still absent notifies nobody')
	source.update(tag(true))
	assert.deepEqual(reads, [false, true])
	assert.deepEqual(keys, [['default'], ['default', 'footer']])
	const footer = snippets.footer
	source.update(tag(true))
	assert.equal(snippets.footer, footer, 'a snippet still passed keeps the value the child has')
	assert.equal(snippets.default, first)
	assert.deepEqual(reads, [false, true])
	source.update(tag(false))
	assert.deepEqual(reads, [false, true, false])
	assert.equal('footer' in snippets, false)
	stopRead()
	stopKeys()

	// Plain props (SSR, a root hydrate) keep a frozen object.
	const plain = useSnippets<{ default: []; footer?: [] }>(tag(true))
	assert.ok(Object.isFrozen(plain))
	assert.deepEqual(Object.keys(plain), ['default', 'footer'])
	assert.deepEqual(Object.keys(useSnippets<{ default: []; footer?: [] }>(tag(false))), ['default'])
})

test('DevTools shows new props and HMR keeps a child reactive to its parent', async () => {
	const parent = `<script lang="ts">
import type { Signal } from "@meekojs/meeko";
import * as Row from "./Row.meeko";
const props = defineProps<{ label: Signal<string> }>();
const label = props.label;
</script>
<template><div><Row bind:label="label.value" /></div></template>`
	const { modules, directory, cleanup } = await load({ Leaf: leaf, Row: row, Parent: parent }, true)
	const window = new Window()
	const names = ['window', 'Node'] as const
	const previous = names.map((name) => ({ name, value: Reflect.get(globalThis, name), present: Reflect.has(globalThis, name) }))
	Reflect.set(globalThis, 'window', window)
	Reflect.set(globalThis, 'Node', window.Node)
	try {
		const leafId = modules.Leaf!.__hotId!
		enableHotModule(leafId)
		const label = signal('uno')
		const root = window.document.createElement('main')
		window.document.body.appendChild(root)
		root.innerHTML = modules.Parent!.renderToString({ label })
		const release = modules.Parent!.hydrate(root as unknown as Element, { label })
		const hook = Reflect.get(window, '__MEEKO_DEVTOOLS__') as DevtoolsHook
		const rowProps = (): unknown => hook.snapshot().instances.find((instance) => instance.name === 'Row')?.props
		assert.equal(JSON.stringify(rowProps()), JSON.stringify({ label: 'uno' }))
		let notices = 0
		const unsubscribe = hook.subscribe(() => {
			notices++
		})
		const button = root.querySelector('.row') as unknown as HTMLButtonElement
		button.click()
		const before = notices
		label.value = 'dos'
		assert.ok(notices > before, 'a prop change notifies the panel')
		assert.equal(JSON.stringify(rowProps()), JSON.stringify({ label: 'dos' }))
		same(root.querySelector('.row'), button, 'the .row element')
		assert.equal(button.textContent, 'dos:1')
		unsubscribe()

		// A hot replacement of the grandchild keeps reading the props its parent updates.
		const edited = await loadModule(directory, 'Leaf', 'LeafEdited', leaf.replace(`class="leaf"`, `class="leaf edited"`), true)
		assert.equal(edited.__hotId, leafId)
		replaceHotModule(leafId, edited)
		assert.equal(text(root, '.leaf.edited'), 'dos')
		label.value = 'tres'
		assert.equal(text(root, '.leaf.edited'), 'tres')
		assert.equal(button.textContent, 'tres:1')
		release()
	} finally {
		for (const item of previous) {
			if (item.present) Reflect.set(globalThis, item.name, item.value)
			else Reflect.deleteProperty(globalThis, item.name)
		}
		window.happyDOM.abort()
		await cleanup()
	}
})
