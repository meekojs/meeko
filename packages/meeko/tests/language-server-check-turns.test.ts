import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { DidChangeTextDocumentNotification } from 'vscode-languageserver/node'

import { componentDiagnostics } from '../src/language-server/diagnostics.ts'
import { MeekoProject } from '../src/language-server/project.ts'
import { withClient } from './language-server-client.ts'
import { languageProject, locateOnDisk } from './language-server-workspace.ts'

/** Statements whose types take TypeScript some work each. */
const costly = (names: readonly string[]): string =>
	`type Count<Name extends string, N extends number, Items extends unknown[] = []> = Items['length'] extends N ? { name: Name; total: N } : Count<Name, N, [...Items, 0]>
${names.map((name) => `const ${name}: Count<'${name}', 300>['total'] = 300`).join('\n')}`

test('the check of a component gives way between its statements', async () => {
	const names = ['a', 'b', 'c', 'd', 'e', 'f']
	const server = '<script server lang="ts">\nexport const loaded = 1\n</script>\n'
	const workspace = await languageProject('lsp-check-turns-', { 'app/pages/index.meeko': `${server}<script lang="ts">\n${costly(names)}\n</script>\n<template><p>{a}</p></template>\n` })
	try {
		const { document } = await workspace.open('app/pages/index.meeko')
		const done: number[] = []
		await componentDiagnostics(workspace.project, document, workspace.file('app/pages/index.meeko'), locateOnDisk, undefined, async () => {
			done.push(workspace.project.service.getProgram()!.getInstantiationCount())
		})
		const steps = done.map((count, index) => count - (done[index - 1] ?? 0))
		assert.ok(steps.filter((count) => count > 1000).length >= names.length, steps.join())
	} finally {
		await workspace.dispose()
	}
})

test('a component checked in turns has the same diagnostics as in one go', async () => {
	const page = `<script server lang="ts">
export const total: string = 1
// @ts-expect-error nothing fails below
export const fine = 1
missingInServer()
</script>
<script lang="ts">
/** @deprecated Use another one. */
function old(): void {}
old()
const wrong: number = 'x'
const same = 1
const same = 2
function unreachable(): number {
	return 1
	console.log(wrong)
}
// @ts-expect-error it fails
const expected: number = 'x'
// @ts-expect-error nothing fails below
const unexpected: number = 1
</script>
<template>
	<p bind:title="missing">{expected + unexpected + same}</p>
	<button on:click="() => unreachable('x')">{total.nope}</button>
</template>
`
	const workspace = await languageProject('lsp-check-same-', { 'app/pages/index.meeko': page })
	try {
		const { document } = await workspace.open('app/pages/index.meeko')
		const check = (turn?: () => Promise<void>) => componentDiagnostics(workspace.project, document, workspace.file('app/pages/index.meeko'), locateOnDisk, undefined, turn)
		const inTurns = await check(async () => undefined)
		// Another text for TypeScript, so that nothing of the first check is reused.
		workspace.project.setDocument(workspace.file('app/pages/index.meeko'), `${page}\n`)
		workspace.project.setDocument(workspace.file('app/pages/index.meeko'), page)
		const inOneGo = await check()
		assert.ok(inOneGo.length > 5, JSON.stringify(inOneGo))
		assert.deepEqual(inTurns, inOneGo)
	} finally {
		await workspace.dispose()
	}
})

test('a check stops when the text changes, and only the last one goes on', async () => {
	const gate = Promise.withResolvers<void>()
	globalThis.meekoConfigGate = gate.promise
	const text = (value: string): string => `<script lang="ts">\nconst value: number = ${value}\n</script>\n<template><p>{value}</p></template>\n`
	try {
		await withClient(
			{ 'meeko.config.ts': 'await globalThis.meekoConfigGate\nexport default {}\n', 'Page.meeko': text("'first'"), '.git/HEAD': '' },
			async (client) => {
				// A check starts by waiting for the project, held by its configuration.
				const started = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
				const { ready } = MeekoProject.prototype
				const waits = mock.method(MeekoProject.prototype, 'ready', function (this: MeekoProject) {
					started[waits.mock.callCount()]?.resolve()
					return ready.call(this)
				})
				// Each check that reaches the program of its component asks for these declarations once.
				const reached = mock.method(MeekoProject.prototype, 'memoryDeclarations')
				try {
					const uri = await client.open('Page.meeko')
					await started[0]!.promise
					await client.connection.sendNotification(DidChangeTextDocumentNotification.type, { textDocument: { uri, version: 2 }, contentChanges: [{ text: text('true') }] })
					await started[1]!.promise
					gate.resolve()
					await client.diagnosed('Page.meeko', ["Type 'boolean' is not assignable to type 'number'."])
					assert.equal(reached.mock.callCount(), 1)
				} finally {
					waits.mock.restore()
					reached.mock.restore()
				}
			},
			{ trusted: true, diagnostics: true, projectContracts: false },
		)
	} finally {
		gate.resolve()
	}
})
