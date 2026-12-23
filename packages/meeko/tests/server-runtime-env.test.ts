import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { inspect } from 'node:util'

import type { AppManifest, Schema } from '../src/framework-server.ts'

import { createServerApp, defineServerRuntime } from '../src/framework-server.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

const manifest: AppManifest = { version: 1, routes: [], server: { api: [], rpc: [], socket: [] }, routeMiddleware: [], serverMiddleware: [], client: { entry: '/assets/entry.js', css: [], preload: [] } }

type AppEnv = { readonly DATABASE_URL: string; readonly SECRET_KEY: string; readonly PORT: number }

/**
 * A Standard Schema with the issues of Valibot: each one keeps the received value in `input`, and a
 * length check echoes the value in its message, as `v.minLength` with a custom message may.
 */
const envSchema: Schema<Record<string, string | undefined>, AppEnv> = {
	'~standard': {
		version: 1,
		validate(value) {
			const env = value as Record<string, string | undefined>
			const issues: { message: string; path: { key: string }[]; input: unknown }[] = []
			const { DATABASE_URL, SECRET_KEY, PORT = '3000' } = env
			if (DATABASE_URL === undefined) issues.push({ message: 'Invalid type: Expected string but received undefined', path: [{ key: 'DATABASE_URL' }], input: DATABASE_URL })
			if (SECRET_KEY === undefined || SECRET_KEY.length < 32) issues.push({ message: `Invalid length: Expected >=32 but received "${SECRET_KEY}"`, path: [{ key: 'SECRET_KEY' }], input: SECRET_KEY })
			if (issues.length) return { issues }
			return { value: { DATABASE_URL: DATABASE_URL as string, SECRET_KEY: SECRET_KEY as string, PORT: Number(PORT) } }
		},
	},
}

const secret = 'too-short-secret-20c'
const validEnv = { DATABASE_URL: 'postgres://localhost/app', SECRET_KEY: 'k'.repeat(32), PORT: '8080', UNRELATED: 'x' }

function app(env: Record<string, string | undefined>, options: { production?: boolean; prerendering?: boolean } = {}) {
	const received: unknown[] = []
	const runtime = defineServerRuntime({ env: envSchema }, ({ env }) => {
		received.push(env)
		return { sessions: false }
	})
	const created = createServerApp({ manifest, load: async () => ({}), runtime, production: options.production ?? false, prerendering: options.prerendering ?? false, platform: { name: 'node', env, waitUntil: () => {} } })
	return { created, received }
}

test('a runtime with an env schema receives the validated output of the environment', async () => {
	const { created, received } = app(validEnv)
	await (await created).close()
	assert.deepEqual(received, [{ DATABASE_URL: 'postgres://localhost/app', SECRET_KEY: 'k'.repeat(32), PORT: 8080 }])
})

for (const production of [false, true]) {
	test(`an environment that breaks the schema stops startup with each variable named and no value (production: ${production})`, async () => {
		const { created, received } = app({ SECRET_KEY: secret }, { production })
		const error = await created.then(
			() => assert.fail('startup must fail'),
			(failure: unknown) => failure,
		)
		const printed = inspect(error, { depth: Infinity })
		assert.match(printed, /DATABASE_URL: Invalid type: Expected string but received undefined/)
		// The schema message of SECRET_KEY quotes the value: only the variable and a generic message remain.
		assert.match(printed, /SECRET_KEY: invalid value/)
		assert.ok(!printed.includes(secret), printed)
		assert.deepEqual(received, [], 'the factory must not run with an invalid environment')
	})
}

test('prerendering without the variables warns with their names and gives the factory the raw environment', async (t) => {
	const warn = t.mock.method(console, 'warn', () => {})
	const raw = { SECRET_KEY: secret }
	const { created, received } = app(raw, { production: true, prerendering: true })
	await (await created).close()
	assert.deepEqual(received, [raw])
	const warnings = warn.mock.calls.map((call) => call.arguments.join(' ')).join('\n')
	assert.match(warnings, /DATABASE_URL/)
	assert.ok(!warnings.includes(secret), warnings)
})

test('defineServerRuntime rejects an env that is not a Standard Schema', () => {
	assert.throws(() => defineServerRuntime({ env: {} as never }, () => ({})), /env must be a Standard Schema/)
})

const require = createRequire(import.meta.url)
const compilers = [
	// TypeScript 7, the compiler of `meeko check`, and TypeScript 6, the one of the editor.
	['TypeScript 7', join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc')],
	['TypeScript 6', join(dirname(require.resolve('@typescript/typescript6/package.json')), 'bin', 'tsc6')],
] as const

for (const [name, compiler] of compilers)
	test(`${name}: the factory types env from the output of the schema`, { timeout: 300_000 }, async () => {
		await mkdir(resolve('.meeko'), { recursive: true })
		const root = await mkdtemp(resolve('.meeko/env-types-'))
		try {
			const definition = resolve('src/server/runtime/definition.ts').replaceAll('\\', '/')
			const schema = resolve('src/server/schema.ts').replaceAll('\\', '/')
			await writeFile(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', lib: ['ES2022', 'DOM'], types: ['node'], strict: true, exactOptionalPropertyTypes: true, noEmit: true, skipLibCheck: true, allowImportingTsExtensions: true }, include: ['*.ts'] }))
			await writeFile(
				join(root, 'app.ts'),
				`import { defineServerRuntime, type ServerRuntimeServices } from ${JSON.stringify(definition)};
import type { Schema } from ${JSON.stringify(schema)};

declare const env: Schema<Record<string, string | undefined>, { readonly DATABASE_URL: string; readonly PORT: number }>;

export const runtime = defineServerRuntime({ env }, ({ env, production }) => {
  const url: string = env.DATABASE_URL;
  const port: number = env.PORT;
  // @ts-expect-error a variable outside the schema does not exist
  env.OTHER;
  return { services: { url, port, production } };
});
// The services keep their inferred type, and Meeko still calls the definition with the raw environment.
const services: ServerRuntimeServices<typeof runtime> = { url: "", port: 0, production: true };
const port: number = services.port;
void port;
void runtime({ env: { DATABASE_URL: "postgres://" }, production: true, platform: "node", prerendering: false });
// Without a schema, env stays the raw environment.
export const plain = defineServerRuntime(({ env }) => ({ services: { url: env.DATABASE_URL } }));
`,
			)
			const result = spawnSync(process.execPath, [compiler, '-p', join(root, 'tsconfig.json')], { encoding: 'utf8', windowsHide: true, timeout: 300_000 })
			assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
		} finally {
			await removeDirectory(root)
		}
	})
