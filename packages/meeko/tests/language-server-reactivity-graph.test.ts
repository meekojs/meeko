import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { after, before, describe, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { createConnection, createProtocolConnection, DidOpenTextDocumentNotification, InitializedNotification, InitializeRequest, ShutdownRequest, StreamMessageReader, StreamMessageWriter } from 'vscode-languageserver/node'

import type { LanguageProject, OpenedComponent } from './language-server-workspace.ts'

import { reactivityDependencies, ReactivityDependenciesRequest } from '../src/language-server/reactivity-graph.ts'
import { startLanguageServer } from '../src/language-server/server.ts'
import { languageProject } from './language-server-workspace.ts'

const graph = `<script lang="ts">
import { computed, effect, signal, untrack } from "@meekojs/meeko";

const price = signal(2);
const units = signal(3);
const hidden = signal(1);
const written = signal(0);
const clicked = signal(0);
const mounted = signal(0);
const later = signal(0);
const timed = signal(0);
const rate = signal(21);

const subtotal = computed(() => price.value * units.value);
const withTax = (): number => subtotal.value * (1 + rate.value / 100);
const total = computed(withTax);
const masked = computed(() => untrack(() => hidden.value) + [1].map((item) => item * units.value).length);

const stop = effect(() => {
  written.value = total.value;
  const onTimer = () => clicked.value;
  setTimeout(() => timed.value);
  void refreshLater();
});

async function refreshLater(): Promise<void> {
  await Promise.resolve(mounted.value);
  console.log(later.value);
}

onMounted(() => {
  console.log(clicked.value, stop);
});
</script>
<template>
  <p>{total.value}</p>
  <p bind:title="withTax()">{masked.value}</p>
  <button on:click="() => clicked.value = subtotal.value">{written.value}</button>
</template>
`

const loop = `<script lang="ts">
import { computed, signal } from "@meekojs/meeko";
const seed = signal(1);
const first = computed((): number => seed.value + second.value);
const second = computed((): number => first.value);
</script>
<template><p>{second.value}</p></template>
`

const resources = `<script lang="ts">
import { computed, signal } from "@meekojs/meeko";

const tab = signal("open");
const page = signal(1);
const ready = signal(true);
const label = signal("list");

const list = useApi("/api/items", () => ({ query: { page: page.value } }));
const by = useApi("/api/items", { query: { tab, page: page.value, label: label.value } }, { enabled: ready });
const { data } = useApi("/api/items", { query: { tab } });
const count = computed(() => list.data.value?.length ?? 0);
</script>
<template>
  <MeekoAwait for="by"><p>{count.value}</p></MeekoAwait>
  <p>{data.value?.length}</p>
  <input model="label" />
</template>
`

const api = `export type Items = string[]
declare global {
	function useApi(path: string, input?: unknown, options?: { enabled?: unknown }): { readonly data: import('@meekojs/meeko').ReadonlySignal<Items | null>; refresh(): Promise<void> }
}
`

interface Case {
	readonly name: string
	readonly file: string
	/** Text where the cursor goes. */
	readonly cursor: string
	readonly dependencies: readonly string[]
	readonly dependents: readonly string[]
}

const cases: readonly Case[] = [
	{
		name: 'a signal reaches computed values, effects and template expressions, through calls',
		file: 'Graph.meeko',
		cursor: 'price = signal',
		dependencies: [],
		dependents: ['subtotal', 'total', 'effect', 'total.value', 'withTax()'],
	},
	{
		name: 'a computed lists its dependencies transitively, from any of its uses',
		file: 'Graph.meeko',
		cursor: 'value}</p>',
		dependencies: ['price', 'units', 'rate', 'subtotal'],
		dependents: ['effect', 'total.value'],
	},
	{
		name: 'writes, deferred callbacks and reads after an await are not dependencies of an effect',
		file: 'Graph.meeko',
		cursor: 'setTimeout',
		dependencies: ['price', 'units', 'mounted', 'rate', 'subtotal', 'total'],
		dependents: [],
	},
	{ name: 'the stop function selects its effect', file: 'Graph.meeko', cursor: 'stop);', dependencies: ['price', 'units', 'mounted', 'rate', 'subtotal', 'total'], dependents: [] },
	{ name: 'untrack is skipped and array callbacks are followed', file: 'Graph.meeko', cursor: 'masked =', dependencies: ['units'], dependents: ['masked.value'] },
	{ name: 'an untracked read has no dependents', file: 'Graph.meeko', cursor: 'hidden =', dependencies: [], dependents: [] },
	{ name: 'a write and an event handler do not depend on the value', file: 'Graph.meeko', cursor: 'clicked =', dependencies: [], dependents: [] },
	{ name: 'a written signal keeps only its readers', file: 'Graph.meeko', cursor: 'written.value = total', dependencies: [], dependents: ['written.value'] },
	{ name: 'a cycle is walked once', file: 'Loop.meeko', cursor: 'first = computed', dependencies: ['seed', 'second'], dependents: ['second', 'second.value'] },
	{ name: 'a resource depends on what its input function reads', file: 'Resources.meeko', cursor: 'list.data', dependencies: ['page'], dependents: ['count', 'count.value'] },
	{ name: 'a resource depends on the signals it receives, not on values read once', file: 'Resources.meeko', cursor: 'by = useApi', dependencies: ['tab', 'ready'], dependents: ['by'] },
	{ name: 'a destructured signal of a resource is a value', file: 'Resources.meeko', cursor: 'data.value?.length}', dependencies: ['tab'], dependents: ['data.value?.length'] },
	{ name: 'model reads the signal it binds', file: 'Resources.meeko', cursor: 'label = signal', dependencies: [], dependents: ['label'] },
]

describe('language server: reactivity dependencies', () => {
	let workspace: LanguageProject
	const opened = new Map<string, OpenedComponent>()

	before(async () => {
		workspace = await languageProject('lsp-reactivity-graph-', { 'Graph.meeko': graph, 'Loop.meeko': loop, 'Resources.meeko': resources, 'api.d.ts': api })
		for (const file of ['Graph.meeko', 'Loop.meeko', 'Resources.meeko']) opened.set(file, await workspace.open(file))
	})

	after(async () => {
		await workspace?.dispose()
	})

	for (const { name, file, cursor, dependencies, dependents } of cases) {
		test(name, () => {
			const component = opened.get(file)!
			const found = reactivityDependencies(component, component.at(cursor))
			assert.ok(found, `nothing at ${cursor}`)
			const texts = (ranges: typeof found.dependencies) => ranges.map((range) => component.document.getText(range))
			assert.deepEqual({ dependencies: texts(found.dependencies), dependents: texts(found.dependents) }, { dependencies, dependents })
		})
	}

	test('there is no answer away from reactive values and effects', () => {
		const component = opened.get('Graph.meeko')!
		for (const cursor of ['import {', 'withTax = ', '<button']) assert.equal(reactivityDependencies(component, component.at(cursor)), null, cursor)
	})

	test('the server announces the request and answers it for the open text', async () => {
		const clientToServer = new PassThrough()
		const serverToClient = new PassThrough()
		const server = createConnection(new StreamMessageReader(clientToServer), new StreamMessageWriter(serverToClient))
		const client = createProtocolConnection(new StreamMessageReader(serverToClient), new StreamMessageWriter(clientToServer))
		startLanguageServer(server)
		server.listen()
		client.listen()
		try {
			const initialized = await client.sendRequest(InitializeRequest.type, { processId: null, rootUri: pathToFileURL(workspace.root).href, capabilities: {}, initializationOptions: { trusted: false, warmup: false } })
			assert.equal((initialized.capabilities.experimental as { meeko: { reactivityDependencies?: boolean } }).meeko.reactivityDependencies, true)
			await client.sendNotification(InitializedNotification.type, {})
			const uri = pathToFileURL(workspace.file('Loop.meeko')).href
			await client.sendNotification(DidOpenTextDocumentNotification.type, { textDocument: { uri, languageId: 'meeko', version: 1, text: loop } })
			const answer = await client.sendRequest(ReactivityDependenciesRequest, { textDocument: { uri }, position: opened.get('Loop.meeko')!.at('seed = signal') })
			assert.deepEqual([answer?.dependencies.length, answer?.dependents.length], [0, 3])
			await client.sendRequest(ShutdownRequest.type)
		} finally {
			client.dispose()
			server.dispose()
		}
	})
})
