import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CancellationTokenSource, LSPErrorCodes } from 'vscode-languageserver/node'

import { MeekoWorkspace } from '../src/language-server/project.ts'
import { turnsOf } from '../src/language-server/turns.ts'

test('a long request lets the others in and stops when it is cancelled meanwhile', async () => {
	const source = new CancellationTokenSource()
	const turn = turnsOf(source.token)
	await turn()
	setImmediate(() => source.cancel())
	const work = async (): Promise<void> => {
		for (const start = performance.now(); performance.now() - start < 5000;) await turn()
	}
	await assert.rejects(work(), { code: LSPErrorCodes.RequestCancelled })
})

test('the programs of other packages are reused, and only the last ones used are kept', () => {
	const workspace = new MeekoWorkspace({ trusted: false })
	const open = (name: string) => workspace.linkedProject(`/missing/${name}`, ['/missing/base'], false)
	try {
		const [web, admin] = [open('web'), open('admin')]
		assert.equal(open('web'), web)
		workspace.releaseLinked(1)
		assert.equal(open('web'), web)
		assert.notEqual(open('admin'), admin)
	} finally {
		workspace.dispose()
	}
})
