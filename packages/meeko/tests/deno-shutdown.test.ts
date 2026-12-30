import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import type { ServerApp } from '../src/framework-server.ts'

import { serveDeno, type ServeDenoOptions } from '../src/deno.ts'

const globals = globalThis as { Deno?: unknown }

after(() => {
	delete globals.Deno
})

/** Serves with a double of Deno whose `shutdown` waits, like the real one, until `finish` ends the open response. */
async function serve(options: ServeDenoOptions): Promise<{ readonly events: string[]; finish(): void; close(): Promise<void> }> {
	const events: string[] = []
	let finish!: () => void
	const response = new Promise<void>((resolve) => (finish = resolve))
	globals.Deno = {
		serve: () => ({ addr: { hostname: '127.0.0.1', port: 4173 }, finished: response, shutdown: () => response.then(() => void events.push('responses finished')) }),
		env: { toObject: () => ({}) },
		build: { os: 'linux' },
	}
	const app = { reportError: () => {}, close: async () => void events.push('application closed') } as unknown as ServerApp
	const server = await serveDeno(app, options)
	return { events, finish, close: () => server.close() }
}

test('serveDeno closes the application after shutdownTimeout with a response still open', async () => {
	const server = await serve({ shutdownTimeout: 20 })
	await server.close()
	assert.deepEqual(server.events, ['application closed'])
	server.finish()
})

for (const [label, options] of [
	['without shutdownTimeout, with no limit', {}],
	['within shutdownTimeout', { shutdownTimeout: 60_000 }],
] as const) {
	test(`serveDeno waits for the open responses ${label}`, async () => {
		const server = await serve(options)
		const closed = server.close()
		await new Promise((resolve) => setTimeout(resolve, 50))
		assert.deepEqual(server.events, [])
		server.finish()
		await closed
		assert.deepEqual(server.events, ['responses finished', 'application closed'])
	})
}

test('serveDeno rejects a shutdownTimeout that setTimeout does not accept', async () => {
	for (const shutdownTimeout of [-1, Number.NaN, 2_147_483_648]) await assert.rejects(serve({ shutdownTimeout }), /Invalid shutdownTimeout/)
})
