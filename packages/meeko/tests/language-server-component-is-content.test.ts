import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { LanguageProject } from './language-server-workspace.ts'

import { componentDiagnostics } from '../src/language-server/diagnostics.ts'
import { hover } from '../src/language-server/features.ts'
import { languageProject } from './language-server-workspace.ts'

const panel = `<script lang="ts">
const props = defineProps<{ title: string }>();
const snippets = defineSnippets<{ default: []; actions?: [close: () => void] }>();
</script>
<template><aside>{props.title}<render snippet="snippets.default" /><render snippet="snippets.actions" args="() => {}" /></aside></template>
`

const plain = `<script lang="ts">
const props = defineProps<{ title: string }>();
</script>
<template><aside>{props.title}</aside></template>
`

const frame = `<script lang="ts">
import type { Component } from "@meekojs/meeko";
const props = defineProps<{ dialog: Component<{ title: string }, { default: []; actions?: [close: () => void] }>; plain: Component<{ title: string }> }>();
</script>
<template><component is="props.dialog" bind:title="'x'"><p>dentro</p><snippet name="actions" params="close"><button type="button" on:click="close">c</button></snippet></component></template>
`

const frameBad = `<script lang="ts">
import type { Component } from "@meekojs/meeko";
const props = defineProps<{ dialog: Component<{ title: string }, { default: []; actions?: [close: () => void] }>; plain: Component<{ title: string }> }>();
</script>
<template><component is="props.dialog" bind:title="'x'"><snippet name="actions" params="close"><button type="button" on:click="() => close(1)">c</button></snippet>x<snippet name="nope">n</snippet></component><component is="props.dialog" bind:title="'x'" /><component is="props.plain" bind:title="'x'"><p>dentro</p></component></template>
`

const uses = `<script lang="ts">
import * as Panel from "./Panel.meeko";
import * as Plain from "./Plain.meeko";
import * as Frame from "./Frame.meeko";
</script>
<template><Frame bind:dialog="Panel" bind:plain="Plain" /><Frame bind:dialog="Plain" bind:plain="Plain" /></template>
`

describe('language server: content of <component is> typed by Component<Props, Snippets>', () => {
	let workspace: LanguageProject

	before(async () => {
		workspace = await languageProject('lsp-component-is-content-', { 'Panel.meeko': panel, 'Plain.meeko': plain, 'Frame.meeko': frame, 'FrameBad.meeko': frameBad, 'Uses.meeko': uses })
	})

	after(async () => {
		await workspace?.dispose()
	})

	/** `code text` of the diagnostics of a component, sorted; TS2591 comes from the test project, without Node types. */
	async function diagnosticsOf(name: string): Promise<string[]> {
		const context = await workspace.open(name)
		const diagnostics = await componentDiagnostics(workspace.project, context.document, workspace.file(name), context.locate)
		return diagnostics
			.filter((item) => item.code !== 'TS2591')
			.map((item) => `${String(item.code)} ${context.document.getText(item.range)}`)
			.sort()
	}

	test('the content of a Component<Props, Snippets> checks like the tag of the component', async () => {
		assert.deepEqual(await diagnosticsOf('Frame.meeko'), [])
		const context = await workspace.open('Frame.meeko')
		const value = (hover(context, context.at('close">c', 0))?.contents as { value: string }).value
		assert.match(value, /close: \(\) => void/)
	})

	test('the editor reports the same errors as meeko check', async () => {
		const shown = await diagnosticsOf('FrameBad.meeko')
		assert.ok(
			shown.some((item) => item.startsWith('TS2554 1')),
			shown.join('\n'),
		)
		assert.ok(
			shown.some((item) => item.startsWith('TS2353 nope')),
			shown.join('\n'),
		)
		assert.ok(
			shown.some((item) => item.startsWith('TS2741 <component')),
			shown.join('\n'),
		)
		assert.ok(
			shown.some((item) => item === 'TS2322 <p'),
			shown.join('\n'),
		)
		const context = await workspace.open('FrameBad.meeko')
		const diagnostics = await componentDiagnostics(workspace.project, context.document, workspace.file('FrameBad.meeko'), context.locate)
		const messages = diagnostics.map((item) => (typeof item.message === 'string' ? item.message : item.message.value))
		assert.ok(
			messages.some((message) => message.includes('Component<Props> declares no snippets')),
			messages.join('\n'),
		)
		// Plain has no defineSnippets, so it does not fit the prop; Panel does.
		const opened = await workspace.open('Uses.meeko')
		const errors = (await componentDiagnostics(workspace.project, opened.document, workspace.file('Uses.meeko'), opened.locate)).filter((item) => item.code !== 'TS2591')
		assert.deepEqual(
			errors.map((item) => `${String(item.code)} ${opened.document.offsetAt(item.range.start)}`),
			[`TS2322 ${opened.offset('dialog="Plain"')}`],
		)
	})
})
