import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { checkApp } from '../src/framework/check-app.ts'

const routes: Record<string, string> = {
	'server/api/notes.get.ts': 'export default defineApiRoute({ response, handler: () => [] })\n',
	'server/api/notes.post.ts': 'export default defineApiRoute({ auth: "required", handler: () => ({}) })\n',
	'server/api/health.get.ts': 'export default defineApiRoute({ auth: "public", handler: () => ({}) })\n',
	'server/api/hooks/stripe.post.ts': 'export default defineApiRoute({ origin: "none", authorize: verifySignature, handler: () => ({}) })\n',
	'server/api/typed.get.ts': 'export default defineApiRoute({ handler: () => ({}) } satisfies Route)\n',
	'server/api/spread.get.ts': 'export default defineApiRoute({ ...signedIn, handler: () => ({}) })\n',
	'server/api/factory.get.ts': 'export default crudRoute(notes)\n',
	'server/rpc/orders/list.ts': 'export default defineRpc({ output, handler: () => [] })\n',
	'server/rpc/orders/refund.ts': 'export default defineRpc({ auth: { can: "orders.refund" }, handler: () => {} })\n',
	'server/socket/chat.ts': 'export default defineSocketChannel({ client: {}, server: {} })\n',
}

test('meeko check warns with MEEK157 about a route, procedure or channel that does not say who may call it', async () => {
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko/route-auth-check-'))
	try {
		for (const [path, text] of Object.entries(routes)) {
			await mkdir(join(root, path, '..'), { recursive: true })
			await writeFile(join(root, path), text)
		}

		const warnings = (await checkApp(root)).filter((diagnostic) => diagnostic.code === 'MEEK157')

		// A definition built elsewhere or spread from another object may declare auth: it is not reported.
		assert.deepEqual(warnings.map((warning) => /usar (.+), que/.exec(warning.message)![1]).sort(), ['el canal chat', 'el procedimiento orders.list', 'la ruta GET /api/notes', 'la ruta GET /api/typed'])
		assert.ok(warnings.every((warning) => warning.severity === 'warning' && warning.message.includes('auth: "public"')))
		const notes = warnings.find((warning) => warning.filename.endsWith(join('api', 'notes.get.ts')))!
		assert.deepEqual(notes.location, { offset: 30, line: 1, column: 31 })
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
