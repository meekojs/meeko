import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type * as dynamic_tag_tsTypes from '../src/app/runtime/dynamic-tag.ts'

import { checkSource } from '../src/check.ts'
import { compile } from '../src/compiler.ts'
import { MeekoCompileError } from '../src/compiler/parser/sfc.ts'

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
	const directory = await mkdtemp(join(parent, 'dynamic-tag-test-'))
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

/**
 * The inline declarations of `element` among `names`, as the DOM keeps them: after hydration,
 * `bind:style` writes through CSSOM, which normalizes the attribute text (`0` is `0px`).
 */
function declared(element: Element, names: readonly string[]): string {
	const style = (element as unknown as HTMLElement).style
	return names
		.filter((name) => style.getPropertyValue(name))
		.map((name) => `${name}: ${style.getPropertyValue(name)}`)
		.join('; ')
}

async function typeProject(files: Record<string, string>): Promise<{ root: string; cleanup: () => Promise<void> }> {
	const parentDirectory = resolve('.meeko')
	await mkdir(parentDirectory, { recursive: true })
	const root = await mkdtemp(join(parentDirectory, 'dynamic-tag-check-'))
	await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
	await writeFile(
		join(root, 'tsconfig.json'),
		`${JSON.stringify({
			compilerOptions: {
				types: ['node'],
				paths: { '@meekojs/meeko/internal': ['../../src/internal.ts'], '@meekojs/meeko': ['../../src/index.ts'] },
			},
		})}\n`,
	)
	for (const [name, source] of Object.entries(files)) await writeFile(join(root, name), source)
	return { root, cleanup: () => rm(root, { recursive: true, force: true }) }
}

function assertCompileError(source: string, code: string, offset: number): void {
	assert.throws(
		() => compile(source, 'Dynamic.meeko'),
		(error: unknown) => {
			assert.ok(error instanceof MeekoCompileError, String(error))
			assert.equal(error.diagnostic.code, code, error.message)
			assert.equal(error.diagnostic.location.offset, offset, error.message)
			return true
		},
	)
}

/** The user's button: one template for `<a>` and `<button>`. */
const button = `<script lang="ts">
import { computed } from "@meekojs/meeko";
const props = defineProps<{ href?: string; target?: string; type?: "button" | "submit" | "reset"; disabled?: boolean; loading?: boolean }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();
const snippets = defineSnippets<{ default?: []; leading?: []; trailing?: [] }>();
const inactive = computed(() => Boolean(props.disabled || props.loading));
const rel = computed(() => props.target === "_blank" ? "noopener noreferrer" : undefined);
const state = computed(() => ({ "data-loading": props.loading ? "" : undefined, "aria-disabled": inactive.value ? "true" : undefined }));
function onClick(event: MouseEvent): void {
  if (inactive.value) {
    event.preventDefault();
    return;
  }
  emit("click", event);
}
</script>
<template><component is="props.href ? 'a' : 'button'" class="button" bind="state.value" on:click="onClick"
  bind:href="inactive.value ? undefined : props.href" bind:target="props.target" bind:rel="rel.value"
  bind:type="props.type" bind:disabled="props.disabled">
  <span if:when="props.loading" class="button__spinner" aria-hidden="true"></span>
  <span class="button__label"><render snippet="snippets.leading" /><render snippet="snippets.default" /><render snippet="snippets.trailing" /></span>
</component></template>`

const buttonPage = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Button from "./Button.meeko";
const href = signal("");
const loading = signal(false);
const clicks = signal(0);
const label = signal("Guardar");
</script>
<template><main><Button bind:href="href.value || undefined" type="button" target="_blank" bind:loading="loading.value" on:click="() => clicks.value++"><snippet name="leading"><b>*</b></snippet>{label.value}</Button><p class="clicks">{clicks.value}</p><i class="link" on:click="() => href.value = href.value ? '' : '/docs'"></i><i class="load" on:click="() => loading.value = !loading.value"></i><i class="relabel" on:click="() => label.value = 'Hecho'"></i></main></template>`

test('the button compiles one template for <a> and <button>', () => {
	const { code } = compile(button, 'Button.meeko')
	// Only the tags that accept an attribute write it.
	assert.match(code, /__meeko\.tagAttribute\(__meeko_tag_0, "href", \["a"\]\)/)
	assert.match(code, /__meeko\.tagAttribute\(__meeko_tag_0, "type", \["button"\]\)/)
	assert.match(code, /__meeko\.tagAttribute\(__meeko_tag_0, "disabled", \["button"\]\)/)
	// Global attributes and events are written on every tag.
	assert.doesNotMatch(code, /tagAttribute\([^)]*"class"/)
	assert.match(code, /__meeko\.bindElementTag\(__scope, 0, /)
	assert.match(code, /__meeko\.renderElementTag\(props\.href \? 'a' : 'button', /)
})

test('the button renders <button> without href and <a> with it, each with its own attributes', async () => {
	const { component, cleanup } = await load({ Button: button }, 'Button')
	try {
		// Since 1.15 the line breaks at the edges of the content are formatting; the one between the spinner and the
		// label, two inline elements, is a space, as the browser paints it.
		const label = '<!--mi0--><!--/m--> <span class="button__label"><!--ms1--><!--/m--><!--ms2--><!--/m--><!--ms3--><!--/m--></span>'
		// Without href: <button> with type and disabled; target and rel do not apply to it.
		assert.equal(component.renderToString({ type: 'submit', disabled: true, target: '_blank' }), `<button class="button" aria-disabled="true" type="submit" disabled="" data-meeko="0">${label}</button>`)
		assert.equal(component.renderToString({ type: 'button' }), `<button class="button" type="button" data-meeko="0">${label}</button>`)
		// With href: <a> with href, target and rel; type and disabled do not apply to it.
		assert.equal(component.renderToString({ href: '/docs', type: 'submit', target: '_blank' }), `<a class="button" href="/docs" target="_blank" rel="noopener noreferrer" data-meeko="0">${label}</a>`)
		// A disabled link keeps aria-disabled, a global attribute, and drops its href.
		assert.equal(component.renderToString({ href: '/docs', disabled: true }), `<a class="button" aria-disabled="true" data-meeko="0">${label}</a>`)
	} finally {
		await cleanup()
	}
})

test('the button hydrates and becomes an <a> when it receives href, keeping its content, its state and the focus', async () => {
	const { component, cleanup } = await load({ Button: button, Page: buttonPage }, 'Page')
	const window = new Window()
	try {
		const root = window.document.createElement('main')
		window.document.body.appendChild(root)
		const rendered = component.renderWithState({})
		root.innerHTML = rendered.html
		const element = (): HTMLElement => root.querySelector('.button') as unknown as HTMLElement
		const click = (selector: string): void => (root.querySelector(selector) as unknown as HTMLElement).click()
		const initial = element()
		assert.equal(initial.localName, 'button')
		assert.equal(initial.getAttribute('type'), 'button')
		assert.equal(initial.hasAttribute('target'), false)
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		// Hydration keeps the server's element.
		assert.equal(element(), initial)
		initial.click()
		assert.equal(root.querySelector('.clicks')?.textContent, '1')
		const labelNode = root.querySelector('.button__label')
		initial.focus()
		assert.equal(window.document.activeElement, initial)
		// href arrives: the <button> becomes an <a> with the same content nodes and the focus.
		click('i.link')
		const link = element()
		assert.equal(link.localName, 'a')
		assert.notEqual(link, initial)
		assert.equal(link.getAttribute('href'), '/docs')
		assert.equal(link.getAttribute('target'), '_blank')
		assert.equal(link.getAttribute('rel'), 'noopener noreferrer')
		assert.equal(link.hasAttribute('type'), false)
		assert.equal(link.getAttribute('data-meeko'), '0')
		assert.equal(root.querySelector('.button__label'), labelNode)
		assert.equal(window.document.activeElement, link)
		assert.equal(link.textContent?.trim(), '*Guardar')
		// The content stays reactive, and so do the element's own bindings and events on the new tag.
		click('i.relabel')
		assert.equal(link.textContent?.trim(), '*Hecho')
		click('i.load')
		assert.equal(link.getAttribute('aria-disabled'), 'true')
		assert.equal(link.hasAttribute('href'), false)
		assert.ok(link.querySelector('.button__spinner'))
		click('i.load')
		assert.equal(link.hasAttribute('aria-disabled'), false)
		assert.equal(link.getAttribute('href'), '/docs')
		link.click()
		assert.equal(root.querySelector('.clicks')?.textContent, '2')
		// Back to <button>: the old <a> no longer listens.
		click('i.link')
		const back = element()
		assert.equal(back.localName, 'button')
		assert.equal(back.getAttribute('type'), 'button')
		assert.equal(back.hasAttribute('href'), false)
		assert.equal(window.document.activeElement, back)
		link.click()
		assert.equal(root.querySelector('.clicks')?.textContent, '2')
		back.click()
		assert.equal(root.querySelector('.clicks')?.textContent, '3')
		release()
		back.click()
		assert.equal(root.querySelector('.clicks')?.textContent, '3')
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

/** `meeko check` of each component of a project, by name. */
async function checkAll(files: Record<string, string>, names: readonly string[]): Promise<Record<string, string[]>> {
	const { root, cleanup } = await typeProject(files)
	try {
		const result: Record<string, string[]> = {}
		for (const name of names) {
			const diagnostics = await checkSource(files[`${name}.meeko`]!, join(root, `${name}.meeko`))
			result[name] = diagnostics.map((item) => `${item.code}@${item.location.offset} ${item.message}`)
		}
		return result
	} finally {
		await cleanup()
	}
}

// The <a> and <button> branch of the polymorphic button of docs/api.md: `type` always has a value,
// `props.type ?? 'button'`, and still only the <button> gets it.
const actionButton = `<script lang="ts">
import { computed } from "@meekojs/meeko";
const props = defineProps<{ href?: string; target?: string; type?: "button" | "submit" | "reset"; disabled?: boolean }>();
const linkRel = computed(() => props.target === "_blank" ? "noopener noreferrer" : undefined);
</script>
<template><component is="props.href !== undefined ? 'a' : 'button'" class="action" bind:href="props.href" bind:target="props.target" bind:rel="linkRel.value" bind:type="props.type ?? 'button'" bind:disabled="props.disabled">x</component></template>`

const actionPage = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Action from "./Action.meeko";
const href = signal<string | undefined>("/docs");
</script>
<template><main><Action bind:href="href.value" type="submit" bind:disabled="true" target="_blank" /><i class="toggle" on:click="() => href.value = href.value === undefined ? '/docs' : undefined"></i></main></template>`

test('the <a> of the polymorphic button never gets type or disabled, in SSR or after a tag change', async () => {
	const { component, cleanup } = await load({ Action: actionButton }, 'Action')
	try {
		assert.equal(component.renderToString({ href: '/docs', type: 'submit', disabled: true }), `<a class="action" href="/docs" data-meeko="0">x</a>`)
		assert.equal(component.renderToString({ href: '/docs', target: '_blank' }), `<a class="action" href="/docs" target="_blank" rel="noopener noreferrer" data-meeko="0">x</a>`)
		assert.equal(component.renderToString({}), `<button class="action" type="button" data-meeko="0">x</button>`)
		assert.equal(component.renderToString({ type: 'submit', disabled: true }), `<button class="action" type="submit" disabled="" data-meeko="0">x</button>`)
	} finally {
		await cleanup()
	}
	const page = await load({ Action: actionButton, Page: actionPage }, 'Page')
	const window = new Window()
	try {
		const root = window.document.createElement('main')
		window.document.body.appendChild(root)
		const rendered = page.component.renderWithState({})
		root.innerHTML = rendered.html
		const element = (): HTMLElement => root.querySelector('.action') as unknown as HTMLElement
		const toggle = (): void => (root.querySelector('i.toggle') as unknown as HTMLElement).click()
		const attributes = (): string[] =>
			element()
				.getAttributeNames()
				.filter((name) => name !== 'data-meeko')
				.sort()
		assert.equal(element().localName, 'a')
		assert.deepEqual(attributes(), ['class', 'href', 'rel', 'target'])
		const release = page.component.hydrate(root as unknown as Element, {}, rendered.state)
		toggle()
		assert.equal(element().localName, 'button')
		assert.deepEqual(attributes(), ['class', 'disabled', 'type'])
		assert.equal(element().getAttribute('type'), 'submit')
		toggle()
		assert.equal(element().localName, 'a')
		assert.deepEqual(attributes(), ['class', 'href', 'rel', 'target'])
		release()
	} finally {
		window.happyDOM.abort()
		await page.cleanup()
	}
})

test('the button type-checks, with currentTarget typed as the union of its elements', async () => {
	const handlers = `<script lang="ts">
const props = defineProps<{ href?: string }>();
function onClick(event: MouseEvent & { currentTarget: HTMLAnchorElement | HTMLButtonElement }): void { void event; }
const target = useElementRef("target");
function focus(): void { target.value?.focus(); }
</script>
<template><component is="props.href ? 'a' : 'button'" on:click="onClick" on:focus="(event) => event.currentTarget.focus()" ref:target>x</component><i on:click="focus"></i></template>`
	const result = await checkAll({ 'Button.meeko': button, 'Page.meeko': buttonPage, 'Handlers.meeko': handlers }, ['Button', 'Page', 'Handlers'])
	assert.deepEqual(result, { Button: [], Page: [], Handlers: [] })
})

test('meeko check accepts generic is values constrained to allowed HTML tags', async () => {
	const source = (constraint: string, template: string): string => `<script lang="ts" generic="T extends ${constraint}">
import type { TagName } from '@meekojs/meeko'
const { tag } = defineProps<{ tag: T }>()
</script>
<template>${template}</template>`
	const result = await checkAll(
		{
			'Content.meeko': source("'a' | 'button'", '<component is="tag">Abrir</component>'),
			'Empty.meeko': source('TagName', '<component is="tag" />'),
		},
		['Content', 'Empty'],
	)
	assert.deepEqual(result, { Content: [], Empty: [] })
})

test('meeko check reports attributes that no possible tag accepts and values of is that are not tags', async () => {
	const script = `<script lang="ts">
const props = defineProps<{ href?: string; tag: string; frame: "div" | "iframe"; media: "img" | "span" }>();
</script>`
	const cases: Record<string, { template: string; expected: (source: string) => string[] }> = {
		Unknown: {
			template: `<component is="props.href ? 'a' : 'button'" bind:colspan="2" rowspan="1" bind:disabled="true">x</component>`,
			expected: (source) => [
				`MEEK112@${source.indexOf('bind:colspan')} colspan no se aplica a ninguna etiqueta posible de is: Meeko no lo escribiría nunca; quítalo o añade a is una etiqueta que lo admita`,
				`MEEK112@${source.indexOf('rowspan')} rowspan no se aplica a ninguna etiqueta posible de is: Meeko no lo escribiría nunca; quítalo o añade a is una etiqueta que lo admita`,
			],
		},
		Wide: {
			template: `<component is="props.tag">x</component>`,
			expected: (source) => [`MEEK112@${source.indexOf('props.tag')} is es un string cualquiera; usa una unión de etiquetas, como 'a' | 'button'. Si ese texto nombra un componente, is nunca lo convierte en uno: escribe el literal en la plantilla (is="cond ? 'AppCard' : 'section'"), pon en los datos el módulo importado o cárgalo en ejecución con await resolveComponent(nombre) dentro de una función`],
		},
		Forbidden: {
			template: `<component is="props.frame">x</component>`,
			expected: (source) => [`MEEK112@${source.indexOf('props.frame')} <iframe> no es una etiqueta que <component is> pueda renderizar`],
		},
		Void: {
			template: `<component is="props.media">x</component>`,
			expected: (source) => [`MEEK031@${source.indexOf('props.media')} <img> no admite contenido`],
		},
		Target: {
			template: `<component is="props.href ? 'a' : 'button'" on:click="(event) => event.currentTarget.href">x</component>`,
			expected: (source) => [`TS2339@${source.indexOf('href">x')} Property 'href' does not exist on type '(EventTarget & HTMLAnchorElement) | (EventTarget & HTMLButtonElement)'.\n  Property 'href' does not exist on type 'EventTarget & HTMLButtonElement'.`],
		},
	}
	const files = Object.fromEntries(Object.entries(cases).map(([name, item]) => [`${name}.meeko`, `${script}\n<template>${item.template}</template>`]))
	const result = await checkAll(files, Object.keys(cases))
	for (const [name, item] of Object.entries(cases)) assert.deepEqual(result[name], item.expected(files[`${name}.meeko`]!), name)
})

test('tags that <component is> cannot render are compile errors when they are literals and type errors otherwise', () => {
	const source = (template: string): string => `<script lang="ts">const props = defineProps<{ on: boolean }>();</script>\n<template>${template}</template>`
	const script = source(`<component is="props.on ? 'div' : 'script'">x</component>`)
	assertCompileError(script, 'MEEK112', script.indexOf("'script'"))
	const unknown = source(`<component is="'blink'"></component>`)
	assertCompileError(unknown, 'MEEK112', unknown.indexOf("'blink'"))
	const empty = source(`<component is="props.on ? 'hr' : 'p'">x</component>`)
	assertCompileError(empty, 'MEEK031', empty.indexOf("'hr'"))
	const model = source(`<component is="'div'" model="x"></component>`)
	assertCompileError(model, 'MEEK112', model.indexOf('model='))
	const svg = source(`<svg><component is="'circle'"></component></svg>`)
	assertCompileError(svg, 'MEEK112', svg.indexOf("'circle'"))
	// A void tag without content is fine.
	assert.doesNotThrow(() => compile(source(`<component is="props.on ? 'hr' : 'br'" />`), 'Dynamic.meeko'))
})

test('SSR and the browser reject a tag that <component is> cannot render, before writing any HTML', async () => {
	const dynamic = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const props = defineProps<{ as: string }>();
const tag = signal(props.as);
</script>
<template><div><component is="tag.value as 'p'" class="box">x</component><i on:click="() => tag.value = '<svg onload=alert(1)>'"></i><b on:click="() => tag.value = 'script'"></b><u on:click="() => tag.value = 'section'"></u></div></template>`
	const { component, cleanup } = await load({ Dynamic: dynamic }, 'Dynamic')
	const window = new Window()
	try {
		for (const as of ['script', 'style', 'iframe', 'textarea', 'template', 'x-y', 'P', '<b>', '']) {
			assert.throws(
				() => component.renderToString({ as }),
				(error: unknown) => error instanceof TypeError && /^MEEK112: /.test(error.message),
				as,
			)
		}
		// `tag.value` may be any string: the element sits in a component region, with its content as a snippet.
		assert.equal(component.renderToString({ as: 'p' }), `<div><!--mc1--><p class="box" data-meeko="0"><!--ms0-->x<!--/m--></p><!--/m--><i data-meeko="1"></i><b data-meeko="2"></b><u data-meeko="3"></u></div>`)
		const root = window.document.createElement('main')
		const rendered = component.renderWithState({ as: 'p' })
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, { as: 'p' }, rendered.state)
		// A click handler reports its failure to the error handler, here the console.
		const errors: unknown[] = []
		const consoleError = console.error
		console.error = (...args: unknown[]) => {
			errors.push(args.at(-1))
		}
		try {
			;(root.querySelector('i') as unknown as HTMLElement).click()
			;(root.querySelector('b') as unknown as HTMLElement).click()
		} finally {
			console.error = consoleError
		}
		assert.equal(errors.length, 2)
		for (const error of errors) assert.ok(error instanceof TypeError && /^MEEK112: /.test(error.message), String(error))
		assert.equal(root.querySelector('svg'), null)
		assert.equal(root.querySelector('script'), null)
		assert.equal(root.querySelector('.box')?.localName, 'p')
		;(root.querySelector('u') as unknown as HTMLElement).click()
		assert.equal(root.querySelector('.box')?.localName, 'section')
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

const spreading = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const attrs = signal<Record<string, string | boolean | undefined>>({ id: "first", title: "From object", "data-kind": "a", hidden: false, class: "extra", style: "color: red" });
const title = signal("Explicit");
</script>
<template><div><p class="base" bind="attrs.value" bind:title="title.value" style="margin: 0">x</p><i class="swap" on:click="() => attrs.value = { 'data-kind': 'b', hidden: true, 'aria-label': 'Second' }"></i><b on:click="() => attrs.value = { onclick: 'alert(1)' }"></b></div></template>`

test('bind="obj" writes an object\'s attributes, below the explicit ones, and follows the object', async () => {
	const { component, cleanup } = await load({ Spreading: spreading }, 'Spreading')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		// class and style combine; the explicit title wins; undefined and false keys are left out.
		assert.equal(rendered.html.slice(0, rendered.html.indexOf('>x')), `<div><p class="base extra" style="color: red; margin: 0" id="first" data-kind="a" title="Explicit" data-meeko="0"`)
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const paragraph = root.querySelector('p')!
		;(root.querySelector('i.swap') as unknown as HTMLElement).click()
		assert.equal(paragraph.getAttribute('class'), 'base')
		assert.equal(declared(paragraph, ['margin', 'color']), 'margin: 0px')
		assert.equal(paragraph.hasAttribute('id'), false)
		assert.equal(paragraph.getAttribute('data-kind'), 'b')
		assert.equal(paragraph.getAttribute('hidden'), '')
		assert.equal(paragraph.getAttribute('aria-label'), 'Second')
		assert.equal(paragraph.getAttribute('title'), 'Explicit')
		// A handler never comes from data: the key is rejected and nothing is written.
		const errors: unknown[] = []
		const consoleError = console.error
		console.error = (...args: unknown[]) => {
			errors.push(args.at(-1))
		}
		try {
			;(root.querySelector('b') as unknown as HTMLElement).click()
		} finally {
			console.error = consoleError
		}
		assert.ok(
			errors.some((error) => error instanceof TypeError && /^MEEK113: /.test(error.message)),
			String(errors),
		)
		assert.equal(paragraph.hasAttribute('onclick'), false)
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

const joining = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const on = signal(true);
const color = signal<string | undefined>("color: red");
const rows = signal([{ id: "a", active: true }, { id: "b", active: false }]);
</script>
<template><div><article class="card" bind:class="on.value ? 'ring-4' : undefined" style="margin: 0;" bind:style="color.value">x</article><p bind:class="on.value && 'late'" class="first">y</p><ul><li each:of="rows.value" each:as="row" each:key="row.id" class="row" bind:class="row.active ? 'on' : ''">{row.id}</li></ul><component is="rows.value.length ? 'span' : 'em'" class="tag" bind:class="on.value ? 'lit' : null">z</component><button on:click="() => { on.value = !on.value; color.value = color.value ? undefined : 'color: blue'; rows.value = rows.value.map((row) => ({ ...row, active: !row.active })); }">t</button></div></template>`

test('class and style beside bind:class and bind:style write one attribute in SSR, hydration and updates', async () => {
	// Before 1.8, SSR wrote `class="card" class="ring-4"`: the browser kept the first one, and
	// hydration failed because the element's class was not the dynamic value.
	const { component, cleanup } = await load({ Joining: joining }, 'Joining')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.equal((rendered.html.match(/ class="/g) ?? []).length, 5, rendered.html)
		assert.match(rendered.html, /<article class="card ring-4" style="margin: 0; color: red"/)
		assert.match(rendered.html, /<p class="first late"/)
		assert.deepEqual(
			[...rendered.html.matchAll(/<li class="([^"]*)"/g)].map((match) => match[1]),
			['row on', 'row'],
		)
		assert.match(rendered.html, /<span class="tag lit"/)
		assert.doesNotMatch(rendered.html, /style="[^"]*"[^>]*style=/)
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const article = root.querySelector('article')!
		const button = root.querySelector('button') as unknown as HTMLElement
		button.click()
		// The dynamic value is gone: the static text stays as written.
		assert.equal(article.getAttribute('class'), 'card')
		assert.equal(declared(article, ['margin', 'color']), 'margin: 0px')
		assert.equal(root.querySelector('p')!.getAttribute('class'), 'first')
		assert.deepEqual(
			[...root.querySelectorAll('li')].map((item) => item.getAttribute('class')),
			['row', 'row on'],
		)
		assert.equal(root.querySelector('span')!.getAttribute('class'), 'tag')
		button.click()
		assert.equal(article.getAttribute('class'), 'card ring-4')
		assert.equal(declared(article, ['margin', 'color']), 'margin: 0px; color: blue')
		assert.equal(root.querySelector('span')!.getAttribute('class'), 'tag lit')
		release()
		// Released: the bindings no longer follow the signals.
		button.click()
		assert.equal(article.getAttribute('class'), 'card ring-4')
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('bind:class accepts nested arrays in SSR, hydration and updates', async () => {
	const source = `<script lang="ts">
import { signal, type ClassValue } from "@meekojs/meeko";
const classes = signal<ClassValue>(["card", false, ["rounded", null]]);
</script>
<template><div class="base" bind:class="classes.value">x</div><button on:click="() => classes.value = ['active', ['wide', undefined]]">t</button></template>`
	const { component, cleanup } = await load({ ClassArray: source }, 'ClassArray')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.match(rendered.html, /<div class="base card rounded"/)
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const element = root.querySelector('div')!
		assert.equal(element.getAttribute('class'), 'base card rounded')
		;(root.querySelector('button') as unknown as HTMLElement).click()
		assert.equal(element.getAttribute('class'), 'base active wide')
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('bind:class accepts clsx-style objects and arrays in SSR, hydration, updates and release', async () => {
	// Before 1.10 an object wrote class="[object Object]".
	const source = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const on = signal(true);
const size = signal<"sm" | "lg">("sm");
const attrs = signal<{ class: unknown; title: string }>({ class: { own: true }, title: "a" });
</script>
<template><div><p bind:class="{ active: on.value, idle: !on.value }">a</p><article class="card" bind:class="['round', { open: on.value }, [[size.value === 'lg' && 'wide']]]">b</article><span class="tag" bind:class="{ lit: on.value }" bind="attrs.value">c</span><component is="on.value ? 'em' : 'strong'" class="dyn" bind:class="{ on: on.value }">d</component><button on:click="() => { on.value = !on.value; size.value = 'lg' }">t</button></div></template>`
	const { component, cleanup } = await load({ ClassObject: source }, 'ClassObject')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.doesNotMatch(rendered.html, /object Object/)
		assert.match(rendered.html, /<p class="active"/)
		assert.match(rendered.html, /<article class="card round open"/)
		assert.match(rendered.html, /<span class="tag lit own"/)
		assert.match(rendered.html, /<em class="dyn on"/)
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		// Hydration compares with the same value: no mismatch.
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const classes = () => ['p', 'article', 'span', 'em, strong'].map((selector) => root.querySelector(selector)!.getAttribute('class'))
		assert.deepEqual(classes(), ['active', 'card round open', 'tag lit own', 'dyn on'])
		const button = root.querySelector('button') as unknown as HTMLElement
		button.click()
		assert.deepEqual(classes(), ['idle', 'card round wide', 'tag own', 'dyn'])
		button.click()
		assert.deepEqual(classes(), ['active', 'card round open wide', 'tag lit own', 'dyn on'])
		release()
		// Released: the bindings no longer follow the signals.
		button.click()
		assert.deepEqual(classes(), ['active', 'card round open wide', 'tag lit own', 'dyn on'])
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('hydration compares a class object with the server HTML and reports a difference', async () => {
	const source = `<template><p bind:class="{ server: true, client: false }">a</p></template>`
	const { component, cleanup } = await load({ ClassMismatch: source }, 'ClassMismatch')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.match(rendered.html, /<p class="server"/)
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html.replace('class="server"', 'class="other"')
		assert.throws(() => component.hydrate(root as unknown as Element, {}, rendered.state), /Hydration mismatch/)
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('bind:style accepts an object in SSR, hydration and updates', async () => {
	const source = `<script lang="ts">
import { signal, type StyleValue } from "@meekojs/meeko";
const styles = signal<StyleValue>({ backgroundColor: "red", "--space": "4px", opacity: 0.5, display: false });
</script>
<template><div style="margin: 0;" bind:style="styles.value">x</div><button on:click="() => styles.value = { color: 'blue', '--space': 8 }">t</button></template>`
	const { component, cleanup } = await load({ StyleObject: source }, 'StyleObject')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.match(rendered.html, /<div style="margin: 0; background-color: red; --space: 4px; opacity: 0.5"/)
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const element = root.querySelector('div')!
		assert.equal(element.getAttribute('style'), 'margin: 0; background-color: red; --space: 4px; opacity: 0.5')
		;(root.querySelector('button') as unknown as HTMLElement).click()
		assert.equal(declared(element, ['margin', 'background-color', 'opacity', 'color', '--space']), 'margin: 0px; color: blue; --space: 8')
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

/** The six orders of a static attribute, its `bind:` directive and `bind="obj"`, on any tag. */
const everyOrder = (first: string, second: string, third: string): string[][] => [
	[first, second, third],
	[first, third, second],
	[second, first, third],
	[second, third, first],
	[third, first, second],
	[third, second, first],
]

test('class and style join with bind:class, bind:style and bind="obj" in any order, in SSR, hydration, updates and release', async () => {
	// Before 1.8, with a spread the last of `class` and `bind:class` replaced the other one.
	const classes = everyOrder(`class="base"`, `bind:class="on.value ? 'lit' : undefined"`, `bind="attrs.value"`)
	const styles = everyOrder(`style="margin: 0;"`, `bind:style="on.value ? 'color: red' : undefined"`, `bind="attrs.value"`)
	const elements = classes.map((order, index) => `<p k="${index}" ${order.join(' ')}>x</p>`).join('')
	const tags = classes.map((order, index) => `<component is="on.value ? 'em' : 'span'" k="${index}" ${order.join(' ')}>x</component>`).join('')
	const styled = styles.map((order, index) => `<b k="${index}" ${order.join(' ')}>x</b>`).join('')
	const source = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const on = signal(true);
const attrs = signal<{ class?: string; style?: string; title: string }>({ class: "own", style: "padding: 0", title: "a" });
</script>
<template><div>${elements}${tags}${styled}<button on:click="() => on.value = !on.value">t</button><i on:click="() => attrs.value = { title: 'b' }">o</i></div></template>`
	const { component, cleanup } = await load({ Orders: source }, 'Orders')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.deepEqual(
			[...rendered.html.matchAll(/<(?:p|em)\b[^>]*? class="([^"]*)"/g)].map((match) => match[1]),
			Array<string>(12).fill('base lit own'),
			rendered.html,
		)
		assert.deepEqual(
			[...rendered.html.matchAll(/<b\b[^>]*? style="([^"]*)"/g)].map((match) => match[1]),
			Array<string>(6).fill('padding: 0; margin: 0; color: red'),
			rendered.html,
		)
		assert.doesNotMatch(rendered.html, /class="[^"]*"[^>]*class=|style="[^"]*"[^>]*style=/)
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const classOf = (selector: string): Array<string | null> => [...root.querySelectorAll(selector)].map((item) => item.getAttribute('class'))
		const styleOf = (): string[] => [...root.querySelectorAll('b')].map((item) => declared(item, ['padding', 'margin', 'color']))
		const toggle = root.querySelector('button') as unknown as HTMLElement
		toggle.click()
		assert.deepEqual(classOf('p, span'), Array<string>(12).fill('base own'))
		assert.deepEqual(styleOf(), Array<string>(6).fill('padding: 0px; margin: 0px'))
		;(root.querySelector('i') as unknown as HTMLElement).click()
		assert.deepEqual(classOf('p, span'), Array<string>(12).fill('base'))
		assert.deepEqual(styleOf(), Array<string>(6).fill('margin: 0px'))
		toggle.click()
		assert.deepEqual(classOf('p, em'), Array<string>(12).fill('base lit'))
		assert.deepEqual(styleOf(), Array<string>(6).fill('margin: 0px; color: red'))
		release()
		// Released: the single binding no longer follows the signals.
		toggle.click()
		assert.deepEqual(classOf('p'), Array<string>(6).fill('base lit'))
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('a static attribute beside its bind: directive is MEEK133: the directive wins in any order, with no hydration mismatch', async () => {
	// Before 1.8, SSR wrote both and the browser kept the first: `id="a" bind:id="b"` failed to hydrate.
	const source = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const on = signal(true);
const id = signal("dynamic");
</script>
<template><div>
<p k="1" id="fixed" bind:id="id.value">x</p>
<p k="2" bind:title="id.value" title="fixed">x</p>
<input k="3" disabled bind:disabled="!on.value" />
<input k="4" value="fixed" bind:value="id.value" />
<svg k="5" viewBox="0 0 1 1" bind:viewBox="on.value ? '0 0 2 2' : '0 0 3 3'"></svg>
<a k="6" data-x="fixed" bind:data-x="id.value" bind="{ title: 'spread' }">x</a>
<component is="on.value ? 'em' : 'span'" k="7" id="fixed" bind:id="id.value">x</component>
<button on:click="() => { on.value = !on.value; id.value = 'changed'; }">t</button>
</div></template>`
	const warnings = compile(source, 'Replaced.meeko').warnings ?? []
	assert.deepEqual(
		warnings.map((warning) => [warning.code, warning.severity, source.slice(warning.location.offset).split(/[= ]/, 1)[0]]),
		[
			['MEEK133', 'warning', 'id'],
			['MEEK133', 'warning', 'title'],
			['MEEK133', 'warning', 'disabled'],
			['MEEK133', 'warning', 'value'],
			['MEEK133', 'warning', 'viewBox'],
			['MEEK133', 'warning', 'data-x'],
			['MEEK133', 'warning', 'id'],
		],
	)
	assert.match(warnings[0]!.message, /id está escrito como texto y con bind:id: sólo vale bind:id/)
	const { component, cleanup } = await load({ Replaced: source }, 'Replaced')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.equal((rendered.html.match(/ id="/g) ?? []).length, 2, rendered.html)
		assert.doesNotMatch(rendered.html, /="fixed"/)
		assert.match(rendered.html, /<p k="1" id="dynamic"/)
		assert.match(rendered.html, /<p k="2" title="dynamic"/)
		assert.doesNotMatch(rendered.html, /<input k="3" disabled/)
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		;(root.querySelector('button') as unknown as HTMLElement).click()
		assert.equal(root.querySelector("p[k='1']")!.getAttribute('id'), 'changed')
		assert.equal(root.querySelector("input[k='3']")!.hasAttribute('disabled'), true)
		assert.equal(root.querySelector('a')!.getAttribute('data-x'), 'changed')
		assert.equal(root.querySelector('span')!.getAttribute('id'), 'changed')
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
	// `class` and `style` join and a component's props are MEEK090: neither is this warning.
	assert.deepEqual(compile(`<template><p class="a" bind:class="'b'" style="color: red" bind:style="'margin: 0'">x</p></template>`, 'Joined.meeko').warnings ?? [], [])
	// `meeko check`, which the editor shares, reports it too.
	const checked = await checkAll({ 'Check.meeko': `<template><p id="a" bind:id="'b'">x</p></template>` }, ['Check'])
	assert.ok(
		checked.Check!.some((item) => item.startsWith('MEEK133@')),
		checked.Check!.join('\n'),
	)
})

test('bind="obj" rejects handler keys in SSR and in the type check', async () => {
	const handler = `<script lang="ts">const attrs = { onClick: "alert(1)", title: "x" };</script><template><p bind="attrs">x</p></template>`
	const { component, cleanup } = await load({ Handler: handler }, 'Handler')
	try {
		assert.throws(
			() => component.renderToString({}),
			(error: unknown) => error instanceof TypeError && /^MEEK113: /.test(error.message),
		)
	} finally {
		await cleanup()
	}
	const source = (script: string, template: string): string => `<script lang="ts">\n${script}\n</script>\n<template>${template}</template>`
	const files = {
		'Handler.meeko': source(`const attrs = { onclick: "alert(1)" };`, `<p bind="attrs">x</p>`),
		'Unknown.meeko': source('', `<p bind="{ href: '/x', title: 'x' }">x</p>`),
		'Value.meeko': source('', `<p bind="{ title: { text: 'x' } }">x</p>`),
		'Valid.meeko': source(`import type { ElementAttributes } from "@meekojs/meeko";\nconst attrs: ElementAttributes<"a"> = { href: "/x", "data-id": 1, hidden: false };\nconst props = defineProps<{ to?: string }>();`, `<a bind="attrs">x</a><a bind="props.to ? { href: props.to } : undefined">y</a><x-card bind="{ anything: 'goes' }"></x-card>`),
		'Union.meeko': source(`const props = defineProps<{ href?: string }>();`, `<component is="props.href ? 'a' : 'button'" bind="{ href: props.href, type: 'button', colspan: 2 }">x</component>`),
		// The rest of a union of props, one member per route: each member is checked by its own keys.
		'Members.meeko': source(`const { to, ...rest } = defineProps<{ to: "/a"; title?: string } | { to: "/b"; title?: string } | { to: "/c"; title: string; hidden?: boolean }>();`, `<a bind="rest">x</a>`),
		'MemberKey.meeko': source(`const { to, ...rest } = defineProps<{ to: "/a"; title: string } | { to: "/b"; colspan: number }>();`, `<a bind="rest">x</a>`),
	}
	const result = await checkAll(files, ['Handler', 'Unknown', 'Value', 'Valid', 'Union', 'Members', 'MemberKey'])
	assert.deepEqual(result['Members'], [])
	assert.equal(result['MemberKey']!.length, 1, String(result['MemberKey']))
	assert.match(result['MemberKey']![0]!, /MEEK113@\d+ colspan no es un atributo de la etiqueta/)
	assert.deepEqual(
		result['Handler']!.map((item) => item.replace(/@\d+/, '')),
		['MEEK113 bind no admite claves on*; usa on:evento'],
	)
	assert.deepEqual(result['Unknown'], [`MEEK113@${files['Unknown.meeko'].indexOf('href:')} href no es un atributo de la etiqueta`])
	assert.equal(result['Value']!.length, 1, String(result['Value']))
	assert.match(result['Value']![0]!, /^TS2322@/)
	assert.deepEqual(result['Valid'], [])
	assert.deepEqual(result['Union'], [`MEEK113@${files['Union.meeko'].indexOf('colspan')} colspan no es un atributo de la etiqueta`])
})

const card = `<script lang="ts">
const props = defineProps<{ title: string; tone?: "info" | "warn"; count?: number }>();
const snippets = defineSnippets<{ default?: [] }>();
</script>
<template><article class="card" bind:data-tone="props.tone">{props.title}:{props.count ?? 0}<render snippet="snippets.default" /></article></template>`

test('bind="obj" on a component passes props, below the explicit ones, and follows the object', async () => {
	const parent = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import * as Card from "./Card.meeko";
const card = signal<{ title: string; tone?: "info" | "warn"; count?: number }>({ title: "Hola", tone: "info", count: 1 });
</script>
<template><main><Card bind="card.value" bind:count="5" /><component is="Card" bind="card.value">dentro</component><i on:click="() => card.value = { title: 'Adiós', count: 2 }"></i></main></template>`
	const { component, cleanup } = await load({ Card: card, Parent: parent }, 'Parent')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		const root = window.document.createElement('main')
		root.innerHTML = rendered.html
		const cards = (): string[] => [...root.querySelectorAll('article')].map((item) => `${item.getAttribute('data-tone')}|${item.textContent}`)
		assert.deepEqual(cards(), ['info|Hola:5', 'info|Hola:1dentro'])
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const first = root.querySelector('article')
		;(root.querySelector('i') as unknown as HTMLElement).click()
		assert.deepEqual(cards(), ['null|Adiós:5', 'null|Adiós:2dentro'])
		// New props reach the mounted child in place.
		assert.equal(root.querySelector('article'), first)
		release()
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
	const files = {
		'Card.meeko': card,
		'Unknown.meeko': `<script lang="ts">import * as Card from "./Card.meeko";</script><template><Card bind="{ title: 'x', size: 2 }" /></template>`,
		'Handler.meeko': `<script lang="ts">import * as Card from "./Card.meeko";\nconst extra = { title: "x", onSave: () => {} };</script><template><Card bind="extra" /></template>`,
		'Missing.meeko': `<script lang="ts">import * as Card from "./Card.meeko";\nconst extra = { title: "x" };\nconst partial: { count: number } = { count: 1 };</script><template><Card bind="extra" /><Card bind="partial" /></template>`,
		// The rest of a union of props, one member per route: each member is checked by its own keys.
		'Members.meeko': `<script lang="ts">import * as Card from "./Card.meeko";\nconst { to, ...rest } = defineProps<{ to: "/a"; title: "a"; tone?: "info" } | { to: "/b"; title: "b"; tone?: "warn" } | { to: "/c"; title: string; count: number }>();</script><template><Card bind="rest" /></template>`,
		'MemberKey.meeko': `<script lang="ts">import * as Card from "./Card.meeko";\nconst { to, ...rest } = defineProps<{ to: "/a"; title: string; count: number } | { to: "/b"; title: string; size: number }>();</script><template><Card bind="rest" /></template>`,
	}
	const result = await checkAll(files, ['Unknown', 'Handler', 'Missing', 'Members', 'MemberKey'])
	assert.deepEqual(result['Members'], [])
	assert.deepEqual(result['MemberKey'], [`MEEK113@${files['MemberKey.meeko'].indexOf('rest" />')} size no es una prop del componente`])
	assert.deepEqual(result['Unknown'], [`MEEK113@${files['Unknown.meeko'].indexOf('size')} size no es una prop del componente`])
	assert.deepEqual(
		result['Handler']!.map((item) => item.replace(/@\d+/, '')),
		['MEEK113 bind no admite claves on*; usa on:evento'],
	)
	// The spread gives the required title; without it, the tag reports the missing prop.
	assert.equal(result['Missing']!.length, 1, String(result['Missing']))
	assert.match(result['Missing']![0]!, /title/)
})

test('bind="obj" needs an object and stays an attribute on a custom element', () => {
	const source = (template: string): string => `<script lang="ts">const x = {};</script>\n<template>${template}</template>`
	const bare = source(`<p bind>x</p>`)
	assertCompileError(bare, 'MEEK113', bare.indexOf('bind>'))
	const empty = source(`<p bind="">x</p>`)
	assertCompileError(empty, 'MEEK113', empty.indexOf('bind='))
	const template = source(`<template bind="x"><p>x</p></template>`)
	assertCompileError(template, 'MEEK113', template.indexOf('bind='))
	// On a custom element `bind` stays a plain attribute, as `html` and `model` do.
	assert.match(compile(source(`<x-card bind="x"></x-card>`), 'Custom.meeko').code, /" bind=\\"x\\""/)
})

const panel = `<script lang="ts">
import { signal } from "@meekojs/meeko";
const props = defineProps<{ title: string }>();
const snippets = defineSnippets<{ default: [] }>();
const opened = signal(0);
</script>
<template><aside class="panel" on:click="() => opened.value++"><h2>{props.title}</h2><render snippet="snippets.default" /><em>{opened.value}</em></aside></template>`

test('<component is> with a tag or a component renders each, and swaps one for the other', async () => {
	const host = `<script lang="ts">
import { signal } from "@meekojs/meeko";
import type { Component } from "@meekojs/meeko";
import * as Panel from "./Panel.meeko";
const kind = signal<"section" | "panel" | "article">("section");
const text = signal("Uno");
const view = (): "section" | "article" | Component<{ title: string }> => kind.value === "panel" ? Panel : kind.value;
</script>
<template><main><component is="view()" class="box" bind:title="text.value" on:click="() => text.value += '!'"><b class="text">{text.value}</b></component><i class="section" on:click="() => kind.value = 'section'"></i><i class="article" on:click="() => kind.value = 'article'"></i><i class="panel" on:click="() => kind.value = 'panel'"></i></main></template>`
	const { component, cleanup } = await load({ Panel: panel, Host: host }, 'Host')
	const window = new Window()
	try {
		const rendered = component.renderWithState({})
		assert.match(rendered.html, /^<main><!--mc1--><section class="box" title="Uno" data-meeko="0"><!--ms0--><b class="text" data-meeko="1">Uno<\/b><!--\/m--><\/section><!--\/m-->/)
		const root = window.document.createElement('main')
		window.document.body.appendChild(root)
		root.innerHTML = rendered.html
		const release = component.hydrate(root as unknown as Element, {}, rendered.state)
		const click = (selector: string): void => (root.querySelector(selector) as unknown as HTMLElement).click()
		const bold = root.querySelector('b.text')
		click('.box')
		assert.equal(root.querySelector('.box')?.getAttribute('title'), 'Uno!')
		assert.equal(bold?.textContent, 'Uno!')
		// Tag to tag: the content moves with its nodes.
		click('i.article')
		assert.equal(root.querySelector('.box')?.localName, 'article')
		assert.equal(root.querySelector('b.text'), bold)
		// Tag to component: the props and the default snippet go to the component.
		click('i.panel')
		assert.equal(root.querySelector('.box'), null)
		assert.equal(root.querySelector('aside h2')?.textContent, 'Uno!')
		assert.equal(root.querySelector('aside b.text')?.textContent, 'Uno!')
		click('aside')
		assert.equal(root.querySelector('aside em')?.textContent, '1')
		// Component to tag: the element comes back with its content, live.
		click('i.section')
		assert.equal(root.querySelector('aside'), null)
		assert.equal(root.querySelector('.box')?.localName, 'section')
		click('.box')
		assert.equal(root.querySelector('b.text')?.textContent, 'Uno!!')
		release()
		// SSR of the component.
		const panelHost = host.replace(`signal<"section" | "panel" | "article">("section")`, `signal<"section" | "panel" | "article">("panel")`)
		const second = await load({ Panel: panel, Host: panelHost }, 'Host')
		try {
			const html = second.component.renderToString({})
			assert.match(html, /<!--mc1--><aside class="panel" data-meeko="0"><h2 data-meeko="1">/)
			assert.match(html, /<b class="text"[^>]*>/)
		} finally {
			await second.cleanup()
		}
	} finally {
		window.happyDOM.abort()
		await cleanup()
	}
})

test('<component is> that may be a tag or a component checks what only one of them accepts', async () => {
	const files = {
		'Panel.meeko': panel,
		'FooterPanel.meeko': `<script lang="ts">
const props = defineProps<{ title: string; colspan?: number }>();
const snippets = defineSnippets<{ default: []; footer?: [] }>();
</script>
<template><aside>{props.title}{props.colspan}<render snippet="snippets.default" /><render snippet="snippets.footer" /></aside></template>`,
		'Mixed.meeko': `<script lang="ts">
import * as FooterPanel from "./FooterPanel.meeko";
const props = defineProps<{ link: boolean }>();
const view = (): "section" | typeof FooterPanel => props.link ? "section" : FooterPanel;
</script>
<template><component is="view()" bind:title="'x'" bind:colspan="2" aria-label="x"><snippet name="footer">f</snippet>x</component></template>`,
		'Tags.meeko': `<script lang="ts">
const props = defineProps<{ as: "section" | "article" }>();
</script>
<template><component is="props.as" aria-label="x" bind:data-id="1">x</component></template>`,
		'Components.meeko': `<script lang="ts">
import * as Panel from "./Panel.meeko";
const props = defineProps<{ title: string }>();
const view = Panel;
</script>
<template><component is="view" bind:title="props.title">x</component></template>`,
		'LabelledPanel.meeko': `<script lang="ts">
const props = defineProps<{ title: string; "aria-label"?: string; "data-id"?: number }>();
</script>
<template><aside bind:aria-label="props['aria-label']" bind:data-id="props['data-id']">{props.title}</aside></template>`,
		// Since 1.8 aria-* and data-* are props here too, as on the tag: the component must declare them.
		'Declared.meeko': `<script lang="ts">
import * as LabelledPanel from "./LabelledPanel.meeko";
const props = defineProps<{ link: boolean }>();
const view = (): "section" | typeof LabelledPanel => props.link ? "section" : LabelledPanel;
</script>
<template><component is="view()" bind:title="'x'" aria-label="x" bind:data-id="1" /></template>`,
	}
	const result = await checkAll(files, ['Mixed', 'Tags', 'Components', 'Declared'])
	const mixed = files['Mixed.meeko']
	assert.deepEqual(
		result['Mixed']!.map((item) => item.replace(/^(\S+)@(\d+)/, (_, code: string, at: string) => `${code}@${mixed.slice(Number(at), Number(at) + 10)}`)).sort(),
		[
			"TS2353@aria-label Object literal may only specify known properties, and '\"aria-label\"' does not exist in type '{ title: string; colspan?: number | undefined; } & ExtraProps'.",
			'MEEK112@footer">f< <snippet> sólo vale si is es un componente',
			'MEEK112@bind:colsp colspan no se aplica a ninguna etiqueta posible de is: Meeko no lo escribiría nunca; quítalo o añade a is una etiqueta que lo admita',
		].sort(),
	)
	assert.deepEqual(result['Tags'], [])
	assert.deepEqual(result['Components'], [])
	assert.deepEqual(result['Declared'], [])
})

test('<component is> with a component accepts children as its snippets', async () => {
	const parent = `<script lang="ts">
import * as Panel from "./Panel.meeko";
</script>
<template><component is="Panel" bind:title="'Hola'"><p class="inside">dentro</p></component></template>`
	const { component, cleanup } = await load({ Panel: panel, Parent: parent }, 'Parent')
	try {
		assert.match(component.renderToString({}), /^<!--mc0--><aside class="panel" data-meeko="0"><h2 data-meeko="1">Hola<\/h2><!--ms0--><p class="inside">dentro<\/p><!--\/m-->/)
	} finally {
		await cleanup()
	}
})

test('bind="obj" compares attribute names without case: data-meeko* stays reserved and the explicit binding wins', async () => {
	const { spreadEntries } = (await import(pathToFileURL(resolve('src/app/runtime/dynamic-tag.ts')).href)) as typeof dynamic_tag_tsTypes
	const spread = (value: Record<string, unknown>, excluded: readonly string[], explicit?: { class?: string; style?: unknown }) => spreadEntries('div', value as never, excluded, explicit)
	assert.throws(
		() => spread({ 'Data-Meeko': '0' }, []),
		(error: unknown) => error instanceof TypeError && /^MEEK113: .*data-meeko\* está reservado/.test(error.message),
	)
	assert.throws(() => spread({ 'DATA-MEEKO-ID': '0' }, []), /MEEK113/)
	// `bind:id` next to an `ID` key: one attribute, the explicit one.
	assert.deepEqual(spread({ ID: 'from-object', Title: 't' }, ['id']), [['Title', 't']])
	// `Class` and `Style` join the explicit ones instead of writing a second attribute.
	assert.deepEqual(spread({ Class: 'b', STYLE: 'color: red' }, [], { class: 'a', style: 'margin: 0' }), [
		['class', 'a b'],
		['style', 'color: red; margin: 0'],
	])
})
