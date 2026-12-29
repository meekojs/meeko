import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { DocumentFormattingRequest, DocumentRangeFormattingRequest } from 'vscode-languageserver/node'

import { withClient } from './language-server-client.ts'

declare global {
	/** Holds the configuration of the test project, and with it everything that waits for the project. */
	var meekoConfigGate: Promise<void> | undefined
}

const options = { tabSize: 2, insertSpaces: true }

describe('language server: a project that is still loading', () => {
	test('formatting answers without waiting for it', async () => {
		const gate = Promise.withResolvers<void>()
		globalThis.meekoConfigGate = gate.promise
		await withClient(
			{ 'meeko.config.ts': 'await globalThis.meekoConfigGate\nexport default {}\n', 'Page.meeko': '<template>\n<p   title="x">a</p>\n</template>\n', '.git/HEAD': '' },
			async (client) => {
				const textDocument = { uri: await client.open('Page.meeko') }
				try {
					const whole = await client.connection.sendRequest(DocumentFormattingRequest.type, { textDocument, options })
					const selected = await client.connection.sendRequest(DocumentRangeFormattingRequest.type, { textDocument, options, range: { start: { line: 1, character: 0 }, end: { line: 2, character: 0 } } })
					assert.ok(whole?.length)
					assert.ok(selected?.length)
				} finally {
					gate.resolve()
				}
			},
			{ trusted: true },
		)
	})
})
