import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { checkSource } from '../src/check.ts'
import { compile } from '../src/compiler.ts'

interface RuntimeModule {
	renderToString(props: Record<string, unknown>): string
	renderWithState(props: Record<string, unknown>): { html: string; state: Record<string, unknown> }
	hydrate(root: Element, props: Record<string, unknown>, state?: Record<string, unknown>): () => void
}

const runtime = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)

/** Compiles components inside the repository; the runtime is imported by file URL, as one instance. */
async function load(components: Record<string, string>, entry: string): Promise<{ component: RuntimeModule; cleanup: () => Promise<void> }> {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const directory = await mkdtemp(join(parent, 'component-is-content-'))
	for (const [name, source] of Object.entries(components)) {
		let code = compile(source, join(directory, `${name}.meeko`))
			.code.replace(`from "@meekojs/meeko/internal"`, `from ${runtime('src/internal.ts')}`)
			.replaceAll(`from "@meekojs/meeko"`, `from ${runtime('src/index.ts')}`)
		for (const other of Object.keys(components)) code = code.replace(`from "./${other}.meeko"`, `from "./${other}.ts"`)
		await writeFile(join(directory, `${name}.ts`), code)
	}
	const component = (await import(pathToFileURL(join(directory, `${entry}.ts`)).href)) as RuntimeModule
	return { component, cleanup: () => rm(directory, { recursive: true, force: true }) }
}

/** `meeko check` of each named component of a project: `code@text` of each diagnostic, sorted. */
async function checkAll(files: Record<string, string>, names: readonly string[]): Promise<Record<string, string[]>> {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const root = await mkdtemp(join(parent, 'component-is-content-check-'))
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await writeFile(join(root, 'tsconfig.json'), `${JSON.stringify({ compilerOptions: { types: ['node'], paths: { '@meekojs/meeko/internal': ['../../src/internal.ts'], '@meekojs/meeko': ['../../src/index.ts'] } } })}\n`)
	for (const [name, source] of Object.entries(files)) await writeFile(join(root, name), source)
	try {
		const result: Record<string, string[]> = {}
		for (const name of names) {
			const source = files[`${name}.meeko`]!
			const diagnostics = await checkSource(source, join(root, `${name}.meeko`))
			result[name] = diagnostics.map((item) => `${item.code}@${source.slice(item.location.offset, item.location.offset + 12)} ${item.message.split('\n')[0]}`).sort()
		}
		return result
	} finally {
		await rm(root, { recursive: true, force: true })
	}
}

/** Two components with the same content contract: a default snippet and an optional `actions(close)`. */
const panel = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const props = defineProps<{ title: string }>();
const snippets = defineSnippets<{ default: []; actions?: [close: () => void] }>();
const closed = signal(0);
</script>
<template><aside class="panel"><h2>{props.title}</h2><render snippet="snippets.default" /><footer if:when="snippets.actions"><render snippet="snippets.actions" args="() => closed.value++" /></footer><em class="closed">{closed.value}</em></aside></template>`

const sheet = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const props = defineProps<{ title: string; extra?: number }>();
const snippets = defineSnippets<{ default?: []; actions?: [close: () => void] }>();
const closed = signal(0);
</script>
<template><section class="sheet"><h3>{props.title}</h3><render snippet="snippets.default" /><render snippet="snippets.actions" args="() => closed.value += 10" /><em class="closed">{closed.value}</em></section></template>`

/**
 * A component inside the content. `live` holds the instances not released yet: a client mount
 * renders the HTML once in a root of its own, released at once, and then hydrates it, as with any
 * component that mounts late; `runs` counts the effect runs of each live instance.
 */
const probe = `<script lang="ts">
import { effect, onCleanup } from "@meekojs/meeko";
const props = defineProps<{ n: number }>();
const probes = (globalThis as unknown as { __contentProbes: { next: number; live: Set<number>; runs: string[] } }).__contentProbes;
const id = ++probes.next;
probes.live.add(id);
effect(() => { if (probes.live.has(id)) probes.runs.push(id + ":" + props.n); });
onCleanup(() => { probes.live.delete(id); });
</script>
<template><i class="probe">{props.n}</i></template>`

interface Probes {
	next: number
	live: Set<number>
	runs: string[]
}

function trackProbes(): Probes {
	const probes: Probes = { next: 0, live: new Set(), runs: [] }
	;(globalThis as unknown as { __contentProbes: Probes }).__contentProbes = probes
	return probes
}

const contract = `{ default: []; actions?: [close: () => void] }`

/** The host: the views come typed as `Component<Props, Snippets>`, the prop type that now accepts content. */
const host = (is: string): string => `<script lang="ts">
import { signal } from "@meekojs/meeko";
import type { Component } from "@meekojs/meeko";
import * as Panel from "./Panel.meeko";
import * as Sheet from "./Sheet.meeko";
import * as Probe from "./Probe.meeko";
const views: Record<"panel" | "sheet", Component<{ title: string }, ${contract}>> = { panel: Panel, sheet: Sheet };
const kind = signal<"panel" | "sheet">("panel");
const count = signal(0);
const shown = signal(true);
void views;
</script>
<template><main><component if:when="shown.value" is="${is}" bind:title="'T' + count.value"><p class="body">Cuenta {count.value}</p><Probe bind:n="count.value" /><snippet name="actions" params="close"><button type="button" class="close" on:click="close">Cerrar</button></snippet></component><button type="button" class="inc" on:click="() => count.value++">+</button><button type="button" class="swap" on:click="() => kind.value = kind.value === 'panel' ? 'sheet' : 'panel'">s</button><button type="button" class="hide" on:click="() => shown.value = false">h</button></main></template>`

// `views[kind.value]` is decided at run time (it could be a tag); the ternary of imports is a component at compile time.
for (const [label, is] of [
	['a Component<Props, Snippets> value', 'views[kind.value]'],
	['a ternary of imported components', "kind.value === 'panel' ? Panel : Sheet"],
] as const) {
	test(`<component is> with ${label}: content in SSR, hydration, updates, is changes and release`, async () => {
		const probes = trackProbes()
		const { component, cleanup } = await load({ Panel: panel, Sheet: sheet, Probe: probe, Host: host(is) }, 'Host')
		const window = new Window()
		try {
			const rendered = component.renderWithState({})
			// SSR: the default snippet and the named snippet, inside the chosen component.
			assert.match(rendered.html, /<aside class="panel"[^>]*><h2[^>]*>T0<\/h2>/)
			assert.match(rendered.html, /<p class="body"[^>]*>Cuenta <!--[^>]*-->0<!--[^>]*--><\/p>|<p class="body"[^>]*>Cuenta 0<\/p>/)
			assert.match(rendered.html, /<i class="probe"[^>]*>0<\/i>/)
			assert.match(rendered.html, /<footer[^>]*>.*<button type="button" class="close"[^>]*>Cerrar<\/button>.*<\/footer>/)
			const root = window.document.createElement('div')
			window.document.body.appendChild(root)
			root.innerHTML = rendered.html
			probes.live.clear()
			const release = component.hydrate(root as unknown as Element, {}, rendered.state)
			assert.equal(probes.live.size, 1)
			const [hydrated] = probes.live
			probes.runs.length = 0
			const click = (selector: string): void => (root.querySelector(selector) as unknown as HTMLElement).click()
			const body = root.querySelector('p.body')
			assert.ok(body, 'hydration claims the content of the SSR')
			// Reactivity inside the content: the same nodes update, with the parent's state.
			click('.inc')
			assert.equal(root.querySelector('p.body'), body)
			assert.equal(body?.textContent, 'Cuenta 1')
			assert.equal(root.querySelector('aside h2')?.textContent, 'T1')
			assert.equal(root.querySelector('i.probe')?.textContent, '1')
			assert.deepEqual(probes.runs, [`${hydrated}:1`], 'a prop update keeps the instance and its content')
			// The named snippet receives the child's function as its parameter.
			click('.close')
			assert.equal(root.querySelector('aside em.closed')?.textContent, '1')
			// Changing is: the old component and its content are released; the new one renders the
			// content again, from the parent's state, which survives.
			click('.swap')
			assert.equal(root.querySelector('aside'), null)
			assert.equal(root.querySelector('section.sheet h3')?.textContent, 'T1')
			const newBody = root.querySelector('section.sheet p.body')
			assert.equal(newBody?.textContent, 'Cuenta 1')
			assert.notEqual(newBody, body, 'the content is rendered again for the new component')
			assert.ok(!probes.live.has(hydrated!), 'the old content is released')
			assert.equal(probes.live.size, 1)
			const [second] = probes.live
			click('.close')
			assert.equal(root.querySelector('section.sheet em.closed')?.textContent, '10')
			// Only the new content reacts: the released one runs no effect.
			probes.runs.length = 0
			click('.inc')
			assert.deepEqual(probes.runs, [`${second}:2`])
			assert.equal(newBody?.textContent, 'Cuenta 2')
			// And back, so the content is created a third time.
			click('.swap')
			assert.equal(root.querySelector('aside em.closed')?.textContent, '0', 'the new instance starts its own state')
			assert.equal(root.querySelector('aside p.body')?.textContent, 'Cuenta 2')
			assert.ok(!probes.live.has(second!))
			assert.equal(probes.live.size, 1)
			// Unmounting releases the content, and nothing of it reacts any more.
			click('.hide')
			assert.equal(root.querySelector('p.body'), null)
			assert.equal(probes.live.size, 0)
			probes.runs.length = 0
			click('.inc')
			assert.deepEqual(probes.runs, [])
			release()
		} finally {
			window.happyDOM.abort()
			await cleanup()
		}
	})
}

test('<component is> hydrates the content of the component chosen on the server, and releases it with the page', async () => {
	const probes = trackProbes()
	const sheetHost = host('views[kind.value]').replace('signal<"panel" | "sheet">("panel")', 'signal<"panel" | "sheet">("sheet")')
	const { component, cleanup } = await load({ Panel: panel, Sheet: sheet, Probe: probe, Host: sheetHost }, 'Host')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.match(rendered.html, /<section class="sheet"[^>]*><h3[^>]*>T0<\/h3>/)
		const root = window.document.createElement('div')
		window.document.body.appendChild(root)
		root.innerHTML = rendered.html
		const button = root.querySelector('button.close')
		probes.live.clear()
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		assert.equal(probes.live.size, 1)
		assert.equal(root.querySelector('button.close'), button, 'hydration keeps the SSR nodes of the snippet')
		;(button as unknown as HTMLElement).click()
		assert.equal(root.querySelector('em.closed')?.textContent, '10')
		release()
		assert.equal(probes.live.size, 0, 'releasing the page releases the content')
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

const plain = `<script lang="ts">
const props = defineProps<{ title: string }>();
</script>
<template><aside>{props.title}</aside></template>`

const needsFooter = `<script lang="ts">
const props = defineProps<{ title: string }>();
const snippets = defineSnippets<{ default: []; footer: [] }>();
</script>
<template><aside>{props.title}<render snippet="snippets.default" /><render snippet="snippets.footer" /></aside></template>`

test('meeko check types the content of <component is> against Component<Props, Snippets>', async () => {
	const frame = (template: string): string => `<script lang="ts">
import type { Component } from "@meekojs/meeko";
const props = defineProps<{ dialog: Component<{ title: string }, ${contract}>; plain: Component<{ title: string }>; box?: "section" | Component<{ title: string }, { default: [] }> }>();
</script>
<template>${template}</template>`
	const files: Record<string, string> = {
		'Panel.meeko': panel,
		'Sheet.meeko': sheet,
		'Probe.meeko': probe,
		'Plain.meeko': plain,
		'NeedsFooter.meeko': needsFooter,
		'Host.meeko': host('views[kind.value]'),
		'Ternary.meeko': host("kind.value === 'panel' ? Panel : Sheet"),
		'Frame.meeko': frame(`<component is="props.dialog" bind:title="'x'"><p>dentro</p><snippet name="actions" params="close"><button type="button" on:click="close">c</button></snippet></component><component is="props.dialog" bind:title="'y'">solo el default</component><component is="props.box ?? 'section'" bind:title="'z'"><p>en la etiqueta o en el componente</p></component>`),
		// A wrong parameter, an unknown snippet, a missing required default, a wrong prop and content for Component<Props>.
		'FrameBad.meeko': frame(`<component is="props.dialog" bind:title="'x'"><snippet name="actions" params="close"><button type="button" on:click="() => close(1)">c</button></snippet>x<snippet name="nope">n</snippet></component><component is="props.dialog" bind:title="'x'" /><component is="props.dialog" bind:title="2">x</component><component is="props.plain" bind:title="'x'"><p>dentro</p></component>`),
		// The modules that the contract admits: the same snippets, or an optional default and an extra optional prop.
		'Uses.meeko': `<script lang="ts">
import * as Panel from "./Panel.meeko";
import * as Sheet from "./Sheet.meeko";
import * as Frame from "./Frame.meeko";
import * as Plain from "./Plain.meeko";
</script>
<template><Frame bind:dialog="Panel" bind:plain="Plain" /><Frame bind:dialog="Sheet" bind:plain="Panel" /></template>`,
		// A module without defineSnippets, or with a required snippet that the contract does not pass.
		'UsesBad.meeko': `<script lang="ts">
import * as Frame from "./Frame.meeko";
import * as Plain from "./Plain.meeko";
import * as NeedsFooter from "./NeedsFooter.meeko";
</script>
<template><Frame bind:dialog="Plain" bind:plain="Plain" /><Frame bind:dialog="NeedsFooter" bind:plain="Plain" /></template>`,
	}
	const result = await checkAll(files, ['Host', 'Ternary', 'Frame', 'FrameBad', 'Uses', 'UsesBad'])
	assert.deepEqual(result['Host'], [])
	assert.deepEqual(result['Ternary'], [])
	assert.deepEqual(result['Frame'], [])
	assert.deepEqual(result['Uses'], [])
	assert.deepEqual(result['FrameBad'], [
		"TS2322@<p>dentro</p Type 'Snippet<unknown[]>' is not assignable to type '\"Component<Props> declares no snippets: type it as Component<Props, { default: [] }> to pass children or <snippet>\"'.",
		"TS2322@title=\"2\">x< Type 'number' is not assignable to type 'string'.",
		"TS2353@nope\">n</sni Object literal may only specify known properties, and '\"nope\"' does not exist in type 'SnippetMap<{ default: []; actions?: [close: () => void]; }>'.",
		'TS2554@1)">c</butto Expected 0 arguments, but got 1.',
		"TS2741@<component i Property 'default' is missing in type '{}' but required in type 'SnippetMap<{ default: []; actions?: [close: () => void]; }>'.",
	])
	const bad = result['UsesBad']!
	assert.equal(bad.length, 2, bad.join('\n'))
	assert.match(bad[0]!, /^TS2322@dialog="Need .*is not assignable to type 'Component<\{ title: string; \}, \{ default: \[\]; actions\?: \[close: \(\) => void\]; \}>'/)
	assert.match(bad[1]!, /^TS2322@dialog="Plai .*is not assignable to type 'Component</)
})

test('meeko check still rejects content for a component without defineSnippets, also through a ResolvedComponent', async () => {
	const files: Record<string, string> = {
		'Panel.meeko': panel,
		'Plain.meeko': plain,
		'Page.meeko': `<script lang="ts">
import { signal } from "@meekojs/meeko";
import type { withComponentProps } from "@meekojs/meeko/internal";
import * as Panel from "./Panel.meeko";
import * as Plain from "./Plain.meeko";
// The type of ResolvedComponent<"Panel">, without a component registry.
const panel = signal<ReturnType<typeof withComponentProps<typeof Panel>> | undefined>(undefined);
const plain = signal<typeof Plain | undefined>(undefined);
</script>
<template><component if:when="panel.value" is="panel.value"><p>a</p><snippet name="actions" params="close"><button type="button" on:click="() => close(1)">c</button></snippet></component><component if:when="plain.value" is="plain.value" bind:title="'x'"><p>b</p></component></template>`,
	}
	const result = await checkAll(files, ['Page'])
	assert.deepEqual(result['Page'], [
		"TS2322@<p>b</p></co Type 'Snippet<unknown[]>' is not assignable to type '\"this component declares no defineSnippets, so it accepts no children or <snippet>\"'.",
		'TS2554@1)">c</butto Expected 0 arguments, but got 1.',
	])
})
