import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { after, before, describe, test } from 'node:test'

import { adapterEntry } from '../src/framework/build-outputs.ts'
import { buildProject } from '../src/framework/project.ts'
import { meekoMaxRequestBodySize } from '../src/server/runtime/env.ts'
import { missingRuntime, runtimeCommand } from './conformance/harness.ts'
import { listening, run, stopServers } from './helpers/cluster-project.ts'
import { writeFrameworkApp } from './helpers/framework-app.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'

const mebibyte = 1024 * 1024

test('MEEKO_MAX_REQUEST_BODY_SIZE replaces the configured size and rejects what is not a number of bytes', () => {
	assert.equal(meekoMaxRequestBodySize({}, undefined), undefined)
	assert.equal(meekoMaxRequestBodySize({}, 2048), 2048)
	assert.equal(meekoMaxRequestBodySize({ MEEKO_MAX_REQUEST_BODY_SIZE: '4096' }, 2048), 4096)
	for (const value of ['0', '-1', '1.5', '1gb', '9'.repeat(20)]) {
		assert.throws(() => meekoMaxRequestBodySize({ MEEKO_MAX_REQUEST_BODY_SIZE: value }, undefined), /must be a positive integer of bytes/, value)
	}
})

describe('server.maxRequestBodySize of the bun output', { skip: missingRuntime('bun'), timeout: 120_000 }, () => {
	let project: Awaited<ReturnType<typeof createTempProject>>

	before(async () => {
		project = await createTempProject('max-request-body-size')
		const root = project.root
		await writeFrameworkApp(root)
		await writeFile(join(root, 'meeko.config.ts'), `import { defineMeekoConfig } from "@meekojs/meeko/framework";\n\nexport default defineMeekoConfig({ server: { adapter: "bun", maxRequestBodySize: ${200 * mebibyte} } });\n`)
		await mkdir(join(root, 'server', 'api'), { recursive: true })
		await writeFile(join(root, 'server', 'runtime.ts'), 'import { defineServerRuntime } from "@meekojs/meeko/server";\n\nexport default defineServerRuntime(() => ({ sessions: false }));\n')
		await writeFile(join(root, 'server', 'api', 'upload.post.ts'), 'import { defineApiRoute } from "@meekojs/meeko/server";\n\nexport default defineApiRoute({ auth: "public", contentType: "response", handler: async ({ context }) => { let bytes = 0; for await (const chunk of context.request.body as unknown as AsyncIterable<Uint8Array>) bytes += chunk.byteLength; return new Response(String(bytes)); } });\n')
		await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
		await buildProject(root, { adapter: 'bun' })
	})

	after(async () => {
		await stopServers()
		await project?.remove()
	})

	/** Sends `bytes` zeros to the route that counts what it reads from its stream. */
	const upload = async (bytes: number, env: Record<string, string> = {}): Promise<{ status: number | undefined; body: string }> => {
		const { origin } = await listening(run({ root: project.root, output: project.root, remove: async () => {} }, [join(project.root, adapterEntry('bun'))], env, runtimeCommand('bun')))
		return new Promise((resolve, reject) => {
			const outgoing = request(`${origin}/api/upload`, { method: 'POST', agent: false, headers: { origin, 'content-length': bytes } }, (response) => {
				let body = ''
				response.on('data', (chunk: Buffer) => (body += chunk.toString()))
				response.on('end', () => resolve({ status: response.statusCode, body }))
			})
			outgoing.on('error', reject)
			const chunk = Buffer.alloc(Math.min(bytes, mebibyte))
			Readable.from(
				(function* () {
					for (let sent = 0; sent < bytes; sent += chunk.length) yield chunk
				})(),
			).pipe(outgoing)
		})
	}

	test('a route reads as a stream a body over the 128 MiB that Bun accepts by default', async () => {
		assert.deepEqual(await upload(130 * mebibyte), { status: 200, body: String(130 * mebibyte) })
	})

	test('a body over MEEKO_MAX_REQUEST_BODY_SIZE gets a 413 before the route', async () => {
		assert.equal((await upload(2048, { MEEKO_MAX_REQUEST_BODY_SIZE: '1024' })).status, 413)
	})
})
