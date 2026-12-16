import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { generateServicesTypes } from '../src/framework/services-types.ts'
import { createTempProject, linkRepositoryPackages } from './helpers/temp-project.ts'

const compilerOptions = {
	target: 'ES2022',
	module: 'NodeNext',
	moduleResolution: 'NodeNext',
	lib: ['ES2022', 'DOM'],
	types: [],
	strict: true,
	noEmit: true,
	skipLibCheck: true,
	exactOptionalPropertyTypes: true,
}

async function application(files: Record<string, string>): Promise<{ root: string; remove(): Promise<void> }> {
	const project = await createTempProject('services-types-')
	await linkRepositoryPackages(project.root)
	await writeFile(join(project.root, 'package.json'), JSON.stringify({ type: 'module' }))
	await writeFile(join(project.root, 'tsconfig.json'), JSON.stringify({ compilerOptions, include: ['*.ts', '.meeko/types/services.d.ts'] }))
	for (const [name, source] of Object.entries(files)) {
		await mkdir(join(project.root, ...name.split('/').slice(0, -1)), { recursive: true })
		await writeFile(join(project.root, ...name.split('/')), source)
	}
	return project
}

function tsc(root: string, compiler = 'node_modules/typescript/bin/tsc'): { status: number | null; output: string } {
	const result = spawnSync(process.execPath, [resolve(compiler), '-p', join(root, 'tsconfig.json')], { encoding: 'utf8', windowsHide: true })
	return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

// `defineServerRuntime` is an autoimport of server/: the copy that the declaration reads imports it.
const runtime = `import { Database } from "./utils/database.js";

export default defineServerRuntime(async ({ prerendering }) => ({
  services: (_request, { platform }) => ({ db: new Database(prerendering), region: platform.name }),
}));
`

const database = `export class Database {
  constructor(readonly connected: boolean) {}
  readonly users = { count: async (): Promise<number> => 1 };
}
`

const usage = `import { createRequestContext, defineApiRoute, defineRpc, defineSocketChannel } from "@meekojs/meeko/server";
import type { AppServices, PlatformName, RequestContext, Schema, SessionHandle } from "@meekojs/meeko/server";
import { definePage, defineServerRouteMiddleware, usePage } from "@meekojs/meeko/framework";
import type { Database } from "./server/utils/database.js";

type Equals<A, B> = (<V>() => V extends A ? 1 : 2) extends (<V>() => V extends B ? 1 : 2) ? true : false;
declare function expect<T extends true>(): void;
declare const id: Schema<{ id: string }>;
declare const count: Schema<number>;

// The services of server/runtime.ts, without a cast: what its per-request factory returns.
expect<Equals<AppServices, { db: Database; region: PlatformName }>>();
expect<Equals<RequestContext["services"], AppServices>>();

export const api = defineApiRoute({ handler: async ({ context }) => Response.json({ users: await context.services.db.users.count(), ready: context.services.db.connected }) });
export const guarded = defineApiRoute({ authorize: (context) => context.services.db.connected, locals: (context) => context.services.region, handler: ({ locals }) => Response.json({ region: locals }) });
export const rpc = defineRpc({ input: id, output: count, handler: ({ context }) => context.services.db.users.count() });
export const channel = defineSocketChannel({
  clientToServer: { ping: id }, serverToClient: {},
  authorize: ({ context }) => context.services.db.connected,
  handlers: { ping: ({ context }) => { void context.services.region; } },
});
export const middleware = defineServerRouteMiddleware(({ services, context }) => services.db.connected && context.services.region !== "deno" ? undefined : new Response(null, { status: 503 }));
export function page(): Promise<number> {
  return usePage().context.services.db.users.count();
}
// Every other callback that receives the request context reads the services without an annotation.
export const limited = defineApiRoute({
  rateLimit: { limit: 5, window: "1m", key: ({ services }) => services.region },
  form: { redirect: (_result, { services }) => (services.db.connected ? "/ok" : "/") },
  handler: () => Response.json({}),
});
export const limitedRpc = defineRpc({ input: id, output: count, rateLimit: { limit: 5, window: "1m", key: (context) => context.services.region }, authorize: ({ services }) => services.db.connected, handler: () => 1 });
export const filtered = defineSocketChannel({
  clientToServer: { ping: id }, serverToClient: { pong: id },
  authorizeEvent: ({ context }) => context.services.db.connected,
  authorizeSend: ({ context }) => context.services.region !== "deno",
});
export const routePage = definePage({
  load: ({ context }) => context?.services.region,
  head: ({ context }) => ({ title: context?.services.region ?? "" }),
  layoutProps: ({ context }) => ({ title: context?.services.region }),
  cache: { etag: ({ context }) => context?.services.region },
});

// A written services type still wins, and so does any.
interface Other { readonly cache: Map<string, string> }
declare const session: SessionHandle;
expect<Equals<RequestContext<Other>["services"], Other>>();
expect<Equals<ReturnType<typeof createRequestContext<Other>>["services"], Other>>();
const loose: RequestContext<any> = createRequestContext(new Request("http://localhost/"), { cache: new Map() }, session);
void loose.services.anything;

// A test written for 1.6 passes its own fake services to a route without a services type (S =
// unknown) or to a function that takes a RequestContext: it still compiles.
declare const fakeDb: { readonly users: { count(): Promise<number> } };
const testContext = createRequestContext(new Request("http://localhost/"), { db: fakeDb }, session);
void api.handler({ context: testContext, params: undefined, query: undefined, body: undefined, locals: undefined });
void rpc.handler({ context: testContext, input: { id: "1" }, locals: undefined });
const asDefault: RequestContext = createRequestContext(new Request("http://localhost/"), { db: fakeDb }, session);
function takesContext(context: RequestContext): void { void context; }
takesContext(testContext);
void asDefault;
// Code that receives the context of such a route types it as RequestContext: its services are AppServices.
function takesAppContext(context: RequestContext): Promise<number> { return context.services.db.users.count(); }
defineApiRoute({ handler: async ({ context }) => Response.json(await takesAppContext(context)) });

// @ts-expect-error The runtime has no cache service.
defineApiRoute({ handler: ({ context }) => context.services.cache });
// @ts-expect-error Nor does a server route middleware see one.
defineServerRouteMiddleware(({ services }) => { void services.cache; });
// @ts-expect-error Nor does a rate limit key.
defineApiRoute({ rateLimit: { limit: 1, window: "1m", key: ({ services }) => String(services.cache) }, handler: () => Response.json({}) });
// @ts-expect-error Nor does a form redirect.
defineApiRoute({ form: { redirect: (_result, { services }) => String(services.cache) }, handler: () => Response.json({}) });
// @ts-expect-error Nor does a Socket event filter.
defineSocketChannel({ clientToServer: { ping: id }, serverToClient: {}, authorizeEvent: ({ context }) => Boolean(context.services.cache) });
// @ts-expect-error Nor does the layout props of a page.
definePage({ layoutProps: ({ context }) => ({ title: String(context?.services.cache) }) });
`

test('RequestContext.services takes the type of server/runtime.ts everywhere, without casts', { timeout: 120_000 }, async () => {
	const project = await application({ 'server/runtime.ts': runtime, 'server/utils/database.ts': database, 'usage.ts': usage })
	try {
		await generateServicesTypes(project.root)
		const copy = await readFile(join(project.root, '.meeko', 'types', 'server-runtime.ts'), 'utf8')
		assert.match(copy, /^\/\/ @ts-nocheck\n/)
		assert.match(copy, /import \{ defineServerRuntime(?: as defineServerRuntime)? \} from "\.\/server-runtime-api\.js"/)
		assert.match(copy, /from "\.\.\/\.\.\/server\/utils\/database\.js"/)
		const result = tsc(project.root)
		assert.equal(result.status, 0, result.output)
	} finally {
		await project.remove()
	}
})

test("meeko check types context.services in a page's <script server> and in server code from server/runtime.ts", { timeout: 180_000 }, async () => {
	const project = await createTempProject('services-check-')
	const root = project.root
	try {
		await linkRepositoryPackages(root)
		const page = (member: string) =>
			[
				'<script server lang="ts">',
				'const { context } = usePage();',
				`export const users: number = await context.services.db.${member}();`,
				'</script>',
				'<template><p>{users}</p></template>',
				'',
			].join('\n')
		const files: Record<string, string> = {
			'package.json': '{"private":true,"type":"module"}\n',
			'server/runtime.ts': 'export default defineServerRuntime(() => ({ services: { db: { countUsers: async (): Promise<number> => 1 } } }));\n',
			'server/utils/users.ts': 'import type { RequestContext } from "@meekojs/meeko/server";\nexport const countUsers = (context: RequestContext): Promise<number> => context.services.db.countUsers();\n',
			'app/pages/index.meeko': page('countUsers'),
		}
		for (const [file, contents] of Object.entries(files)) {
			await mkdir(join(root, ...file.split('/').slice(0, -1)), { recursive: true })
			await writeFile(join(root, ...file.split('/')), contents)
		}
		await checkFrameworkProject(root)
		assert.match(await readFile(join(root, '.meeko', 'tsconfig.server.json'), 'utf8'), /"types\/services\.d\.ts"/)
		await writeFile(join(root, 'app', 'pages', 'index.meeko'), page('countPosts'))
		await assert.rejects(checkFrameworkProject(root), /Property 'countPosts' does not exist/)
		// The callbacks of the runtime itself read the same services, also when they are written first.
		await writeFile(join(root, 'app', 'pages', 'index.meeko'), page('countUsers'))
		await writeFile(join(root, 'server', 'runtime.ts'), 'export default defineServerRuntime(() => ({ isAuthenticated: async ({ services }) => (await services.db.countPosts()) > 0, services: { db: { countUsers: async (): Promise<number> => 1 } } }));\n')
		await assert.rejects(checkFrameworkProject(root), /Property 'countPosts' does not exist/)
	} finally {
		await project.remove()
	}
})

// Each way of writing `auth.user` keeps the services typed, whatever the order of the two keys.
// TypeScript infers the members of an object literal from left to right, so a callback with parameters
// can be typed before the services: it must not read them from the type that is being inferred.
const authUserRuntimes = {
	'a projection that reads the session and the services': `export default defineServerRuntime(async ({ prerendering }) => ({
  services: (_request, { platform }) => ({ db: new Database(prerendering), region: platform.name }),
  auth: { user: ({ session, services }) => (session.current ? { name: session.current.data.user, connected: services.db.connected } : null) },
}));`,
	'an asynchronous projection': `export default defineServerRuntime(({ prerendering }) => ({
  services: (_request, { platform }) => ({ db: new Database(prerendering), region: platform.name }),
  auth: { user: async ({ services }) => ({ name: "Ada", connected: services.db.connected }) },
}));`,
	'a projection that ignores its context, before the services': `export default defineServerRuntime(({ prerendering }) => ({
  auth: { user: () => null, loginPath: "/login" },
  services: (_request, { platform }) => ({ db: new Database(prerendering), region: platform.name }),
}));`,
	'a projection that reads the session, before the services': `export default defineServerRuntime(({ prerendering }) => ({
  auth: { user: ({ session }) => (session.current ? { name: session.current.data.user, connected: true } : null) },
  services: (_request, { platform }) => ({ db: new Database(prerendering), region: platform.name }),
}));`,
	'a projection that reads the services, before them': `export default defineServerRuntime(({ prerendering }) => ({
  auth: { user: ({ services }) => ({ name: "Ada", connected: services.db.connected }) },
  services: (_request, { platform }) => ({ db: new Database(prerendering), region: platform.name }),
}));`,
	'a projection that reads shared services, after them': `export default defineServerRuntime(async ({ platform, prerendering }) => {
  const db = new Database(prerendering);
  return {
    services: { db, region: platform },
    isAuthenticated: ({ services }) => services.db.connected,
    auth: { user: ({ services }) => ({ name: "Ada", connected: services.db.connected }) },
  };
});`,
	'a projection in a factory with typed bindings': `import type { ServerRuntimeContext } from "@meekojs/meeko/server";
interface Env { readonly DB?: { readonly ready: boolean } }
export default defineServerRuntime(({ env, platform }: ServerRuntimeContext<Env>) => ({
  services: { db: new Database(env.DB?.ready ?? false), region: platform },
  auth: { user: ({ services }) => ({ name: "Ada", connected: services.db.connected }) },
}));`,
	'a projection that ignores its context, after the services': `export default defineServerRuntime(({ prerendering }) => ({
  services: (_request, { platform }) => ({ db: new Database(prerendering), region: platform.name }),
  auth: { user: () => null, logout: async ({ cookies }) => { cookies.delete("provider"); } },
}));`,
}

for (const [name, compiler] of [
	['TypeScript 7', 'node_modules/typescript/bin/tsc'],
	['TypeScript 6, the editor', 'node_modules/@typescript/typescript6/bin/tsc6'],
] as const) {
	for (const [variant, runtime] of Object.entries(authUserRuntimes)) {
		test(`${name}: auth.user as ${variant} keeps the services type of context.services`, { timeout: 120_000 }, async () => {
			const project = await application({
				'server/runtime.ts': `import { Database } from "./utils/database.js";\n\n${runtime}\n`,
				'server/utils/database.ts': database,
				'user.ts': `declare module "@meekojs/meeko/server" {
  interface MeekoSession { user: string }
  interface MeekoUser { name: string; connected: boolean }
}
export {};
`,
				'usage.ts': `import { defineApiRoute } from "@meekojs/meeko/server";
import type { AppServices, PlatformName } from "@meekojs/meeko/server";
import { usePage } from "@meekojs/meeko/framework";
import type { Database } from "./server/utils/database.js";

type Equals<A, B> = (<V>() => V extends A ? 1 : 2) extends (<V>() => V extends B ? 1 : 2) ? true : false;
declare function expect<T extends true>(): void;

expect<Equals<AppServices, { db: Database; region: PlatformName }>>();
// An inference that failed leaves an any-like type that Equals cannot tell: it is assignable to anything.
// @ts-expect-error The services are an object, not a number.
const notAny: number = {} as AppServices;
void notAny;
export const api = defineApiRoute({ handler: async ({ context }) => Response.json(await context.services.db.users.count()) });
export function page(): Promise<number> {
  return usePage().context.services.db.users.count();
}
`,
			})
			try {
				await generateServicesTypes(project.root)
				const result = tsc(project.root, compiler)
				assert.equal(result.status, 0, result.output)
			} finally {
				await project.remove()
			}
		})
	}
}

test('without server/runtime.ts, services stay unknown and a member access is an error', { timeout: 120_000 }, async () => {
	const project = await application({
		'usage.ts': `import { defineApiRoute } from "@meekojs/meeko/server";
import type { AppServices } from "@meekojs/meeko/server";
type Equals<A, B> = (<V>() => V extends A ? 1 : 2) extends (<V>() => V extends B ? 1 : 2) ? true : false;
declare function expect<T extends true>(): void;
expect<Equals<AppServices, unknown>>();
// @ts-expect-error Services are unknown without a runtime.
defineApiRoute({ handler: ({ context }) => context.services.db });
`,
	})
	try {
		await generateServicesTypes(project.root)
		assert.equal(await readFile(join(project.root, '.meeko', 'types', 'services.d.ts'), 'utf8'), '// Generated by Meeko: without server/runtime.ts in TypeScript, RequestContext.services is unknown.\nexport {};\n')
		const result = tsc(project.root)
		assert.equal(result.status, 0, result.output)
	} finally {
		await project.remove()
	}
})
