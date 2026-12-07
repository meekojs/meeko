import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { compile } from '../src/compiler.ts'
import { blockSkeleton } from '../src/compiler/codegen/skeleton.ts'

interface Compiled<P extends object> {
	renderToString(props: P): string
	hydrate(root: Element, props: P): () => void
}

/** Compiles `source` against the runtime of `src/` and imports it. */
async function load<P extends object>(source: string, name: string): Promise<{ component: Compiled<P>; code: string; cleanup: () => Promise<void> }> {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(join(parent, 'skeleton-mount-test-'))
	const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)
	const code = compile(source, join(directory, `${name}.meeko`))
		.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
		.replace(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
	await writeFile(join(directory, `${name}.ts`), code)
	const component = (await import(pathToFileURL(join(directory, `${name}.ts`)).href)) as Compiled<P>
	return { component, code, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

/** The DOM of `node` with its attributes in order, its comments and texts: what a mount must rebuild. */
function shape(node: Node): string {
	if (node.nodeType === 3) return JSON.stringify((node as Text).data)
	if (node.nodeType === 8) return `<!--${(node as Comment).data}-->`
	const children = [...node.childNodes].map(shape).join('')
	if (node.nodeType !== 1) return children
	const element = node as Element
	const attributes = [...element.attributes].map((attribute) => `${attribute.name}=${JSON.stringify(attribute.value)}`).sort()
	return `<${element.localName}${attributes.map((attribute) => ` ${attribute}`).join('')}>${children}</${element.localName}>`
}

/** `shape` without empty texts, which a server render never writes and a skeleton keeps for its binding. */
function sameShape(actual: Node, expected: Node): void {
	assert.equal(shape(actual).replaceAll('""', ''), shape(expected).replaceAll('""', ''))
}

const views = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const props = defineProps<{ view: number }>();
const view = signal(props.view);
const label = signal("uno <b>&");
const rows = signal([{ id: 1, name: "a" }, { id: 2, name: "" }, { id: 3, name: "c" }]);
const flag = signal(true);
const clicks = signal(0);
function next(): void { view.value = (view.value + 1) % 3 }
function rename(): void { label.value = "dos"; rows.value = rows.value.map((row) => ({ ...row, name: row.name + "!" })) }
function reorder(): void { rows.value = [rows.value[2]!, { id: 4, name: "d" }, rows.value[0]!] }
function toggle(): void { flag.value = !flag.value }
</script>
<template>
	<main>
		<button id="next" on:click="next">next</button>
		<button id="rename" on:click="rename">rename</button>
		<button id="reorder" on:click="reorder">reorder</button>
		<button id="toggle" on:click="toggle">toggle</button>
		<section if:when="view.value === 0" bind:data-view="view.value" class="home">
			<h1 title="Home">Home {label.value}</h1>
			<p>{label.value} y {rows.value.length}</p>
			<ul><li each:of="rows.value" each:as="row" each:key="row.id" bind:data-id="row.id" on:click="() => clicks.value++">{row.name}</li></ul>
			<em if:when="flag.value">on {label.value}</em><strong else>off</strong>
		</section>
		<section if:when="view.value === 1" data-view="1">
			<template each:of="rows.value" each:as="row" each:key="row.id"><dt>{row.id}</dt><dd>{row.name}</dd></template>
		</section>
	</main>
</template>`

test('a block that only binds texts, attributes, events and regions compiles a skeleton', () => {
	const { code } = compile(views, 'Views.meeko')
	// The first view: its bound attribute and its nested regions are left out, each text is one space.
	assert.match(code, /"<section class=\\"home\\" data-meeko=\\"\d+\\"><h1 title=\\"Home\\" data-meeko=\\"\d+\\"> <\/h1><p><!--mt\d+--> <!--\/m--> y <!--mt\d+--> <!--\/m--><\/p><ul><!--mf\d+--><!--\/m--><\/ul><!--mi\d+--><!--\/m--><\/section>"/)
	// A row of one element is its skeleton and needs no row markers; a `<template>` row keeps them.
	assert.match(code, /, "<li data-meeko=\\"\d+\\"> <\/li>", true\)\);/)
	assert.match(code, /, "<dt data-meeko=\\"\d+\\"> <\/dt><dd data-meeko=\\"\d+\\"> <\/dd>"\)\);/)
	// The type check needs no skeleton.
	assert.doesNotMatch(compile(views, 'Views.meeko', { typeCheck: true }).code, /"<li data-meeko=\\"\d+\\"> <\/li>"/)
})

test('a block that needs its rendered HTML has no skeleton', () => {
	const none = { texts: [], contents: [], htmls: [], refs: [], components: [], models: [], renders: [], regions: [], spreads: [], tags: [], dynamics: [] }
	assert.equal(blockSkeleton('"<p>" + __meeko.escapeHtml(x) + "</p>"', none), '<p> </p>')
	assert.equal(blockSkeleton('"<p>" + __meeko.escapeHtml("a<b") + "</p>"', none), '<p>a&lt;b</p>')
	assert.equal(blockSkeleton('"<p>" + __meeko.renderComponent(0, X, {}, false) + "</p>"', none), undefined)
	assert.equal(blockSkeleton('"<p>" + x + "</p>"', none), undefined)
	// A dynamic text inside an attribute value, or next to static text, cannot be a placeholder.
	assert.equal(blockSkeleton('"<p title=\\"" + __meeko.escapeHtml(x) + "\\"></p>"', none), undefined)
	assert.equal(blockSkeleton('"<p>a" + __meeko.escapeHtml(x) + "</p>"', none), undefined)
	// Elements that parse their text differently.
	assert.equal(blockSkeleton('"<pre>" + __meeko.escapeHtml(x) + "</pre>"', none), undefined)
	for (const kind of ['htmls', 'refs', 'components', 'models', 'renders', 'spreads', 'tags', 'dynamics'] as const) {
		assert.equal(blockSkeleton('"<p></p>"', { ...none, [kind]: [{}] }), undefined, kind)
	}
	assert.equal(blockSkeleton('"<p></p>"', { ...none, regions: [{ kind: 'teleport' }] }), undefined)
	assert.equal(blockSkeleton('"<p></p>"', { ...none, contents: [{ element: 0 }] }), undefined)
})

test('element rows render without row markers; other rows keep them', async () => {
	const { component, cleanup } = await load<{ view: number }>(views, 'Views')
	try {
		const home = component.renderToString({ view: 0 })
		assert.match(home, /<ul><!--mf\d+--><li data-id="1" data-meeko="\d+">a<\/li><li data-id="2" data-meeko="\d+"><\/li><li data-id="3" data-meeko="\d+">c<\/li><!--\/m--><\/ul>/)
		assert.doesNotMatch(home, /<!--mr/)
		assert.match(component.renderToString({ view: 1 }), /<!--mr\d+n1--><dt data-meeko="\d+">1<\/dt><dd data-meeko="\d+">a<\/dd><!--\/m-->/)
	} finally {
		await cleanup()
	}
})

test('a view mounted from its skeleton matches the server render, updates and releases', async () => {
	const { component, cleanup } = await load<{ view: number }>(views, 'Views')
	const window = new Window()
	try {
		const root = window.document.createElement('div')
		window.document.body.appendChild(root)
		root.innerHTML = component.renderToString({ view: 2 })
		const click = (id: string): void => (root.querySelector(`#${id}`) as unknown as HTMLButtonElement).click()
		const release = component.hydrate(root as unknown as Element, { view: 2 })
		assert.equal(root.querySelector('section'), null)

		// view 0: from its skeleton, with the values SSR would write, escaped text and empty text included.
		click('next')
		const expected = window.document.createElement('div')
		expected.innerHTML = component.renderToString({ view: 0 })
		sameShape(root.querySelector('section') as unknown as Node, expected.querySelector('section') as unknown as Node)
		const section = root.querySelector('section')!
		assert.equal(section.querySelector('h1')!.textContent, 'Home uno <b>&')
		assert.equal(section.querySelector('em')!.textContent, 'on uno <b>&')
		const items = (): string[] => [...section.querySelectorAll('li')].map((item) => `${item.getAttribute('data-id')}:${item.textContent}`)
		assert.deepEqual(items(), ['1:a', '2:', '3:c'])

		// Its bindings react, rows reorder and new rows mount from the row skeleton.
		const first = section.querySelector('li')
		click('rename')
		assert.equal(section.querySelector('h1')!.textContent, 'Home dos')
		assert.equal(section.querySelector('p')!.textContent, 'dos y 3')
		assert.deepEqual(items(), ['1:a!', '2:!', '3:c!'])
		click('reorder')
		assert.deepEqual(items(), ['3:c!', '4:d', '1:a!'])
		assert.equal(section.querySelectorAll('li')[2], first)
		click('toggle')
		assert.equal(section.querySelector('em'), null)
		assert.equal(section.querySelector('strong')!.textContent, 'off')
		click('toggle')
		assert.equal(section.querySelector('em')!.textContent, 'on dos')

		// view 1: rows of several nodes keep their markers.
		click('next')
		assert.equal(section.isConnected, false)
		expected.innerHTML = component.renderToString({ view: 1 })
		const list = root.querySelector('section')!
		assert.equal(list.getAttribute('data-view'), '1')
		assert.deepEqual(
			[...list.querySelectorAll('dt, dd')].map((node) => node.textContent),
			['3', 'c!', '4', 'd', '1', 'a!'],
		)
		assert.equal(list.innerHTML.match(/<!--mr\d+n\d+-->/g)?.length, 3)

		// Back to view 0 after it was released: a new mount, with the current values.
		click('next')
		click('next')
		assert.deepEqual(
			[...root.querySelectorAll('li')].map((item) => item.textContent),
			['c!', 'd', 'a!'],
		)
		release()
		click('next')
		assert.equal(root.querySelectorAll('li').length, 3)
	} finally {
		await window.happyDOM.close()
		await cleanup()
	}
})

test('element rows hydrate from SSR without markers and report extra nodes', async () => {
	const source = `<script lang="ts">\nimport { signal } from "@meekojs/meeko";\nconst props = defineProps<{ items: string[] }>();\nconst items = signal(props.items);\nfunction add(): void { items.value = ["z", ...items.value] }\nfunction drop(): void { items.value = items.value.slice(1) }\n</script>\n<template><ol><li each:of="items.value" each:as="item" each:key="item">{item}</li></ol><button id="add" on:click="add">+</button><button id="drop" on:click="drop">-</button></template>\n`
	const { component, cleanup } = await load<{ items: string[] }>(source, 'Items')
	const window = new Window()
	try {
		const root = window.document.createElement('div')
		root.innerHTML = component.renderToString({ items: ['a', 'b'] })
		const [a, b] = [...root.querySelectorAll('li')]
		const release = component.hydrate(root as unknown as Element, { items: ['a', 'b'] })
		assert.deepEqual([...root.querySelectorAll('li')], [a, b])
		;(root.querySelector('#add') as unknown as HTMLButtonElement).click()
		assert.deepEqual(
			[...root.querySelectorAll('li')].map((item) => item.textContent),
			['z', 'a', 'b'],
		)
		assert.equal(root.querySelectorAll('li')[1], a)
		;(root.querySelector('#drop') as unknown as HTMLButtonElement).click()
		;(root.querySelector('#drop') as unknown as HTMLButtonElement).click()
		assert.deepEqual([...root.querySelectorAll('li')], [b])
		release()

		// One row more than the state: the list reports it.
		const extra = window.document.createElement('div')
		extra.innerHTML = component.renderToString({ items: ['a', 'b'] })
		assert.throws(() => component.hydrate(extra as unknown as Element, { items: ['a'] }), /Hydration mismatch in list \d+: extra nodes/)
		const fewer = window.document.createElement('div')
		fewer.innerHTML = component.renderToString({ items: ['a'] })
		assert.throws(() => component.hydrate(fewer as unknown as Element, { items: ['a', 'b'] }), /Hydration mismatch in list \d+ at key sb/)
	} finally {
		await window.happyDOM.close()
		await cleanup()
	}
})
