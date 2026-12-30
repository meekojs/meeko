import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { compile } from '../src/compiler.ts'
import { describeMarker, isHydrationMarker, isRegionStart, itemStart, portalReference, portalReferenceKey, portalStart, REGION_END, regionKindOf, regionStart, templateCommentData } from '../src/shared/hydration-markers.ts'
import { stripMarkers, withoutRegionEnd } from './helpers/markers.ts'

interface RuntimeModule {
	renderWithState(props: Record<string, unknown>): { html: string; state: Record<string, unknown> }
	hydrate(root: Element, props: Record<string, unknown>, state?: Record<string, unknown>): () => void
}

const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)

/** Compiles components inside the repository; the runtime is imported by file URL, as one instance. */
async function load(components: Record<string, string>, entry: string): Promise<{ component: RuntimeModule; cleanup: () => Promise<void> }> {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(join(parent, 'hydration-markers-test-'))
	for (const [name, source] of Object.entries(components)) {
		let code = compile(source, join(directory, `${name}.meeko`))
			.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
			.replaceAll(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
		for (const other of Object.keys(components)) code = code.replaceAll(`from "./${other}.meeko"`, `from "./${other}.ts"`)
		await writeFile(join(directory, `${name}.ts`), code)
	}
	const component = (await import(pathToFileURL(join(directory, `${entry}.ts`)).href)) as RuntimeModule
	return { component, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

/** The data of every comment under `node`, in document order. */
/** A node of the test DOM or of the browser's types: only what the walk reads. */
interface WalkNode {
	readonly nodeType: number
	readonly firstChild: unknown
	readonly nextSibling: unknown
}

function comments(node: WalkNode): string[] {
	const found: string[] = []
	for (let child = node.firstChild as null | WalkNode; child; child = child.nextSibling as null | WalkNode) {
		if (child.nodeType === 8) found.push((child as unknown as Comment).data)
		else found.push(...comments(child))
	}
	return found
}

test('the marker grammar names each region with one letter and closes every region alike', () => {
	assert.equal(regionStart('component', 3), 'mc3')
	assert.equal(regionStart('text', 0), 'mt0')
	assert.equal(regionStart('if', 12), 'mi12')
	assert.equal(regionStart('for', 1), 'mf1')
	assert.equal(itemStart(1, 'sa'), 'mr1sa')
	assert.equal(regionStart('snippet', 2), 'ms2')
	assert.equal(regionStart('teleport', 4), 'mp4')
	assert.equal(portalStart(), 'mo')
	assert.equal(portalStart('t0'), 'mo:t0')
	assert.equal(portalReference('t0'), 'mq:t0')
	assert.equal(portalReferenceKey('mq:t0'), 't0')
	assert.equal(portalReferenceKey('mo:t0'), undefined)
	assert.equal(REGION_END, '/m')
	for (const data of ['mc3', 'mc3{"a":1}', 'mt0', 'mi12', 'mf1', 'mr1sa', 'ms2', 'mp4', 'mo', 'mo:t0']) assert.ok(isRegionStart(data), data)
	// Loose comments, the end and other comments of Meeko or of the page never open a region.
	for (const data of ['/m', 'mw', 'mq:t0', 'meeko:head', '/meeko:head', 'meeko:navigation', 'meeko:document-html:0', 'menu', 'mi', 'mo-', 'mx1', ' mi0', 'M i0']) assert.equal(isRegionStart(data), false, data)
	assert.equal(regionKindOf('mc0{}'), 'component')
	assert.equal(regionKindOf('mr2n1'), 'item')
	assert.equal(regionKindOf('mo:t1'), 'portal')
	assert.equal(describeMarker('mi3'), 'if 3')
	assert.equal(describeMarker('mc0{"n":1}'), 'component 0')
	assert.equal(describeMarker('mr2sa'), 'list item 2')
	assert.equal(describeMarker('mf2'), 'list 2')
	assert.equal(describeMarker('mo:t1'), 'teleport content t1')
})

test('a template comment that reads as a marker keeps its text with a space, and other comments stay as written', () => {
	for (const data of ['/m', 'mi0', 'mc1{}', 'mo', 'mo:t0', 'mq:t0', 'mw']) {
		assert.ok(isHydrationMarker(data), data)
		assert.equal(templateCommentData(data), ` ${data}`)
		assert.equal(isHydrationMarker(templateCommentData(data)), false, data)
	}
	for (const data of [' note ', 'meeko:if:0', '[if IE]><p>old</p><![endif]', 'menu', '']) assert.equal(templateCommentData(data), data)
})

test('SSR writes the short markers: a child with its state as JSON, texts, conditions, lists and snippets', async () => {
	// A text with one expression that fills its element has no markers: the element's data-meeko finds it.
	const { component, cleanup } = await load(
		{
			Child: `<script lang="ts">
import { signal } from "@meekojs/meeko";
const count = signal(2);
</script>
<template><b>{count.value}</b></template>
`,
			Page: `<script lang="ts">
import * as Child from "./Child.meeko";
</script>
<template><main><Child /><p if="true">{"x"} {"y"}</p><i each:of="[1, 2]" each:as="n" each:key="n">{n}</i><template each:of="[3]" each:as="n" each:key="n"><u>{n}</u></template></main></template>
`,
		},
		'Page',
	)
	try {
		const { html } = component.renderWithState({})
		assert.equal(html, '<main><!--mc0{"count":2}--><b data-meeko="0">2</b><!--/m--><!--mi1--><p><!--mt0-->x<!--/m--> <!--mt1-->y<!--/m--></p><!--/m--><!--mf2--><i data-meeko="0">1</i><i data-meeko="0">2</i><!--/m--><!--mf3--><!--mr3n3--><u data-meeko="1">3</u><!--/m--><!--/m--></main>')
		assert.equal(stripMarkers(html), '<main><b data-meeko="0">2</b><p>x y</p><i data-meeko="0">1</i><i data-meeko="0">2</i><u data-meeko="1">3</u></main>')
	} finally {
		await cleanup()
	}
})

test('component state with comment syntax, percent signs and line separators travels in its marker and hydrates', async () => {
	const nasty = '--> <!-- --!> % %7B é   }{ "q" \\ </script> -'
	const globals = globalThis as { meekoNasty?: string }
	const { component, cleanup } = await load(
		{
			Child: `<script lang="ts">
import { signal } from "@meekojs/meeko";
const text = signal((globalThis as { meekoNasty?: string }).meekoNasty ?? "browser");
</script>
<template><p class="text">{text.value}</p><button on:click="() => text.value += '!'">add</button></template>
`,
			Page: `<script lang="ts">
import * as Child from "./Child.meeko";
</script>
<template><section><Child /></section></template>
`,
		},
		'Page',
	)
	const window = new Window()
	try {
		globals.meekoNasty = nasty
		const rendered = component.renderWithState({})
		const start = /<!--(mc0[^>]*)-->/.exec(rendered.html)?.[1] ?? ''
		assert.ok(start.startsWith('mc0{'), start)
		assert.doesNotMatch(start, /[<>&]/)
		delete globals.meekoNasty
		const root = window.document.createElement('div')
		root.innerHTML = rendered.html
		// The browser keeps the whole state in one comment: no comment ended early.
		assert.deepEqual(comments(root)[0], start)
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		assert.equal(root.querySelector('.text')!.textContent, nasty)
		root.querySelector('button')!.dispatchEvent(new window.Event('click'))
		assert.equal(root.querySelector('.text')!.textContent, `${nasty}!`)
		release()
		root.querySelector('button')!.dispatchEvent(new window.Event('click'))
		assert.equal(root.querySelector('.text')!.textContent, `${nasty}!`, 'released: the listener is gone')
	} finally {
		delete globals.meekoNasty
		await window.happyDOM.abort()
		await cleanup()
	}
})

const tree = `<script lang="ts">
import * as Tree from "./Tree.meeko";
interface TreeNode { id: string; children: TreeNode[] }
const props = defineProps<{ nodes: TreeNode[] }>();
</script>
<template><template each:of="props.nodes" each:as="node" each:key="node.id"><b class="node">{node.id}</b><Tree if="node.children.length > 0" bind:nodes="node.children" /></template></template>
`

const forest = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Tree from "./Tree.meeko";
const nodes = signal([
  { id: "a", children: [{ id: "a", children: [{ id: "b", children: [] }] }, { id: "b", children: [] }] },
  { id: "b", children: [] },
]);
</script>
<template><nav><Tree bind:nodes="nodes.value" /></nav><button class="reorder" on:click="() => nodes.value = [nodes.value[1]!, { ...nodes.value[0]!, children: [...nodes.value[0]!.children].reverse() }, { id: 'c', children: [{ id: 'c', children: [] }] }]">reorder</button><button class="prune" on:click="() => nodes.value = [{ id: 'a', children: [] }]">prune</button></template>
`

test('a recursive list whose rows hold lists with the same ID and keys hydrates, reorders and releases each row', async () => {
	const { component, cleanup } = await load({ Tree: tree, Forest: forest }, 'Forest')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		// Rows of different depths share the list ID and the key: only their nesting tells them apart.
		const rows = [...rendered.html.matchAll(/<!--(mr\d+sa)-->/g)].map((match) => match[1])
		assert.ok(rows.length > 1 && rows.every((row) => row === rows[0]), rendered.html)
		const root = window.document.createElement('div')
		root.innerHTML = rendered.html
		const nodes = (): string[] => [...root.querySelectorAll('.node')].map((node) => node.textContent ?? '')
		assert.deepEqual(nodes(), ['a', 'a', 'b', 'b', 'b'])
		const first = root.querySelectorAll('.node')[0]
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		assert.deepEqual(nodes(), ['a', 'a', 'b', 'b', 'b'], 'hydration does not change the DOM')
		root.querySelector('.reorder')!.dispatchEvent(new window.Event('click'))
		assert.deepEqual(nodes(), ['b', 'a', 'b', 'a', 'b', 'c', 'c'])
		assert.equal(root.querySelectorAll('.node')[1], first, 'the moved row keeps its nodes')
		root.querySelector('.prune')!.dispatchEvent(new window.Event('click'))
		assert.deepEqual(nodes(), ['a'])
		const nav = root.querySelector('nav')!
		const data = comments(nav)
		assert.equal(data.filter((item) => item === REGION_END).length, data.filter(isRegionStart).length, 'every start keeps its end')
		release()
		root.querySelector('.reorder')!.dispatchEvent(new window.Event('click'))
		assert.deepEqual(nodes(), ['a'], 'released: no effect runs')
	} finally {
		await window.happyDOM.abort()
		await cleanup()
	}
})

test('template comments, also those that imitate markers, do not break hydration or later updates', async () => {
	const { component, cleanup } = await load(
		{
			Page: `<script lang="ts">
import { signal } from "@meekojs/meeko";
const on = signal(false);
</script>
<template><section><!--/m--><!--mi0--><p if="on.value"><!--mo-->{"shown"}<!--/m--></p><!-- note --><button on:click="() => on.value = !on.value">toggle</button></section></template>
`,
		},
		'Page',
	)
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		// The HTML keeps a template comment without its text, so nothing in it can read as a marker.
		assert.match(rendered.html, /^<section><!----><!----><!--mi0--><!--\/m--><!---->/)
		const root = window.document.createElement('div')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const button = root.querySelector('button')!
		button.dispatchEvent(new window.Event('click'))
		assert.equal(root.querySelector('p')?.textContent, 'shown')
		assert.ok(comments(root).includes(''), 'the comment inside the branch renders empty')
		button.dispatchEvent(new window.Event('click'))
		assert.equal(root.querySelector('p'), null)
		assert.deepEqual(comments(root), ['', '', 'mi0', '/m', ''])
		release()
	} finally {
		await window.happyDOM.abort()
		await cleanup()
	}
})

test('the email_off comments of Cloudflare reach the HTML, so an email it would rewrite hydrates and updates', async () => {
	const { component, cleanup } = await load(
		{
			Page: `<script lang="ts">
import { signal } from "@meekojs/meeko";
const email = signal("hola@example.com");
const shown = signal(true);
</script>
<template><section><p>Escribe a <!--email_off-->{email.value}<!--/email_off--></p><p if="shown.value"><!-- email_off --><a href="mailto:ventas@example.com">ventas@example.com</a><!-- /email_off --><!-- nota --></p><button on:click="() => { email.value = 'otra@example.com'; shown.value = !shown.value }">cambiar</button></section></template>
`,
		},
		'Page',
	)
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.deepEqual(rendered.html.match(/<!--(?!m|\/m).*?-->/g), ['<!--email_off-->', '<!--/email_off-->', '<!--email_off-->', '<!--/email_off-->', '<!---->'], 'the other comments stay empty')
		// Cloudflare replaces each email of the HTML by a link, except between the two comments.
		const served = rendered.html.replace(/<!--email_off-->.*?<!--\/email_off-->|[\w.]+@[\w.]+/g, (match) => (match.startsWith('<!--') ? match : '<a class="__cf_email__">[email protected]</a>'))
		const root = window.document.createElement('div')
		root.innerHTML = served
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		assert.equal(root.querySelector('p')?.textContent, 'Escribe a hola@example.com')
		const button = root.querySelector('button')!
		button.dispatchEvent(new window.Event('click'))
		assert.equal(root.querySelector('p')?.textContent, 'Escribe a otra@example.com')
		button.dispatchEvent(new window.Event('click'))
		assert.equal(root.querySelector('a')?.textContent, 'ventas@example.com')
		release()
	} finally {
		await window.happyDOM.abort()
		await cleanup()
	}
})

test('a region whose end the HTML lost fails hydration and names the region', async () => {
	const { component, cleanup } = await load(
		{
			Page: `<script lang="ts">
import { signal } from "@meekojs/meeko";
const on = signal(true);
</script>
<template><section><b if="on.value">x</b><i>y</i></section></template>
`,
		},
		'Page',
	)
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		const root = window.document.createElement('div')
		root.innerHTML = withoutRegionEnd(rendered.html, 'mi0')
		assert.throws(() => component.hydrate(root as unknown as Element, {}, rendered.state), /Missing end marker for if 0/)
	} finally {
		await window.happyDOM.abort()
		await cleanup()
	}
})
