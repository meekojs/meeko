import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { HydrationMismatchError } from '../src/app/runtime/hydration-errors.ts'
import { bindFor, keyToken, renderFor } from '../src/app/runtime/renderer.ts'
import { compile } from '../src/compiler.ts'
import { createRoot, effect, signal } from '../src/core/reactivity.ts'

interface Compiled<P extends object> {
	renderToString(props: P): string
	hydrate(root: Element, props: P): () => void
}

/** Compiles `source` against the runtime of `src/` and imports it. */
async function load<P extends object>(source: string, name: string): Promise<{ component: Compiled<P>; code: string; cleanup: () => Promise<void> }> {
	// Inside the package, so the component and this test share the runtime modules.
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(join(parent, 'list-hydration-test-'))
	const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
	const code = compile(source, join(directory, `${name}.meeko`))
		.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
		.replace(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
	await writeFile(join(directory, `${name}.ts`), code)
	const component = (await import(pathToFileURL(join(directory, `${name}.ts`)).href)) as Compiled<P>
	return { component, code, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

const rows = `<script lang="ts">
import { signal } from "@meekojs/meeko";
type Row = { id: number; label: string };
const items = signal<Row[]>([{ id: 1, label: "uno" }, { id: 2, label: "" }, { id: 3, label: "tres <b>&" }]);
const total = signal(0);
const version = signal(0);
const label = (row: Row): string => { version.value; (globalThis as { __labelRuns?: number }).__labelRuns = ((globalThis as { __labelRuns?: number }).__labelRuns ?? 0) + 1; return row.label };
function rotate(): void { items.value = [items.value.at(-1)!, ...items.value.slice(0, -1)] }
function rename(): void { items.value = items.value.map((row) => ({ ...row, label: row.label ? row.label.toUpperCase() : "dos" })) }
function clear(): void { items.value = items.value.map((row) => ({ ...row, label: "" })) }
function drop(): void { items.value = items.value.slice(1) }
function bump(): void { total.value++ }
function touch(): void { version.value++ }
</script>
<template>
	<ul>
		<li each:of="items.value" each:as="row" each:key="row.id" bind:data-id="row.id">{label(row)}</li>
	</ul>
	<p>Total: {total.value} filas</p>
	<p>{total.value} de {items.value.length}</p>
	<pre>{items.value.length}</pre>
	<button id="rotate" on:click="rotate">r</button>
	<button id="rename" on:click="rename">n</button>
	<button id="clear" on:click="clear">c</button>
	<button id="drop" on:click="drop">d</button>
	<button id="bump" on:click="bump">b</button>
	<button id="touch" on:click="touch">t</button>
</template>`

test('an element whose only content is a text with one expression has no text markers', async () => {
	const { component, cleanup } = await load<Record<string, never>>(rows, 'Rows')
	try {
		const html = component.renderToString({})
		assert.match(html, /<li data-id="1" data-meeko="\d+">uno<\/li>/)
		assert.match(html, /<li data-id="2" data-meeko="\d+"><\/li>/)
		assert.match(html, /<li data-id="3" data-meeko="\d+">tres &lt;b&gt;&amp;<\/li>/)
		assert.match(html, /<p data-meeko="\d+">Total: 0 filas<\/p>/)
		// Two expressions keep a binding each, with markers; so does the text of a <pre>.
		assert.match(html, /<p><!--mt\d+-->0<!--\/m--> de <!--mt\d+-->3<!--\/m--><\/p>/)
		assert.match(html, /<pre><!--mt\d+-->3<!--\/m--><\/pre>/)
	} finally {
		await cleanup()
	}
})

test('a list of whole texts hydrates, updates, reorders and releases without replacing nodes', async () => {
	const { component, cleanup } = await load<Record<string, never>>(rows, 'Rows')
	const window = new Window()
	try {
		const root = window.document.createElement('main')
		root.innerHTML = component.renderToString({})
		const items = (): Element[] => [...root.querySelectorAll('li')] as unknown as Element[]
		const texts = (): string[] => items().map((item) => item.textContent ?? '')
		const click = (id: string): void => (root.querySelector(`#${id}`) as unknown as HTMLButtonElement).click()
		const [first, second, third] = items()
		const firstText = first!.firstChild
		const release = component.hydrate(root as unknown as Element, {})
		// Hydration reuses every node.
		assert.deepEqual(items(), [first, second, third])
		assert.equal(first!.firstChild, firstText)
		assert.deepEqual(texts(), ['uno', '', 'tres <b>&'])

		click('rotate')
		assert.deepEqual(items(), [third, first, second])
		assert.deepEqual(
			items().map((item) => item.getAttribute('data-id')),
			['3', '1', '2'],
		)

		// A changed text writes the same text node; an empty element gets one.
		click('rename')
		assert.deepEqual(texts(), ['TRES <B>&', 'UNO', 'dos'])
		assert.equal(first!.firstChild, firstText)
		assert.equal(second!.childNodes.length, 1)
		click('clear')
		assert.deepEqual(texts(), ['', '', ''])
		click('rename')
		assert.deepEqual(texts(), ['dos', 'dos', 'dos'])

		// A static text around the expression stays in the same text node.
		const total = [...root.querySelectorAll('p')][0]!
		const totalText = total.firstChild
		click('bump')
		assert.equal(total.textContent, 'Total: 1 filas')
		assert.equal(total.firstChild, totalText)
		assert.equal([...root.querySelectorAll('p')][1]!.textContent, '1 de 3')

		// A removed row stops: its node leaves and its binding no longer runs.
		const runs = (): number => (globalThis as { __labelRuns?: number }).__labelRuns ?? 0
		click('drop')
		assert.deepEqual(items(), [first, second])
		const before = runs()
		click('touch')
		assert.equal(runs(), before + 2)
		release()
		click('rename')
		assert.deepEqual(texts(), ['dos', 'dos'])
	} finally {
		await window.happyDOM.close()
		await cleanup()
	}
})

test('a whole text that differs from SSR reports the expected and the found text', async () => {
	const source = `<script lang="ts">\nconst props = defineProps<{ items: string[] }>();\n</script>\n<template><ol><li each:of="props.items" each:as="item" each:key="item">Item {item}</li></ol></template>\n`
	const { component, cleanup } = await load<{ items: string[] }>(source, 'Items')
	const window = new Window()
	try {
		const root = window.document.createElement('main')
		root.innerHTML = component.renderToString({ items: ['a'] })
		root.querySelector('li')!.textContent = 'Item b'
		assert.throws(
			() => component.hydrate(root as unknown as Element, { items: ['a'] }),
			(error: unknown) => error instanceof HydrationMismatchError && error.expected === 'text "Item a"' && error.found === 'text "Item b"' && /^Hydration mismatch in Items\.meeko:\d+:\d+ \(text \d+\)$/.test(error.message),
		)
	} finally {
		await window.happyDOM.close()
		await cleanup()
	}
})

const decorated = `<script lang="ts">
import { onMounted, signal, useElementRef } from "@meekojs/meeko";
const label = signal("Guardar");
const total = signal(0);
const note = signal("");
const btn = useElementRef("btn");
// A library that decorates the button when it mounts, as a ripple or an icon does.
onMounted(() => { btn.value!.appendChild(btn.value!.ownerDocument.createElement("i")) });
(globalThis as { __decorated?: unknown }).__decorated = { label, total, note };
</script>
<template><button ref:btn>{label.value}</button><p>Total: {total.value}</p><span>{note.value}</span></template>`

type Decorated = { label: { value: string }; total: { value: number }; note: { value: string } }

test('a whole text writes only its own text node and keeps the nodes other code adds', async () => {
	const { component, cleanup } = await load<Record<string, never>>(decorated, 'Decorated')
	const window = new Window()
	try {
		const root = window.document.createElement('main')
		root.innerHTML = component.renderToString({})
		const [button, total, note] = [root.querySelector('button')!, root.querySelector('p')!, root.querySelector('span')!]
		// Nodes that are not text, added before hydration (a browser extension), are no mismatch.
		total.insertBefore(window.document.createElement('b'), total.firstChild)
		note.appendChild(window.document.createElement('u'))
		const totalText = total.lastChild
		const release = component.hydrate(root as unknown as Element, {})
		const state = (globalThis as { __decorated?: Decorated }).__decorated!
		assert.equal(button.innerHTML, 'Guardar<i></i>')

		state.label.value = 'Guardado'
		assert.equal(button.innerHTML, 'Guardado<i></i>')
		state.label.value = ''
		assert.equal(button.innerHTML, '<i></i>')
		state.label.value = 'Otra vez'
		assert.equal(button.innerHTML, 'Otra vez<i></i>')

		// The static text and the expression share one node, the one the SSR wrote.
		state.total.value = 5
		assert.equal(total.innerHTML, '<b></b>Total: 5')
		assert.equal(total.lastChild, totalText)

		// An empty SSR text gets its own node, after the foreign one.
		state.note.value = 'nota'
		assert.equal(note.innerHTML, '<u></u>nota')
		note.insertBefore(window.document.createElement('s'), note.firstChild)
		state.note.value = 'otra'
		assert.equal(note.innerHTML, '<s></s><u></u>otra')
		release()
	} finally {
		delete (globalThis as { __decorated?: unknown }).__decorated
		await window.happyDOM.close()
		await cleanup()
	}
})

test('a whole text beside a foreign node still reports a different text', async () => {
	const { component, cleanup } = await load<Record<string, never>>(decorated, 'Decorated')
	const window = new Window()
	try {
		const root = window.document.createElement('main')
		root.innerHTML = component.renderToString({})
		const total = root.querySelector('p')!
		total.insertBefore(window.document.createElement('b'), total.firstChild)
		total.lastChild!.textContent = 'Total: 9'
		assert.throws(
			() => component.hydrate(root as unknown as Element, {}),
			(error: unknown) => error instanceof HydrationMismatchError && error.expected === 'text "Total: 0"' && error.found === 'text "Total: 9"',
		)
		const button = root.querySelector('button')!
		button.replaceChildren(window.document.createElement('i'))
		assert.throws(
			() => component.hydrate(root as unknown as Element, {}),
			(error: unknown) => error instanceof HydrationMismatchError && error.expected === 'text "Guardar"' && error.found === 'no text',
		)
	} finally {
		delete (globalThis as { __decorated?: unknown }).__decorated
		await window.happyDOM.close()
		await cleanup()
	}
})

/** A list `0` of `<i>` rows whose text is the item, hydrated with `bindFor` directly. */
function bindRows(root: Element, items: { value: number[] }) {
	const log: string[] = []
	const release = createRoot(() =>
		bindFor(
			{ root },
			0,
			() => items.value,
			(item) => item,
			(item) => `<i>${item}</i>`,
			(item, _index, scope) => {
				const node = scope.start!.nextSibling as Element
				log.push(`hydrate ${item.value}`)
				return effect(() => {
					node.textContent = String(item.value)
					return () => log.push(`release ${node.textContent}`)
				})
			},
			false,
		),
	)
	return { release, log }
}

test('a list finds its end after its rows and reports a missing end before a row mismatch', () => {
	const window = new Window()
	try {
		const root = window.document.createElement('main') as unknown as Element
		root.innerHTML = renderFor(
			0,
			[1, 2],
			(item) => item,
			(item) => `<i>${item}</i>`,
		)
		const items = signal([1, 2])
		const { release, log } = bindRows(root, items)
		assert.deepEqual(log, ['hydrate 1', 'hydrate 2'])
		items.value = [2, 3, 1]
		assert.equal(root.textContent, '231')
		release()
		assert.equal(log.filter((entry) => entry.startsWith('release')).length, 3)

		// Extra content after the rows.
		root.innerHTML = renderFor(
			0,
			[1, 2],
			(item) => item,
			(item) => `<i>${item}</i>`,
		)
		assert.throws(() => bindRows(root, signal([1])), /Hydration mismatch in list 0: extra nodes/)
		// Without its end, the list fails as such even when a row does not match.
		root.innerHTML = renderFor(
			0,
			[1, 2],
			(item) => item,
			(item) => `<i>${item}</i>`,
		).replace(/<!--\/m-->$/, '')
		assert.throws(() => bindRows(root, signal([1, 2])), /Missing end marker for list 0/)
		assert.throws(() => bindRows(root, signal([5])), /Missing end marker for list 0/)
		// A failed hydration releases the rows it had hydrated.
		root.innerHTML = renderFor(
			0,
			[1, 2],
			(item) => item,
			(item) => `<i>${item}</i>`,
		)
		let released = 0
		assert.throws(() =>
			createRoot(() =>
				bindFor(
					{ root },
					0,
					() => [1, 3],
					(item) => item,
					(item) => `<i>${item}</i>`,
					() => () => released++,
					false,
				),
			),
		)
		assert.equal(released, 1)
	} finally {
		void window.happyDOM.close()
	}
})

test('list keys keep their encoding', () => {
	const expected = (key: number): string => `n${encodeURIComponent(String(key)).replaceAll('-', '%2D')}`
	for (const key of [0, -0, 1, 42, Number.MAX_SAFE_INTEGER, 2 ** 53, -1, 1.5, -2.25, 1e21, 1e-7]) assert.equal(keyToken(key), expected(key), String(key))
	assert.equal(keyToken('a-b c'), 's' + encodeURIComponent('a-b c').replaceAll('-', '%2D'))
	assert.throws(() => keyToken(Number.NaN), TypeError)
})
