import ts from '@typescript/typescript6'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

import { generateServerContracts } from '../src/framework/contracts-generate.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

const execFileAsync = promisify(execFile)

async function fixture(): Promise<string> {
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko/contracts-test-'))
	const files = {
		'shared/schemas/user.ts': `const schema = <I, O = I>() => ({ "~standard": { version: 1 as const, types: undefined as unknown as { input: I; output: O }, validate: (value: unknown) => ({ value: value as O }) } });
export const userIdParams = schema<{ id: string }>();
export const userSchema = schema<undefined, { id: string; name: string }>();
export const createUserBody = schema<{ name: string }>();
export const getUserInput = schema<{ id: string }>();`,
		'server/api/users/[id].get.ts': `import { defineApiRoute } from "@meekojs/meeko/server";
import { userIdParams, userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ params: userIdParams, response: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		'server/api/users/index.post.ts': `import { defineApiRoute } from "@meekojs/meeko/server";
import { createUserBody, userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ body: createUserBody, response: userSchema, handler: async ({ body }) => ({ id: "1", name: body.name }) });`,
		'server/api/users/index.get.ts': `import { defineApiRoute } from "@meekojs/meeko/server";
import { userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ response: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		'server/rpc/users/get.ts': `import { defineRpc } from "@meekojs/meeko/server";
import { getUserInput, userSchema } from "../../../shared/schemas/user.js";
export default defineRpc({ input: getUserInput, output: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		'app/pages/index.meeko': `<script lang="ts">const label = "ok";</script><template><p>{label}</p></template>`,
	}
	for (const [name, source] of Object.entries(files)) {
		const path = join(root, name)
		await mkdir(dirname(path), { recursive: true })
		await writeFile(path, source)
	}
	await writeFile(
		join(root, 'tsconfig.json'),
		JSON.stringify({
			compilerOptions: {
				target: 'es2022',
				module: 'nodenext',
				moduleResolution: 'nodenext',
				strict: true,
				skipLibCheck: true,
				noEmit: true,
				resolveJsonModule: true,
			},
		}),
	)
	return root
}

test('server contract generator emits shared-only API/RPC client types', async () => {
	const root = await fixture()
	try {
		const generated = await generateServerContracts(root)
		assert.equal(generated.apiCount, 3)
		assert.equal(generated.rpcCount, 1)
		const declaration = await readFile(generated.types, 'utf8')
		assert.match(declaration, /"users\.byId": \{ get: \{ readonly params: __Input</)
		assert.match(declaration, /"users": \{ get: [^\n]+; post: [^\n]+ \};/)
		assert.match(declaration, /"users\.get": \{ readonly input: __Input</)
		assert.doesNotMatch(declaration, /server[\\/]api|server[\\/]rpc|server[\\/]services/)
		const publicManifest = JSON.parse(await readFile(generated.manifest, 'utf8')) as { api: Array<{ clientKey: string }>; rpc: Array<{ id: string }> }
		assert.equal(publicManifest.api.length, 3)
		assert.equal(publicManifest.rpc[0]?.id, 'users.get')
		assert.doesNotMatch(JSON.stringify(publicManifest), /"file"/)
		const consumer = join(root, 'consumer.ts')
		await writeFile(
			consumer,
			`import { createApiClient, createRpcClient } from "@meekojs/meeko/framework";
import type { ApiContract, RpcContract } from "./.meeko/types/server-contracts.js";
declare const manifest: { api: readonly [{ clientKey: "users.byId"; pathname: "/api/users/[id]"; method: "GET" }]; rpc: readonly [{ id: "users.get"; pathname: "/_meeko/rpc/users/get" }] };
const api = createApiClient<ApiContract>(manifest);
const rpc = createRpcClient<RpcContract>(manifest);
const user: Promise<{ id: string; name: string }> = api.users({ id: "1" }).get();
const listing: Promise<{ id: string; name: string }> = api.users.get();
const result: Promise<{ id: string; name: string }> = rpc.users.get({ id: "1" });
void user; void listing; void result;
// @ts-expect-error path ID must be a string
api.users({ id: 2 });
// @ts-expect-error the segment call requires id
api.users({});
// @ts-expect-error params are bound by the segment call
api.users({ id: "1" }).get({ params: { id: "1" } });
// @ts-expect-error a dynamic segment is only a call
api.users.byId;
// @ts-expect-error body must contain name
api.users.post({ body: { wrong: true } });
// @ts-expect-error RPC input must contain id
rpc.users.get({ wrong: true });
`,
		)
		await execFileAsync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.json')])
		const cli = await execFileAsync(process.execPath, [resolve('dist/cli.js'), 'routes', root])
		assert.match(cli.stdout, /server-contracts\.d\.ts/)
		assert.match(cli.stdout, /server\.json/)
	} finally {
		await removeDirectory(root)
	}
})

test('a call to the generated clients does not resolve the schemas of the other routes', async () => {
	const root = await fixture()
	try {
		const schema = (output: string): string => `type Count<N extends number, Items extends unknown[] = []> = Items["length"] extends N ? { total: N } : Count<N, [...Items, 0]>;
export const reportSchema = { "~standard": { version: 1 as const, types: undefined as unknown as { input: undefined; output: ${output} }, validate: (value: unknown) => ({ value: value as ${output} }) } };\n`
		const report = join(root, 'shared', 'schemas', 'report.ts')
		await writeFile(report, schema('{ total: 1 }'))
		await writeFile(join(root, 'server', 'api', 'report.get.ts'), 'import { defineApiRoute } from "@meekojs/meeko/server";\nimport { reportSchema } from "../../shared/schemas/report.js";\nexport default defineApiRoute({ response: reportSchema, handler: async () => ({ total: 1 as const }) });')
		await writeFile(join(root, 'server', 'rpc', 'report.ts'), 'import { defineRpc } from "@meekojs/meeko/server";\nimport { reportSchema } from "../../shared/schemas/report.js";\nexport default defineRpc({ output: reportSchema, handler: async () => ({ total: 1 as const }) });')
		await generateServerContracts(root)
		const consumer = join(root, 'consumer.ts')
		/** What the checker works out for some calls when the schema of the report is `output`. */
		const work = async (calls: string, output: string): Promise<number> => {
			await writeFile(report, schema(output))
			await writeFile(consumer, `import { api, rpc } from "./.meeko/generated/clients.client.js";\n${calls}\n`)
			const program = ts.createProgram([consumer], { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, skipLibCheck: true, noEmit: true, types: [] })
			assert.deepEqual(
				program.getSemanticDiagnostics(program.getSourceFile(consumer)).map(({ messageText }) => messageText),
				[],
			)
			return program.getInstantiationCount()
		}
		const others = 'export const name: string = (await api.users({ id: "1" }).get()).name + (await rpc.users.get({ id: "1" })).name;'
		assert.equal(await work(others, 'Count<400>'), await work(others, '{ total: 1 }'))
		const both = 'export const total: number = (await api.report.get()).total + (await rpc.report()).total;'
		assert.ok((await work(both, 'Count<400>')) > (await work(both, '{ total: 1 }')))
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator types an RPC without input or output and marks it in the manifest', async () => {
	const root = await fixture()
	try {
		await mkdir(join(root, 'server', 'rpc', 'auth'))
		await writeFile(
			join(root, 'server', 'rpc', 'auth', 'me.ts'),
			`import { defineRpc } from "@meekojs/meeko/server";
import { userSchema } from "../../../shared/schemas/user.js";
export default defineRpc({ output: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		await writeFile(join(root, 'server', 'rpc', 'auth', 'logout.ts'), `import { defineRpc } from "@meekojs/meeko/server";\nexport default defineRpc({ handler: async () => {} });`)
		const generated = await generateServerContracts(root)
		const declaration = await readFile(generated.types, 'utf8')
		assert.match(declaration, /"auth\.me": \{ readonly input: undefined; readonly output: __Output<[^>]+\["userSchema"\]> \}/)
		assert.match(declaration, /"auth\.logout": \{ readonly input: undefined; readonly output: null \}/)
		const publicManifest = JSON.parse(await readFile(generated.manifest, 'utf8')) as { rpc: Array<{ id: string; input?: false }> }
		assert.deepEqual(
			publicManifest.rpc.map(({ id, input }) => [id, input]),
			[
				['auth.logout', false],
				['auth.me', false],
				['users.get', undefined],
			],
		)
		await writeFile(
			join(root, 'consumer.ts'),
			`import { createRpcClient } from "@meekojs/meeko/framework";
import type { RpcContract } from "./.meeko/types/server-contracts.js";
declare const manifest: { api: readonly []; rpc: readonly [{ id: "auth.me"; pathname: "/_meeko/rpc/auth/me"; input: false }, { id: "auth.logout"; pathname: "/_meeko/rpc/auth/logout"; input: false }, { id: "users.get"; pathname: "/_meeko/rpc/users/get" }] };
const rpc = createRpcClient<RpcContract>(manifest);
const me: Promise<{ id: string; name: string }> = rpc.auth.me();
const out: Promise<null> = rpc.auth.logout();
void me; void out;
// @ts-expect-error a procedure without input takes none
rpc.auth.me({});
// @ts-expect-error a procedure with input still requires it
rpc.users.get();
`,
		)
		await execFileAsync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.json')])
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator types an input composed with withId', async () => {
	const root = await fixture()
	try {
		await writeFile(
			join(root, 'server', 'rpc', 'users', 'update.ts'),
			`import { withId } from "@meekojs/meeko/framework";
import { defineRpc } from "@meekojs/meeko/server";
import { createUserBody, userSchema } from "../../../shared/schemas/user.js";
export default defineRpc({ input: withId(createUserBody), output: userSchema, handler: async ({ input }) => ({ id: input.id, name: input.name }) });`,
		)
		await generateServerContracts(root)
		await writeFile(
			join(root, 'consumer.ts'),
			`import { createRpcClient } from "@meekojs/meeko/framework";
import type { RpcContract } from "./.meeko/types/server-contracts.js";
declare const manifest: { api: readonly []; rpc: readonly [{ id: "users.update"; pathname: "/_meeko/rpc/users/update" }] };
const rpc = createRpcClient<RpcContract>(manifest);
void rpc.users.update({ id: "1", name: "Ada" });
// @ts-expect-error the id is part of the input
void rpc.users.update({ name: "Ada" });
`,
		)
		await execFileAsync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.json')])
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator rejects private schema types', async () => {
	const root = await fixture()
	try {
		const privatePath = join(root, 'server', 'private.ts')
		await writeFile(privatePath, `export const privateSchema = { "~standard": { version: 1, types: undefined as unknown as { input: string; output: string } } };`)
		const handler = join(root, 'server', 'api', 'users', '[id].get.ts')
		await writeFile(
			handler,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { privateSchema } from "../../private.js";
export default defineApiRoute({ params: privateSchema, response: privateSchema, handler: async () => "private" });`,
		)
		await assert.rejects(generateServerContracts(root), /debe venir de shared/)
		await writeFile(
			handler,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userIdParams, userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ params: userIdParams, response: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		const shared = join(root, 'shared', 'schemas', 'user.ts')
		await writeFile(shared, `${await readFile(shared, 'utf8')}\nexport type Hidden = import("../../server/private.js").Secret;\n`)
		await assert.rejects(generateServerContracts(root), /dependencia de un schema público sale de shared/)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator rejects path parameter schemas that cannot accept URL strings', async () => {
	const root = await fixture()
	try {
		const shared = join(root, 'shared', 'schemas', 'user.ts')
		const source = await readFile(shared, 'utf8')
		await writeFile(shared, source.replace('schema<{ id: string }>();', 'schema<{ id: number }>();'))
		await assert.rejects(generateServerContracts(root), /params.*cadenas de URL/)
		await writeFile(shared, source.replace('schema<{ id: string }>();', 'schema<{ id: string; extra?: string }>();'))
		await assert.rejects(generateServerContracts(root), /params.*cadenas de URL/)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator requires params only for dynamic API paths', async () => {
	const root = await fixture()
	try {
		const dynamic = join(root, 'server', 'api', 'users', '[id].get.ts')
		await writeFile(
			dynamic,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ response: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		await assert.rejects(generateServerContracts(root), /ruta de API dinámica requiere un schema público params/)

		const original = await readFile(join(root, 'shared', 'schemas', 'user.ts'), 'utf8')
		await writeFile(join(root, 'shared', 'schemas', 'user.ts'), `${original}\nexport const emptyParams = schema<{}>();\n`)
		await writeFile(
			dynamic,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userIdParams, userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ params: userIdParams, response: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		const staticHandler = join(root, 'server', 'api', 'users', 'index.get.ts')
		await writeFile(
			staticHandler,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { emptyParams, userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ params: emptyParams, response: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		await assert.rejects(generateServerContracts(root), /ruta de API estática no puede declarar params/)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator rejects query schemas with values unavailable from URL search', async () => {
	const root = await fixture()
	try {
		const shared = join(root, 'shared', 'schemas', 'user.ts')
		const source = await readFile(shared, 'utf8')
		await writeFile(shared, `${source}\nexport const badQuery = schema<{ page: number }>();\n`)
		const handler = join(root, 'server', 'api', 'users', 'index.get.ts')
		await writeFile(
			handler,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { badQuery, userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ query: badQuery, response: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		await assert.rejects(generateServerContracts(root), /query.*cadenas de URL/)
		await writeFile(shared, `${source}\nexport const badQuery = schema<{ page?: string; tags?: readonly string[] }>();\n`)
		await generateServerContracts(root)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator rejects erased Standard Schema input and output types', async () => {
	const root = await fixture()
	try {
		const shared = join(root, 'shared', 'schemas', 'user.ts')
		const source = await readFile(shared, 'utf8')
		await writeFile(
			shared,
			`${source}
export const unsafeAny = schema<any>();
export const unsafeUnknown = schema<unknown, string>();
export const unsafeNever = schema<string, never>();
export const unsafeNestedInput = schema<{ payload: { value: any } }, string>();
export const unsafeNestedOutput = schema<string, { items: Array<{ meta: unknown }> }>();
export interface RecursiveContract { value: string; next?: RecursiveContract }
export const recursiveContract = schema<undefined, RecursiveContract>();
export const emptyObject = schema<Record<string, never>>();
export const unsafeNeverProperty = schema<{ value: never }>();
`,
		)
		const api = join(root, 'server', 'api', 'users', 'index.get.ts')
		await writeFile(
			api,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { unsafeAny } from "../../../shared/schemas/user.js";
export default defineApiRoute({ response: unsafeAny, handler: async () => undefined });`,
		)
		await assert.rejects(generateServerContracts(root), /response debe exponer tipos de entrada y salida de Standard Schema concretos/)

		await writeFile(
			api,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ response: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		const rpc = join(root, 'server', 'rpc', 'users', 'get.ts')
		await writeFile(
			rpc,
			`import { defineRpc } from "@meekojs/meeko/server";
import { unsafeUnknown, userSchema } from "../../../shared/schemas/user.js";
export default defineRpc({ input: unsafeUnknown, output: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		await assert.rejects(generateServerContracts(root), /input debe exponer tipos de entrada y salida de Standard Schema concretos/)

		await writeFile(
			rpc,
			`import { defineRpc } from "@meekojs/meeko/server";
import { getUserInput, unsafeNever } from "../../../shared/schemas/user.js";
export default defineRpc({ input: getUserInput, output: unsafeNever, handler: async () => { throw new Error("unreachable"); } });`,
		)
		await assert.rejects(generateServerContracts(root), /output debe exponer tipos de entrada y salida de Standard Schema concretos/)

		await writeFile(
			rpc,
			`import { defineRpc } from "@meekojs/meeko/server";
import { unsafeNestedInput, userSchema } from "../../../shared/schemas/user.js";
export default defineRpc({ input: unsafeNestedInput, output: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		await assert.rejects(generateServerContracts(root), /input debe exponer tipos de entrada y salida de Standard Schema concretos/)

		await writeFile(
			rpc,
			`import { defineRpc } from "@meekojs/meeko/server";
import { getUserInput, unsafeNestedOutput } from "../../../shared/schemas/user.js";
export default defineRpc({ input: getUserInput, output: unsafeNestedOutput, handler: async () => ({ items: [] }) });`,
		)
		await assert.rejects(generateServerContracts(root), /output debe exponer tipos de entrada y salida de Standard Schema concretos/)

		await writeFile(
			rpc,
			`import { defineRpc } from "@meekojs/meeko/server";
import { getUserInput, recursiveContract } from "../../../shared/schemas/user.js";
export default defineRpc({ input: getUserInput, output: recursiveContract, handler: async () => ({ value: "root" }) });`,
		)
		await generateServerContracts(root)

		// `Record<string, never>` (Zod's `z.object({})`) is an object without keys; `never` in a property is not.
		await writeFile(
			rpc,
			`import { defineRpc } from "@meekojs/meeko/server";
import { emptyObject, userSchema } from "../../../shared/schemas/user.js";
export default defineRpc({ input: emptyObject, output: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		await generateServerContracts(root)
		await writeFile(
			rpc,
			`import { defineRpc } from "@meekojs/meeko/server";
import { unsafeNeverProperty, userSchema } from "../../../shared/schemas/user.js";
export default defineRpc({ input: unsafeNeverProperty, output: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		await assert.rejects(generateServerContracts(root), /input debe exponer tipos de entrada y salida de Standard Schema concretos/)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator reads a literal status, types 204 as undefined and accepts shorthand schemas', async () => {
	const root = await fixture()
	try {
		const create = join(root, 'server', 'api', 'users', 'index.post.ts')
		await writeFile(
			create,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { createUserBody as body, userSchema as response } from "../../../shared/schemas/user.js";
export default defineApiRoute({ body, response, status: 201, handler: async ({ body }) => ({ id: "1", name: body.name }) });`,
		)
		const remove = join(root, 'server', 'api', 'users', '[id].delete.ts')
		await writeFile(
			remove,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userIdParams } from "../../../shared/schemas/user.js";
export default defineApiRoute({ params: userIdParams, status: 204, handler: async () => {} });`,
		)
		const generated = await generateServerContracts(root)
		const declaration = await readFile(generated.types, 'utf8')
		assert.match(declaration, /post: \{ readonly params: undefined; readonly query: undefined; readonly body: __Input<[^>]+\["createUserBody"\]>; readonly output: __Output<[^>]+\["userSchema"\]> \}/)
		assert.match(declaration, /delete: \{ readonly params: __Input<[^>]+\["userIdParams"\]>; readonly query: undefined; readonly body: undefined; readonly output: undefined \}/)
		const publicManifest = await readFile(generated.manifest, 'utf8')
		assert.doesNotMatch(publicManifest, /status/)
		const serverClients = await readFile(join(root, '.meeko', 'generated', 'clients.server.ts'), 'utf8')
		assert.match(serverClients, /import \{ createServerClientOptions, createServerSocketRegistry \} from "@meekojs\/meeko\/server";/)
		assert.match(serverClients, /export const socket = createServerSocketRegistry\(socketContracts\);/)
		const browserClients = await readFile(join(root, '.meeko', 'generated', 'clients.client.ts'), 'utf8')
		assert.match(browserClients, /export const socket = createSocketRegistry\(socketContracts\);/)
		assert.doesNotMatch(browserClients, /createServerSocketRegistry|@meekojs\/meeko\/server/)

		await writeFile(
			remove,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userIdParams } from "../../../shared/schemas/user.js";
const status = 204;
export default defineApiRoute({ params: userIdParams, status, handler: async () => {} });`,
		)
		await assert.rejects(generateServerContracts(root), /status debe ser el literal 200, 201, 202 o 204/)
		await writeFile(
			remove,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userIdParams } from "../../../shared/schemas/user.js";
export default defineApiRoute({ params: userIdParams, status: 203, handler: async () => {} });`,
		)
		await assert.rejects(generateServerContracts(root), /status debe ser el literal 200, 201, 202 o 204/)
		await writeFile(
			remove,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userIdParams, userSchema } from "../../../shared/schemas/user.js";
export default defineApiRoute({ params: userIdParams, response: userSchema, status: 204, handler: async () => {} });`,
		)
		await assert.rejects(generateServerContracts(root), /status 204 responde sin cuerpo y no admite un schema response/)
		await writeFile(
			remove,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userIdParams } from "../../../shared/schemas/user.js";
export default defineApiRoute({ params: userIdParams, contentType: "response", status: 200, handler: async () => new Response(null) });`,
		)
		await assert.rejects(generateServerContracts(root), /status no se combina con contentType: "response"/)
		await writeFile(
			remove,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userIdParams } from "../../../shared/schemas/user.js";
export default defineApiRoute({ params: userIdParams, handler: async () => {} });`,
		)
		await assert.rejects(generateServerContracts(root), /la API requiere un schema público response/)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator declares the POST routes that accept a native form', async () => {
	const root = await fixture()
	try {
		const api = (name: string, source: string): Promise<void> => writeFile(join(root, 'server', 'api', name), `import { defineApiRoute } from "@meekojs/meeko/server";\nimport { createUserBody, userIdParams, userSchema } from "../../${name.includes('/') ? '../' : ''}shared/schemas/user.js";\n${source}\n`)
		await mkdir(join(root, 'server', 'api', 'posts'), { recursive: true })
		await api('feedback.post.ts', 'export default defineApiRoute({ body: createUserBody, response: userSchema, form: true, handler: async () => ({ id: "1", name: "Ada" }) });')
		await api('upload.post.ts', 'export default defineApiRoute({ body: createUserBody, response: userSchema, form: { files: true, echo: ["name"] }, handler: async () => ({ id: "1", name: "Ada" }) });')
		await api('plain.post.ts', 'export default defineApiRoute({ body: createUserBody, response: userSchema, form: { files: false }, status: 201, handler: async () => ({ id: "1", name: "Ada" }) });')
		await api('proxy.post.ts', 'export default defineApiRoute({ body: createUserBody, contentType: "response", form: true, handler: async () => new Response(null) });')
		await api('bare.post.ts', 'export default defineApiRoute({ response: userSchema, form: true, handler: async () => ({ id: "1", name: "Ada" }) });')
		await api('nobody.post.ts', 'export default defineApiRoute({ status: 204, form: true, handler: async () => {} });')
		await api('json.post.ts', 'export default defineApiRoute({ body: createUserBody, response: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });')
		await api('off.post.ts', 'export default defineApiRoute({ body: createUserBody, response: userSchema, form: false, handler: async () => ({ id: "1", name: "Ada" }) });')
		await api('search.get.ts', 'export default defineApiRoute({ response: userSchema, form: true, handler: async () => ({ id: "1", name: "Ada" }) });')
		await api('posts/[id].post.ts', 'export default defineApiRoute({ params: userIdParams, body: createUserBody, response: userSchema, form: true, handler: async () => ({ id: "1", name: "Ada" }) });')
		await api('posts/[id].delete.ts', 'export default defineApiRoute({ params: userIdParams, status: 204, form: true, handler: async () => {} });')
		const generated = await generateServerContracts(root)
		const declaration = await readFile(generated.types, 'utf8')
		const block = declaration.match(/declare module "@meekojs\/meeko\/framework" \{\n {2}interface GeneratedFormActions \{\n([\s\S]*?)\n {2}\}\n\}/)
		assert.ok(block, 'GeneratedFormActions is augmented')
		const entries = new Map([...block[1]!.matchAll(/^ {4}("[^"]+"): (\{[^\n]*\});$/gm)].map((match) => [JSON.parse(match[1]!) as string, match[2]!]))
		assert.deepEqual([...entries.keys()], ['/api/bare', '/api/feedback', '/api/nobody', '/api/plain', '/api/posts/[id]', '/api/proxy', '/api/upload'])
		assert.match(entries.get('/api/feedback')!, /^\{ body: __Input<[^>]+\["createUserBody"\]>; result: __Output<[^>]+\["userSchema"\]>; files: false \}$/)
		assert.match(entries.get('/api/upload')!, /; files: true \}$/)
		assert.match(entries.get('/api/plain')!, /; files: false \}$/)
		assert.match(entries.get('/api/posts/[id]')!, /^\{ body: __Input<[^>]+\["createUserBody"\]>; result: __Output<[^>]+\["userSchema"\]>; files: false \}$/)
		assert.match(entries.get('/api/proxy')!, /^\{ body: __Input<[^>]+>; result: Response; files: false \}$/)
		assert.match(entries.get('/api/bare')!, /^\{ body: undefined; result: __Output<[^>]+>; files: false \}$/)
		assert.equal(entries.get('/api/nobody'), '{ body: undefined; result: undefined; files: false }')
		for (const absent of ['/api/json', '/api/off', '/api/search']) assert.ok(!entries.has(absent), `${absent} is not a form action`)
		// The DELETE twin of the dynamic route is not a form action; only its POST is.
		assert.equal([...entries.keys()].filter((key) => key === '/api/posts/[id]').length, 1)
		assert.doesNotMatch(declaration, /"\/api\/posts\/\[id\]": \{ body: undefined; result: undefined/)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator writes no GeneratedFormActions without a route that declares form', async () => {
	const root = await fixture()
	try {
		const generated = await generateServerContracts(root)
		assert.doesNotMatch(await readFile(generated.types, 'utf8'), /GeneratedFormActions/)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator types simple compositions of shared schemas through a generated module', async () => {
	const root = await fixture()
	try {
		// A schema package, like valibot: `s.array(item)` composes a Standard Schema.
		const pkg = join(root, 'node_modules', 'fake-schema')
		await mkdir(pkg, { recursive: true })
		await writeFile(join(pkg, 'package.json'), JSON.stringify({ name: 'fake-schema', version: '1.0.0', type: 'module', types: './index.d.ts', exports: { '.': { types: './index.d.ts', default: './index.js' } } }))
		await writeFile(join(pkg, 'index.js'), 'export const array = (item) => item;\nexport const optional = (item) => item;\n')
		await writeFile(
			join(pkg, 'index.d.ts'),
			`type Types<S> = S extends { readonly "~standard": { readonly types?: infer T } } ? NonNullable<T> : never;
type Schema<I, O> = { readonly "~standard": { readonly version: 1; readonly types?: { readonly input: I; readonly output: O }; readonly validate: (value: unknown) => { value: O } } };
export declare function array<S extends Schema<unknown, unknown>>(item: S, message?: string): Schema<Array<Types<S>["input"]>, Array<Types<S>["output"]>>;
export declare function optional<S extends Schema<unknown, unknown>>(item: S): Schema<Types<S>["input"] | undefined, Types<S>["output"] | undefined>;`,
		)
		const handler = join(root, 'server', 'rpc', 'users', 'list.ts')
		await writeFile(
			handler,
			`import { defineRpc } from "@meekojs/meeko/server";
import * as s from "fake-schema";
import { getUserInput, userSchema as user } from "../../../shared/schemas/user.js";
import * as schemas from "../../../shared/schemas/user.js";
export default defineRpc({ input: s.optional(schemas.getUserInput), output: s.array(user, "lista"), handler: async () => [{ id: "1", name: "Ada" }] });
void getUserInput;`,
		)
		const generated = await generateServerContracts(root)
		const declaration = await readFile(generated.types, 'utf8')
		assert.match(declaration, /"users\.list": \{ readonly input: __Input<typeof import\("\.\/contract-schemas\/rpc\.users\.list\.input\.js"\)\["schema"\]>; readonly output: __Output<typeof import\("\.\/contract-schemas\/rpc\.users\.list\.output\.js"\)\["schema"\]> \}/)
		const composed = join(root, '.meeko', 'types', 'contract-schemas')
		assert.equal(
			await readFile(join(composed, 'rpc.users.list.output.ts'), 'utf8'),
			[
				'// Generated by Meeko from server/rpc/users/list.ts (output). Only its type is read; it never runs.',
				'import * as s from "fake-schema";',
				'import { userSchema as user } from "../../../shared/schemas/user.js";',
				'export const schema = s.array(user, "lista");',
				'',
			].join('\n'),
		)
		assert.match(await readFile(join(composed, 'rpc.users.list.input.ts'), 'utf8'), /import \* as schemas from "\.\.\/\.\.\/\.\.\/shared\/schemas\/user\.js";\nexport const schema = s\.optional\(schemas\.getUserInput\);/)
		// The client gets the composed types, and nothing of the handler.
		await writeFile(
			join(root, 'consumer.ts'),
			`import { createRpcClient } from "@meekojs/meeko/framework";
import type { RpcContract } from "./.meeko/types/server-contracts.js";
declare const manifest: { api: readonly []; rpc: readonly [{ id: "users.list"; pathname: "/_meeko/rpc/users/list" }] };
const rpc = createRpcClient<RpcContract>(manifest);
const users: Promise<Array<{ id: string; name: string }>> = rpc.users.list(undefined);
const one: Promise<Array<{ id: string; name: string }>> = rpc.users.list({ id: "1" });
void users; void one;
// @ts-expect-error the output is a list
const single: Promise<{ id: string; name: string }> = rpc.users.list(undefined);
void single;
`,
		)
		await execFileAsync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.json')])

		// Something that is not a simple composition says why and how to fix it.
		await writeFile(
			handler,
			`import { defineRpc } from "@meekojs/meeko/server";
import * as s from "fake-schema";
import { getUserInput, userSchema } from "../../../shared/schemas/user.js";
const local = userSchema;
export default defineRpc({ input: getUserInput, output: s.array(local), handler: async () => [] });`,
		)
		await assert.rejects(generateServerContracts(root), (error: Error) => {
			assert.match(error.message, /output debe venir de shared\/: local no se importa de shared\/ ni de un paquete/)
			assert.match(error.message, /output: v\.array\(itemSchema\)/)
			assert.match(error.message, /meekojs\.com\/docs\/framework#schemas-públicos/)
			return true
		})
		await writeFile(
			handler,
			`import { defineRpc } from "@meekojs/meeko/server";
import * as s from "fake-schema";
import { getUserInput, userSchema } from "../../../shared/schemas/user.js";
export default defineRpc({ input: getUserInput, output: s.array((() => userSchema)()), handler: async () => [] });`,
		)
		await assert.rejects(generateServerContracts(root), /output debe ser un schema importado de shared\/ o una composición simple de ellos .*contiene una función/)

		// Without composed schemas the folder disappears.
		await writeFile(
			handler,
			`import { defineRpc } from "@meekojs/meeko/server";
import { getUserInput, userSchema } from "../../../shared/schemas/user.js";
export default defineRpc({ input: getUserInput, output: userSchema, handler: async () => ({ id: "1", name: "Ada" }) });`,
		)
		await generateServerContracts(root)
		await assert.rejects(readFile(join(composed, 'rpc.users.list.output.ts'), 'utf8'), { code: 'ENOENT' })
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator blames an import that TypeScript cannot resolve, not the types of the schema', async () => {
	const root = await fixture()
	try {
		const unresolved = (label: string) => (error: Error) => {
			assert.ok(error.message.includes(`${label} no tiene tipos porque TypeScript no resuelve el import "../../../shared/schemas/user"`), error.message)
			assert.match(error.message, /moduleResolution/)
			assert.doesNotMatch(error.message, /debe exponer tipos/)
			return true
		}
		const api = join(root, 'server', 'api', 'users', 'index.get.ts')
		const original = await readFile(api, 'utf8')
		await writeFile(
			api,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import { userSchema } from "../../../shared/schemas/user";
export default defineApiRoute({ response: userSchema, handler: async () => undefined });`,
		)
		await assert.rejects(generateServerContracts(root), unresolved('response'))

		// Through a namespace: `schemas.userSchema`.
		await writeFile(
			api,
			`import { defineApiRoute } from "@meekojs/meeko/server";
import * as schemas from "../../../shared/schemas/user";
export default defineApiRoute({ response: schemas.userSchema, handler: async () => undefined });`,
		)
		await assert.rejects(generateServerContracts(root), unresolved('response'))
		await writeFile(api, original)

		// Inside a composition: `s.array(userSchema)`.
		const pkg = join(root, 'node_modules', 'fake-schema')
		await mkdir(pkg, { recursive: true })
		await writeFile(join(pkg, 'package.json'), JSON.stringify({ name: 'fake-schema', version: '1.0.0', type: 'module', types: './index.d.ts', exports: { '.': { types: './index.d.ts', default: './index.js' } } }))
		await writeFile(join(pkg, 'index.js'), 'export const array = (item) => item;\n')
		await writeFile(join(pkg, 'index.d.ts'), 'export declare function array<S>(item: S): S;\n')
		await writeFile(
			join(root, 'server', 'rpc', 'users', 'list.ts'),
			`import { defineRpc } from "@meekojs/meeko/server";
import * as s from "fake-schema";
import { getUserInput } from "../../../shared/schemas/user.js";
import { userSchema } from "../../../shared/schemas/user";
export default defineRpc({ input: getUserInput, output: s.array(userSchema), handler: async () => [] });`,
		)
		await assert.rejects(generateServerContracts(root), unresolved('output'))
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator types an MCP server as a Response route and refuses it outside a static POST', async () => {
	const root = await fixture()
	try {
		const source = `import { defineMcpServer } from "@meekojs/meeko/server";
export default defineMcpServer({ name: "shop", version: "1.0.0", authorize: () => true, tools: {} });`
		await writeFile(join(root, 'server/api/mcp.post.ts'), source)
		const generated = await generateServerContracts(root)
		assert.match(await readFile(generated.types, 'utf8'), /"mcp": \{ post: \{ readonly params: undefined; readonly query: undefined; readonly body: undefined; readonly output: Response \} \}/)

		await writeFile(join(root, 'server/api/mcp.get.ts'), source)
		await assert.rejects(generateServerContracts(root), /defineMcpServer va en un handler POST/)
	} finally {
		await removeDirectory(root)
	}
})

/** A project with the `shop` layer, whose contracts use the schemas of its own `shared/`. */
async function layerFixture(files: Record<string, string>): Promise<string> {
	const root = await fixture()
	const all = {
		'meeko.config.ts': `export default { layers: ['layers/shop'] }`,
		'layers/shop/app/pages/index.meeko': `<template><p>shop</p></template>`,
		'layers/shop/shared/schemas/products.ts': `const schema = <I, O = I>() => ({ "~standard": { version: 1 as const, types: undefined as unknown as { input: I; output: O }, validate: (value: unknown) => ({ value: value as O }) } });
export const productsResponse = schema<undefined, { total: number }>();
export const productsInput = schema<{ id: string }>();`,
		'layers/shop/server/api/products/total.get.ts': `import { defineApiRoute } from "@meekojs/meeko/server";
import { productsResponse } from "../../../shared/schemas/products.js";
export default defineApiRoute({ response: productsResponse, handler: async () => ({ total: 2 }) });`,
		'layers/shop/server/rpc/products/get.ts': `import { defineRpc } from "@meekojs/meeko/server";
import { productsInput, productsResponse } from "../../../shared/schemas/products.js";
export default defineRpc({ input: productsInput, output: productsResponse, handler: async () => ({ total: 2 }) });`,
		...files,
	}
	for (const [name, source] of Object.entries(all)) {
		const path = join(root, name)
		await mkdir(dirname(path), { recursive: true })
		await writeFile(path, source)
	}
	return root
}

test('server contract generator accepts the schemas of the shared/ of a layer', async () => {
	const root = await layerFixture({})
	try {
		const generated = await generateServerContracts(root)
		assert.equal(generated.apiCount, 4)
		assert.equal(generated.rpcCount, 2)
		const declaration = await readFile(generated.types, 'utf8')
		assert.match(declaration, /"products\.total": \{ get: \{ readonly params: undefined; readonly query: undefined; readonly body: undefined; readonly output: __Output<typeof import\("[^"]*layers\/shop\/shared\/schemas\/products\.js"\)\["productsResponse"\]> \}/)
		assert.match(declaration, /"products\.get": \{ readonly input: __Input<typeof import\("[^"]*products\.js"\)\["productsInput"\]>/)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator keeps requiring that a layer schema depends only on shared/', async () => {
	const root = await layerFixture({
		'layers/shop/shared/schemas/products.ts': `import { secret } from "../../server/secret.js";
export const productsResponse = { "~standard": { version: 1 as const, types: undefined as unknown as { input: undefined; output: { total: number } }, validate: () => ({ value: { total: secret } }) } };
export const productsInput = { "~standard": { version: 1 as const, types: undefined as unknown as { input: { id: string }; output: { id: string } }, validate: () => ({ value: { id: "1" } }) } };`,
		'layers/shop/server/secret.ts': `export const secret = 1;`,
	})
	try {
		await assert.rejects(() => generateServerContracts(root), /sale de shared\//)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator still rejects a layer schema defined outside shared/', async () => {
	const root = await layerFixture({
		'layers/shop/server/api/products/total.get.ts': `import { defineApiRoute } from "@meekojs/meeko/server";
import { local } from "../../../server/local.js";
export default defineApiRoute({ response: local, handler: async () => ({ total: 2 }) });`,
		'layers/shop/server/local.ts': `export const local = { "~standard": { version: 1 as const, validate: () => ({ value: 1 }) } };`,
	})
	try {
		await assert.rejects(() => generateServerContracts(root), /debe venir de shared\//)
	} finally {
		await removeDirectory(root)
	}
})

test('server contract generator names both files of a schema exported twice in shared/', async () => {
	const root = await fixture()
	try {
		for (const name of ['a', 'b']) {
			await writeFile(join(root, 'shared', 'schemas', `${name}.ts`), `export const packGrantInput = { "~standard": { version: 1 as const, validate: (value: unknown) => ({ value }) } };`)
		}
		const handler = join(root, 'server', 'rpc', 'users', 'get.ts')
		for (const [label, input] of [
			['input', 'packGrantInput'],
			['input', '[packGrantInput]'],
		] as const) {
			await writeFile(handler, `export default defineRpc({ ${label}: ${input}, handler: async () => null });`)
			await assert.rejects(generateServerContracts(root), /get\.ts: input: Autoimport ambiguo packGrantInput en el ámbito server: shared\/schemas\/a\.ts, shared\/schemas\/b\.ts\./)
		}
	} finally {
		await removeDirectory(root)
	}
})
