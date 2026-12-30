import type { TextDocumentEdit, TextEdit } from 'vscode-languageserver/node'

import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TextDocument } from 'vscode-languageserver-textdocument'

import type { LanguageProject } from './language-server-workspace.ts'

import { compileWithAutoImports } from '../src/autoimports/transform.ts'
import { compile } from '../src/compiler.ts'
import { componentDiagnostics } from '../src/language-server/diagnostics.ts'
import { extractComponentActions } from '../src/language-server/extract-component.ts'
import { stripMarkers } from './helpers/markers.ts'
import { languageProject, locateOnDisk } from './language-server-workspace.ts'

const capabilities = { createFiles: true, disabledActions: true }

interface RuntimeModule {
	renderWithState(props: object): { html: string; state: Record<string, unknown> }
	hydrate(root: Element, props: object, state: Record<string, unknown>): () => void
}

interface Extraction {
	/** The tag that replaces the selection, with its spaces collapsed. */
	readonly tag: string
	readonly parent: string
	readonly child: string
	readonly file: string
}

/** The template of a component, or its whole text if it has other sections. */
const sfc = (text: string): string => (text.includes('<template') ? text : `<template>\n${text}\n</template>\n`)

describe('language server: extract to a component', () => {
	let workspace: LanguageProject

	before(async () => {
		workspace = await languageProject('lsp-extract-', {
			'app/components/Card.meeko': '<script lang="ts">\nconst snippets = defineSnippets<{ default?: [] }>()\n</script>\n<template><section><render snippet="snippets.default" /></section></template>\n',
			'app/components/Field.meeko': '<script lang="ts">\nconst value = defineModel<string>()\nconst emit = defineEmits<{ pick: [id: string, index: number] }>()\n</script>\n<template><input model="value" on:change="() => emit(\'pick\', value.value, 0)" /></template>\n',
			'app/components/Rows.meeko': '<script lang="ts">\nexport interface Props {\n\titems: { id: string; label: string }[]\n}\nconst props = defineProps<Props>()\nconst snippets = defineSnippets<{ row: [item: { id: string; label: string }] }>()\n</script>\n<template><ul><li each:of="props.items" each:as="item" each:key="item.id"><render snippet="snippets.row" args="item" /></li></ul></template>\n',
			'app/pages/_parts/Local.meeko': '<template><i>local</i></template>\n',
			'app/utils/format.ts': 'export function formatPrice(value: number): string {\n\treturn value.toFixed(2)\n}\n',
			'shared/secret.ts': 'interface Secret { a: string }\nexport const secret = (): Secret => ({ a: "" })\n',
			'shared/order.ts': 'export interface Order {\n\tid: string\n\ttotal: number\n}\nexport const loadOrder = (): Order => ({ id: "a", total: 1 })\n',
		})
	})

	after(async () => {
		await workspace?.dispose()
	})

	/** The action for the text between `[[` and `]]`. */
	async function request(marked: string, name = 'app/pages/index.meeko', allowed: object = capabilities) {
		const text = sfc(marked)
		const start = text.indexOf('[[')
		const end = text.indexOf(']]') - 2
		const source = text.replace('[[', '').replace(']]', '')
		const context = await workspace.open(name, source)
		const range = { start: context.document.positionAt(start), end: context.document.positionAt(end) }
		return { context, actions: extractComponentActions(context, range, allowed) }
	}

	/** Applies the action and checks that both files compile and have no diagnostics. */
	async function extract(marked: string, name = 'app/pages/index.meeko'): Promise<Extraction> {
		const { context, actions } = await request(marked, name)
		const [action] = actions
		assert.ok(action?.edit?.documentChanges, action?.disabled?.reason ?? 'Not offered')
		const [create, childEdit, parentEdit] = action.edit.documentChanges as [{ uri: string }, TextDocumentEdit, TextDocumentEdit]
		const child = (childEdit.edits[0] as TextEdit).newText
		const parent = TextDocument.applyEdits(context.document, parentEdit.edits as never)
		const file = fileURLToPath(create.uri)
		await mkdir(dirname(file), { recursive: true })
		await writeFile(file, child)
		const filename = workspace.file(name)
		await mkdir(dirname(filename), { recursive: true })
		await writeFile(filename, parent)
		try {
			workspace.project.filesChanged([file, filename])
			await workspace.project.ready()
			for (const [path, text] of [
				[file, child],
				[filename, parent],
			] as const) {
				workspace.project.setDocument(path, text)
				const document = TextDocument.create(`file://${path}`, 'meeko', 1, text)
				const found = await componentDiagnostics(workspace.project, document, path, locateOnDisk)
				assert.deepEqual(
					found.map((item) => `${item.code}: ${typeof item.message === 'string' ? item.message : ''}`),
					[],
					`${path}\n${child}\n${parent}`,
				)
				for (const target of ['client', 'server'] as const) await compileWithAutoImports(text, path, {}, target, workspace.project.autoImports())
			}
		} finally {
			await unlink(file)
			await unlink(filename)
			workspace.project.filesChanged([file, filename])
		}
		const tag = /<NewComponent[^]*?\/>/.exec(parent)![0].replace(/\s+/g, ' ')
		return { tag, parent, child, file }
	}

	const cases: ReadonlyArray<{ name: string; file?: string; source: string; tag: string; child: readonly (RegExp | string)[]; not?: RegExp }> = [
		{
			name: 'markup without references needs no script',
			source: '<main>\n\t[[<p>Hello</p>]]\n</main>',
			tag: '<NewComponent />',
			child: ['<template>\n\t<p>Hello</p>\n</template>\n'],
			not: /script/,
		},
		{
			name: 'signals that are read go as their value',
			source: `<script lang="ts">
const count = signal(1)
const double = computed(() => count.value * 2)
</script>
<template><main>[[<p bind:title="String(count.value)">{count.value} {double.value}</p>]]</main></template>`,
			tag: '<NewComponent bind:count="count.value" bind:double="double.value" />',
			child: ['count: number', 'double: number', '{props.count} {props.double}', 'bind:title="String(props.count)"'],
		},
		{
			name: 'signals that are written or bound with `model` are shared',
			source: `<script lang="ts">
const name = signal('')
const open = signal(false)
</script>
<template><main>[[<input model="name" /><button on:click="() => (open.value = !open.value)">{open.value}</button>]]</main></template>`,
			tag: '<NewComponent model:name="name" model:open="open" />',
			child: ["const name = defineModel<string>('name')", "const open = defineModel<boolean>('open')", 'model="name"', 'open.value = !open.value'],
			not: /defineProps/,
		},
		{
			name: 'a signal passed whole stays a signal',
			source: `<script lang="ts">
const count = signal(1)
const show = (value: ReadonlySignal<number>) => String(value.value)
import type { ReadonlySignal } from '@meekojs/meeko'
</script>
<template><main>[[<b>{show(count)}</b>]]</main></template>`,
			tag: '<NewComponent bind:show="show" bind:count="count" />',
			child: ['count: Signal<number>', /import type \{[^}]*Signal[^}]*\} from '@meekojs\/meeko'/, '{props.show(props.count)}'],
		},
		{
			name: 'the item and the index of an outer list, with a type of the script',
			source: `<script lang="ts">
interface Tag { label: string }
interface Todo { id: string; title: string; tags: Tag[] }
const todos = signal<Todo[]>([])
</script>
<template><ul><li each:of="todos.value" each:as="todo" each:index="position" each:key="todo.id">[[<b>{position + 1}. {todo.title}</b><i each:of="todo.tags" each:as="tag" each:key="tag.label">{tag.label}</i>]]</li></ul></template>`,
			tag: '<NewComponent bind:position="position" bind:todo="todo" />',
			child: ['interface Tag { label: string }', 'interface Todo {', 'todo: Todo', 'position: number', '{props.position + 1}. {props.todo.title}', 'each:of="props.todo.tags"', '{tag.label}'],
		},
		{
			name: 'the parameters of a snippet',
			source: `<script lang="ts">
const rows = [{ id: 'a', label: 'A' }]
</script>
<template><Rows bind:items="rows"><snippet name="row" params="item">[[<b>{item.label}</b>]]</snippet></Rows></template>`,
			tag: '<NewComponent bind:item="item" />',
			child: ['{props.item.label}'],
		},
		{
			name: 'handlers go as events',
			source: `<script lang="ts">
const last = signal('')
const id = 'a'
function handleSave(event: MouseEvent) { last.value = event.type }
function remove(key: string, index: number) { last.value = key + index }
function close() { last.value = '' }
</script>
<template><main><p>{last.value}</p>[[<button on:click="handleSave">Save</button><button on:click="() => remove(id, 2)">x</button><button on:click=close>Close</button><Field model="last" on:pick="remove" />]]</main></template>`,
			tag: '<NewComponent bind:id="id" model:last="last" on:save="handleSave" on:remove="remove" on:close="close" />',
			child: ['save: [event: MouseEvent]', 'remove: [key: string, index: number]', 'close: []', `on:click="(event) => emit('save', event)"`, `on:click="() => emit('remove', props.id, 2)"`, `on:click="() => emit('close')"`, `on:pick="(key, index) => emit('remove', key, index)"`],
		},
		{
			name: 'a function whose result is read goes as a prop',
			source: `<script lang="ts">
const label = (id: string) => id.toUpperCase()
</script>
<template><main>[[<p>{label('a')} {formatPrice(2)}</p>]]</main></template>`,
			tag: '<NewComponent bind:label="label" />',
			child: ['label: (id: string) => string', "{props.label('a')} {formatPrice(2)}"],
			not: /import/,
		},
		{
			name: 'props and events of the component',
			source: `<script lang="ts">
export interface Props { user: { name: string }; size?: 'sm' | 'md' }
const props = defineProps<Props>()
const emit = defineEmits<{ select: [name: string]; close: [] }>()
</script>
<template><main>[[<button bind:data-size="props.size" on:click="() => emit('select', props.user.name)">{props.user.name}</button><button on:click="() => emit('close')">x</button>]]</main></template>`,
			tag: `<NewComponent bind:size="props.size" bind:user="props.user" on:select="(...args) => emit('select', ...args)" on:close="() => emit('close')" />`,
			child: ["size: 'sm' | 'md' | undefined", 'user: {', 'select: [name: string]', 'close: []', "emit('select', props.user.name)"],
		},
		{
			name: 'explicit imports move with their path',
			source: `<script lang="ts">
import { loadOrder, type Order } from '../../shared/order'
import * as Local from './_parts/Local.meeko'
const order: Order = loadOrder()
</script>
<template><main>[[<p><Local /> {order.total} {loadOrder().id}</p>]]</main></template>`,
			tag: '<NewComponent bind:order="order" />',
			child: ["import * as Local from '../pages/_parts/Local.meeko'", "from '../../shared/order'", 'order: Order'],
		},
		{
			name: 'a type narrowed by a condition around it',
			source: `<script lang="ts">
const user = signal<{ name: string; address?: { city: string } } | null>(null)
</script>
<template><main><section if="user.value">[[<p>{user.value.name}</p>]]</section></main></template>`,
			tag: '<NewComponent bind:user="user.value" />',
			child: ['name: string', '{props.user.name}'],
			not: /\| null/,
		},
		{
			name: 'a condition inside it keeps its type',
			source: `<script lang="ts">
const user = signal<{ name: string } | null>(null)
</script>
<template><main>[[<p if="user.value">{user.value.name}</p><p else>Nobody</p>]]</main></template>`,
			tag: '<NewComponent bind:user="user.value" />',
			child: ['| null', 'if="props.user"', '{props.user.name}'],
		},
		{
			name: 'one branch of a chain leaves its condition in the tag',
			source: `<script lang="ts">
const user = signal<{ name: string } | null>(null)
</script>
<template><main>[[<p if="user.value">{user.value.name}</p>]]<p else>Nobody</p></main></template>`,
			tag: '<NewComponent if="user.value" bind:user="user.value" />',
			child: ['<p>{props.user.name}</p>'],
			not: /if=/,
		},
		{
			name: 'the content of a grouped branch',
			source: `<script lang="ts">
const ready = signal(false)
</script>
<template>
	<main><p if="ready.value">Ready</p>[[<template else><b>One</b><i>Two</i></template>]]</main></template>`,
			tag: '<NewComponent else />',
			child: ['<template>\n\t<b>One</b><i>Two</i>\n</template>'],
		},
		{
			name: 'only the scoped rules that style it',
			source: `<script lang="ts">
const active = signal(false)
</script>
<template><main class="page"><h1>Title</h1>[[<p class="note" bind:class="{ active: active.value }">Note</p>]]</main></template>
<style scoped>
.page .note { color: red; animation: fade 1s }
main { margin: 0 }
@media (width > 10px) { .active { color: blue } h1 { color: green } }
@keyframes fade { from { opacity: 0 } }
@keyframes other { from { opacity: 1 } }
</style>`,
			tag: '<NewComponent bind:active="active.value" />',
			child: ['<style scoped>', '.page .note', '@media (width > 10px)', '.active', '@keyframes fade'],
			not: /h1|margin|other/,
		},
		{
			name: 'cells of a table and names that the markup declares',
			source: `<script lang="ts">
const props = 'outer'
const rows = signal(['a'])
</script>
<template><table><tbody>[[<tr each:of="rows.value" each:as="row" each:key="row"><td>{row} {[1].map((props) => props + 1)}</td></tr>]]</tbody></table><p>{props}</p></template>`,
			tag: '<NewComponent bind:rows="rows.value" />',
			child: ['const props2 = defineProps<Props>()', 'each:of="props2.rows"', '(props) => props + 1'],
		},
		{
			name: 'an expression in several lines of a file with `\\r\\n`',
			source: `<script lang="ts">
const low = 1
const high = 2
</script>
<template><main>[[<p
	if="low > 0
		&& high > 1">a</p>]]</main></template>`.replaceAll('\n', '\r\n'),
			tag: '<NewComponent bind:low="low" bind:high="high" />',
			child: ['if="props.low > 0\r\n', '&& props.high > 1"'],
		},
		{
			name: 'the key of a list of components',
			source: `<script lang="ts">
const prefix = 'a'
const names = ['b']
</script>
<template><main>[[<Rows each:of="names" each:as="name" each:key="prefix + name" bind:items="[{ id: name, label: name }]"><snippet name="row" params="item">{item.label}</snippet></Rows>]]</main></template>`,
			tag: '<NewComponent bind:names="names" bind:prefix="prefix" />',
			child: ['each:key="props.prefix + name"'],
		},
		{
			name: 'a type parameter of the component goes as its constraint',
			file: 'app/components/List.meeko',
			source: `<script lang="ts" generic="T extends { id: string }">
const props = defineProps<{ items: T[] }>()
</script>
<template><ul>[[<li each:of="props.items" each:as="item" each:key="item.id">{item.id}</li>]]</ul></template>`,
			tag: '<NewComponent bind:items="props.items" />',
			child: ['items: { id: string; }[]'],
		},
		{
			name: 'a prop with a reserved name, a shorthand and both quotes',
			source: `<script lang="ts">
const model = 'text'
const pick = (options: { model: string }) => options.model
</script>
<template><main>[[<p bind:title='pick({ model })'>x</p>]]</main></template>`,
			tag: '<NewComponent bind:pick="pick" bind:value="model" />',
			child: ["bind:title='props.pick({ model: props.value })'"],
		},
		{
			name: 'a constant is a `string`, unless the markup needs its literal type',
			source: `<script lang="ts">
const title = 'Boxes'
const size = 'sm'
const icon = '<b>x</b>'
const tone = 'info'
const tones = { info: 'blue', error: 'red' }
const first = 0
const names = ['a']
const scale = (value: 'sm' | 'md') => value.length
</script>
<template><main>[[<p html="icon"></p><p>{title} {size} {scale(size)} {tones[tone]} {names[first]}</p>]]</main></template>`,
			tag: '<NewComponent bind:icon="icon" bind:title="title" bind:size="size" bind:scale="scale" bind:tones="tones" bind:tone="tone" bind:names="names" bind:first="first" />',
			child: ['title: string', /size: ["']sm["']/, /icon: ["']<b>x<\/b>["']/, /tone: ["']info["']/, 'first: number'],
		},
	]

	for (const { name, file, source, tag, child, not } of cases) {
		test(name, { timeout: 120_000 }, async () => {
			const result = await extract(source, file)
			assert.equal(result.tag, tag, result.child)
			for (const expected of child) assert.ok(typeof expected === 'string' ? result.child.includes(expected) : expected.test(result.child), `${String(expected)} in\n${result.child}`)
			if (not) assert.doesNotMatch(result.child, not)
		})
	}

	const rejected: ReadonlyArray<{ name: string; source: string; reason: RegExp }> = [
		{ name: 'part of a chain', source: '<p if="1 > 0">a</p>[[<p else-if="2 > 1">b</p><p else>c</p>]]', reason: /cadena `if`/ },
		{ name: 'a `ref:`', source: '<script lang="ts">\nconst box = useElementRef("box")\n</script>\n<template><main>[[<p ref:box>a</p>]]{box.value?.tagName}</main></template>', reason: /`ref:box`/ },
		{ name: 'a `let` that changes', source: '<script lang="ts">\nlet total = 0\nconst add = () => { total++ }\n</script>\n<template><main on:click="add">[[<p>{total}</p>]]</main></template>', reason: /`total`/ },
		{ name: 'a type that its module does not export', source: '<script lang="ts">\nimport { secret } from "../../shared/secret"\nconst value = secret()\n</script>\n<template><main>[[<p>{value.a}</p>]]</main></template>', reason: /`value`/ },
		{
			name: 'a name that the types do not follow',
			source: `<script lang="ts">\nconst snippets = defineSnippets<{ row: [name: string] }>()\nconst prefix = 'a'\n</script>\n<template><main>[[<section><render snippet="snippets.row" args="'b'" bind:title="prefix" /></section>]]</main></template>`,
			reason: /seguir el uso de `prefix`/,
		},
		{ name: 'an expression with entities', source: '<script lang="ts">\nconst max = 2\nconst n = 1\n</script>\n<template><main>[[<p if="n &lt; max">x</p>]]</main></template>', reason: /`if` tiene entidades/ },
		{ name: 'the options of a `<select model>`', source: '<script lang="ts">\nconst size = signal("b")\n</script>\n<template><select model="size"><optgroup label="x">[[<option value="b">B</option>]]</optgroup></select></template>', reason: /`<select>`/ },
		{ name: 'a style that does not parse', source: '<template><main>[[<p class="a">a</p>]]</main></template>\n<style scoped>\n.a { color: red;\n</style>', reason: /CSS/ },
		{ name: 'a global rule that ties with a scoped one', source: '<template><main class="box">[[<p class="a">a</p>]]</main></template>\n<style scoped>\n:global(.box .a) { color: red }\n.a { color: blue }\n</style>', reason: /otro orden/ },
		{ name: 'a nested rule of a global one', source: '<template><main>[[<p class="a b">a</p>]]</main></template>\n<style scoped>\n:global(.a) { &.b { color: red } }\n.a { color: blue }\n</style>', reason: /otro orden/ },
		{ name: 'a layer that would come before the others', source: '<template><main>[[<p class="a">a</p>]]</main></template>\n<style scoped>\n@layer base, theme;\n@layer theme { .a { color: blue } }\n</style>', reason: /otro orden/ },
		{ name: 'all the props', source: '<script lang="ts">\nconst props = defineProps<{ a: string }>()\n</script>\n<template><main>[[<p>{JSON.stringify(props)}</p>]]</main></template>', reason: /`props`/ },
		{ name: 'a snippet of the parent', source: '<Card>[[<snippet name="default"><p>a</p></snippet>]]</Card>', reason: /`<snippet>`/ },
		{ name: 'the inside of a `<pre>`', source: '<pre>[[<b>a</b>]]\n</pre>', reason: /`<pre>`/ },
		{ name: 'the inside of an `<svg>`', source: '<svg viewBox="0 0 1 1">[[<path d="M0 0" />]]</svg>', reason: /`<path>`/ },
	]

	for (const { name, source, reason } of rejected) {
		test(`disabled, with the reason: ${name}`, { timeout: 120_000 }, async () => {
			const { actions } = await request(source)
			assert.equal(actions.length, 1)
			assert.equal(actions[0]!.edit, undefined)
			assert.match(actions[0]!.disabled!.reason, reason)
		})
	}

	test('without `app/`, next to the other components and with its import', { timeout: 120_000 }, async () => {
		const engine = await languageProject('lsp-extract-engine-', { 'src/components/Other.meeko': '<template><p>o</p></template>\n' })
		try {
			const context = await engine.open('src/Page.meeko', '<template>\n\t<main><p>a</p></main>\n</template>\n')
			const [action] = extractComponentActions(context, { start: context.at('<p>'), end: context.at('</main>') }, capabilities)
			const [create, , parentEdit] = action!.edit!.documentChanges as [{ uri: string }, TextDocumentEdit, TextDocumentEdit]
			assert.equal(fileURLToPath(create.uri), engine.file('src/components/NewComponent.meeko'))
			assert.equal(TextDocument.applyEdits(context.document, parentEdit.edits as never), '<script lang="ts">\nimport * as NewComponent from "./components/NewComponent.meeko";\n</script>\n\n<template>\n\t<main><NewComponent /></main>\n</template>\n')
		} finally {
			await engine.dispose()
		}
	})

	test('the page renders the same and answers the same clicks', { timeout: 120_000 }, async () => {
		const marked = `<script lang="ts">
import { computed, signal } from '@meekojs/meeko'
const items = signal([{ id: 'a', done: false }, { id: 'b', done: true }])
const filter = signal('all')
const visible = computed(() => items.value.filter((item) => filter.value === 'all' || item.done))
const toggle = (id: string) => { items.value = items.value.map((item) => (item.id === id ? { ...item, done: !item.done } : item)) }
</script>
<template><main><h1>{visible.value.length} of {items.value.length}</h1> [[<ul><li each:of="visible.value" each:as="item" each:key="item.id" bind:class="{ done: item.done }" on:click="() => toggle(item.id)">{item.id}</li></ul>
<button on:click="() => (filter.value = filter.value === 'all' ? 'done' : 'all')">{filter.value}</button>]] <i if="filter.value === 'all'">all</i></main></template>`
		const { parent, child } = await extract(marked)
		const directory = join(workspace.root, 'runtime')
		await mkdir(directory, { recursive: true })
		const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
		const load = async (name: string, source: string): Promise<RuntimeModule> => {
			const code = compile(source, join(directory, `${name}.meeko`))
				.code.replace('from "@meekojs/meeko/internal"', `from ${runtime('src/internal.ts')}`)
				.replaceAll(/from ["']@meekojs\/meeko["']/g, `from ${runtime('src/index.ts')}`)
				.replace(/from ["']\.\/NewComponent\.meeko["']/, 'from "./NewComponent.ts"')
			await writeFile(join(directory, `${name}.ts`), code)
			return (await import(pathToFileURL(join(directory, `${name}.ts`)).href)) as RuntimeModule
		}
		await load('NewComponent', child)
		const pages = [await load('Original', marked.replace('[[', '').replace(']]', '')), await load('Extracted', parent.replace('<script lang="ts">', "$&\nimport * as NewComponent from './NewComponent.meeko'"))]
		const states = pages.map((page) => {
			const window = new Window({ url: 'https://meeko.test/' })
			const root = window.document.createElement('div')
			window.document.body.appendChild(root)
			const rendered = page.renderWithState({})
			root.innerHTML = rendered.html
			const html = (): string => stripMarkers(root.innerHTML).replace(/ data-meeko="\d+"/g, '')
			const seen = [html()]
			const release = page.hydrate(root as unknown as Element, {}, rendered.state)
			for (const selector of ['li', 'button', 'li', 'button']) {
				;(root.querySelector(selector) as unknown as HTMLElement).click()
				seen.push(html())
			}
			release()
			window.close()
			return seen
		})
		assert.deepEqual(states[1], states[0])
		for (const [index, html] of states[0]!.slice(1).entries()) assert.notEqual(html, states[0]![index], 'every click changes the page')
	})

	test('not offered for a partial selection, text alone, or a client that cannot show it', { timeout: 120_000 }, async () => {
		for (const source of ['<p>[[Hel]]lo</p>', '<p>[[Hello]]</p>', '[[<p>a]]</p>', '<p>a[[]]</p>']) assert.deepEqual((await request(source)).actions, [], source)
		assert.deepEqual((await request('[[<p>a</p>]]', undefined, { disabledActions: true })).actions, [])
		assert.deepEqual((await request('<pre>[[<b>a</b>]]</pre>', undefined, { createFiles: true })).actions, [])
	})
})
