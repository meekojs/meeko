import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { PluginApp } from '../src/app/definitions/define-plugin.ts'
import type { ClientComponent } from '../src/app/runtime/client.ts'
import type { AppManifest, RequestContext, ServerApp, ServerRuntime, SessionInfo, SessionStore } from '../src/framework-server.ts'
import type { InternalServerApp } from '../src/server/runtime/app.ts'
import type { AuthSession } from '../src/shared/auth.ts'

import { definePlugin } from '../src/app/definitions/define-plugin.ts'
import { mountClientApp } from '../src/app/runtime/client.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'
import { createServerApp, defineApiRoute, defineServerRuntime, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { getAuth, requireUser } from '../src/framework.ts'
import { staticAppDiagnostics } from '../src/framework/static-adapter.ts'
import { ApiError } from '../src/server/errors.ts'
import { defineServerRouteMiddleware } from '../src/server/middleware/definitions.ts'
import { renderPage } from '../src/server/runtime/app.ts'
import { isSecretKey, resolveServerAuth } from '../src/server/runtime/auth.ts'
import { resetEnvWarnings } from '../src/server/runtime/env.ts'
import { AUTH_CHANNEL } from '../src/shared/auth.ts'
import { stripMarkers } from './helpers/markers.ts'
import { writeStaticApp } from './helpers/static-app.ts'
import { createTempProject } from './helpers/temp-project.ts'

const origin = 'http://local.test'
const runtimeUrl = (path: string): string => JSON.stringify(pathToFileURL(resolve(path)).href)

/** The layout reads useAuth(): what it shows, and buttons for each action. */
const layout = `<script lang="ts">
import type { Component } from "@meekojs/meeko";
import { signal } from "@meekojs/meeko";
import { useAuth } from "@meekojs/meeko/framework";
const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
const auth = useAuth();
const failure = signal("");
const devices = signal("-");
const revoked = signal("-");
const who = (): string => {
	const user = auth.user.value as { name?: string } | null;
	return auth.loggedIn.value ? \`in:\${user?.name ?? "-"}\` : "out";
};
const fail = (error: unknown): void => {
	failure.value = error instanceof Error ? \`\${error.name}:\${(error as { code?: string }).code ?? ""}\` : String(error);
};
</script>
<template><header><span id="who">{who()}</span><span id="pending">{String(auth.pending.value)}</span><span id="token">{auth.csrfToken.value ?? "-"}</span><span id="failure">{failure.value || "-"}</span><button id="logout" type="button" on:click="() => auth.logout().catch(fail)">salir</button><button id="logout-home" type="button" on:click="() => auth.logout({ redirect: '/?bye=1' }).catch(fail)">salir</button><button id="logout-evil" type="button" on:click="() => auth.logout({ redirect: '//evil.example/x' }).catch(fail)">salir</button><button id="refresh" type="button" on:click="() => auth.refresh().catch(fail)">leer</button><span id="devices">{devices.value}</span><span id="revoked">{revoked.value}</span><button id="logout-all" type="button" on:click="() => auth.logout({ everywhere: true }).catch(fail)">salir</button><button id="logout-others" type="button" on:click="() => auth.logoutOthers().then((count) => { revoked.value = String(count) }).catch(fail)">otros</button><button id="list" type="button" on:click="() => auth.sessions().then((items) => { devices.value = JSON.stringify(items) }).catch(fail)">listar</button><button id="revoke" type="button" on:click="(event) => auth.revokeSession(event.currentTarget.getAttribute('data-id')).then((done) => { revoked.value = String(done) }).catch(fail)">revocar</button><button id="revoke-home" type="button" on:click="(event) => auth.revokeSession(event.currentTarget.getAttribute('data-id'), { redirect: '/?gone=1' }).catch(fail)">revocar</button></header><main><component is="props.outlet"></component></main></template>`

const sources: Record<string, string> = {
	'app.meeko': layout,
	'index.meeko': '<template><p id="home">home</p></template>',
	'account.meeko': '<template><p id="account">account</p></template>',
	'error.meeko': '<script lang="ts">\nconst props = defineProps<{ status: number; message: string }>();\n</script>\n<template><p id="error">{props.status}</p></template>',
}

let compiled: Promise<{ modules: Record<string, ClientComponent>; remove: () => Promise<void> }> | undefined

/** The components compiled once, importing the runtime of this checkout by file URL. */
function components(): Promise<{ modules: Record<string, ClientComponent>; remove: () => Promise<void> }> {
	compiled ??= (async () => {
		const project = await createTempProject('auth-test')
		await writeFile(join(project.root, 'package.json'), '{"private":true,"type":"module"}\n')
		const modules: Record<string, ClientComponent> = {}
		for (const [file, source] of Object.entries(sources)) {
			const code = compile(source, join(project.root, file))
				.code.replaceAll(`from "@meekojs/meeko/internal"`, `from ${runtimeUrl('src/internal.ts')}`)
				.replaceAll(`from "@meekojs/meeko/framework"`, `from ${runtimeUrl('src/framework.ts')}`)
				.replaceAll(`from "@meekojs/meeko"`, `from ${runtimeUrl('src/index.ts')}`)
			const target = join(project.root, file.replace(/\.meeko$/, '.ts'))
			await writeFile(target, code)
			modules[`/app/${file === 'app.meeko' ? file : `pages/${file}`}`] = (await import(pathToFileURL(target).href)) as ClientComponent
		}
		return { modules, remove: () => project.remove() }
	})()
	return compiled
}

test.after(async () => {
	if (compiled) await (await compiled).remove()
})

const layouts = ['/app/app.meeko']
const routes = createRouteManifest([
	{ id: '/', file: '/app/pages/index.meeko', layouts },
	{ id: '/account', file: '/app/pages/account.meeko', layouts, sidecar: '/app/pages/account.route.ts', serverMiddleware: ['/app/middleware/auth.server.ts'] },
	{ id: '/cached', file: '/app/pages/index.meeko', layouts, sidecar: '/app/pages/cached.route.ts' },
	{ id: '/stream', file: '/app/pages/index.meeko', layouts, sidecar: '/app/pages/stream.route.ts', render: 'stream' },
	{ id: '/plain', file: '/app/pages/account.meeko', layouts: [] },
	{ id: '/forbidden', file: '/app/pages/account.meeko', layouts, sidecar: '/app/pages/forbidden.route.ts', error: '/app/pages/error.meeko' },
])

const manifest: AppManifest = {
	version: 1,
	routes,
	server: {
		api: [
			{ kind: 'api', file: '/server/api/login.post.ts', pathname: '/api/login', method: 'POST', clientKey: 'login' },
			{ kind: 'api', file: '/server/api/login-subject.post.ts', pathname: '/api/login-subject', method: 'POST', clientKey: 'loginSubject' },
		],
		rpc: [],
		socket: [],
	},
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/assets/entry.js', css: [], preload: [] },
	buildId: 'build-1',
}

interface Fixture {
	readonly app: ServerApp
	readonly errors: unknown[]
	/** What `getAuth()` returned in the loader of `/account`. */
	readonly loaded: unknown[]
}

/** The session data: `secret` must never reach a response. */
const sessionData = { user: 'ada', role: 'owner', secret: 'hunter2' }

async function serve(runtime: Partial<ServerRuntime<{ user?: () => { name: string; token: string } | null }>> = {}, options: { production?: boolean; prerendering?: boolean; plugin?: (app: PluginApp) => void | Promise<void> } = {}): Promise<Fixture> {
	const { modules } = await components()
	const errors: unknown[] = []
	const loaded: unknown[] = []
	const all: Record<string, unknown> = {
		...modules,
		'/app/pages/account.route.ts': { route: { load: async () => ({ auth: loaded[loaded.push(await getAuth()) - 1] }) } },
		'/app/pages/cached.route.ts': { route: { cache: { etag: () => 'v1' } } },
		'/app/pages/stream.route.ts': { route: { render: 'stream', earlyHead: true, load: () => ({ ok: true }) } },
		'/app/pages/forbidden.route.ts': {
			route: {
				load: ({ context }: { context: RequestContext }) => {
					throw new ApiError('FORBIDDEN', 403, JSON.stringify(context.session.current))
				},
			},
		},
		'/app/middleware/auth.server.ts': {
			default: defineServerRouteMiddleware(
				async () => {
					await requireUser()
				},
				{ global: false },
			),
		},
		'/server/api/login-subject.post.ts': {
			default: defineApiRoute({
				contentType: 'response',
				async handler({ context }) {
					await context.session.create(sessionData, { subject: context.request.headers.get('x-user') ?? 'ada' })
					return Response.json({ ok: true })
				},
			}),
		},
		'/server/api/login.post.ts': {
			default: defineApiRoute({
				contentType: 'response',
				async handler({ context }) {
					await context.session.create(sessionData)
					return Response.json({ ok: true })
				},
			}),
		},
	}
	const app = await createServerApp({
		manifest,
		production: options.production ?? false,
		prerendering: options.prerendering ?? false,
		...(options.plugin ? { plugins: [{ plugin: definePlugin(options.plugin) }] } : {}),
		runtime: defineServerRuntime(() => ({
			sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }),
			onError: (error: unknown) => {
				errors.push(error)
			},
			...runtime,
		})) as never,
		load: async (key) => {
			if (!Object.hasOwn(all, key)) throw new Error(`Missing ${key}`)
			return all[key]
		},
	})
	return { app, errors, loaded }
}

const html = { accept: 'text/html' }

async function login(app: ServerApp): Promise<{ cookie: string; token: string }> {
	const response = await app.fetch(new Request(`${origin}/api/login`, { method: 'POST', headers: { origin } }))
	assert.equal(response.status, 200)
	const cookie = /meeko\.sid=[^;]+/.exec(response.headers.get('set-cookie') ?? '')![0]
	return { cookie, token: response.headers.get('x-meeko-csrf-token')! }
}

const payloadOf = (document: string): { sharedState: Record<string, unknown> } => JSON.parse(/<script id="meeko-payload" type="application\/json">(.*?)<\/script>/s.exec(document)![1]!) as { sharedState: Record<string, unknown> }
const who = (document: string): string => /<span id="who"(?: data-meeko="\d+")?>(.*?)<\/span>/.exec(stripMarkers(document))![1]!

test('without auth.user only loggedIn reaches the browser: SSR and the page state never carry session data', { timeout: 60_000 }, async () => {
	const { app } = await serve()
	try {
		const anonymous = await (await app.fetch(new Request(`${origin}/`, { headers: html }))).text()
		assert.equal(who(anonymous), 'out')
		assert.deepEqual(payloadOf(anonymous).sharedState['meeko:auth'], { loggedIn: false, user: null })
		const { cookie, token } = await login(app)
		const signedIn = await (await app.fetch(new Request(`${origin}/`, { headers: { ...html, cookie } }))).text()
		assert.equal(who(signedIn), 'in:-')
		assert.deepEqual(payloadOf(signedIn).sharedState['meeko:auth'], { loggedIn: true, user: null })
		// The CSRF token renders for the _csrf field of a native form, the same that the meta carries.
		assert.match(stripMarkers(signedIn), new RegExp(`<span id="token"(?: data-meeko="\\d+")?>${token}</span>`))
		assert.doesNotMatch(signedIn, /hunter2|"ada"|owner/)
		// A page that never reads the state carries none.
		const plain = await (await app.fetch(new Request(`${origin}/plain`, { headers: { ...html, cookie } }))).text()
		assert.doesNotMatch(plain, /meeko:auth/)
		// GET /_meeko/session answers the same.
		const session = await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie } }))
		assert.deepEqual(await session.json(), { loggedIn: true, user: null })
	} finally {
		await app.close()
	}
})

test('auth.user is the only projection that reaches the browser, escaped in the document', { timeout: 60_000 }, async () => {
	const seen: string[] = []
	const { app } = await serve({
		auth: {
			user: (context: RequestContext) => {
				seen.push(new URL(context.request.url).pathname)
				const data = context.session.current?.data as typeof sessionData | undefined
				return data ? { name: `${data.user}</script><script>alert(1)</script>`, role: data.role } : null
			},
		},
	})
	try {
		const { cookie } = await login(app)
		const response = await app.fetch(new Request(`${origin}/`, { headers: { ...html, cookie } }))
		const document = await response.text()
		assert.equal(response.headers.get('cache-control'), 'no-store')
		assert.equal(who(document), 'in:ada&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;')
		assert.equal((document.match(/<script/g) ?? []).length, 2, 'only the payload and the entry are scripts')
		assert.deepEqual(payloadOf(document).sharedState['meeko:auth'], { loggedIn: true, user: { name: 'ada</script><script>alert(1)</script>', role: 'owner' } })
		assert.doesNotMatch(document, /hunter2/)
		// Once per request, even with the layout and the page both rendering.
		assert.deepEqual(seen, ['/'])
		// The projection never runs for an anonymous request.
		const anonymous = await (await app.fetch(new Request(`${origin}/`, { headers: html }))).text()
		assert.equal(who(anonymous), 'out')
		assert.deepEqual(seen, ['/'])

		const session = await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie, 'sec-fetch-site': 'same-origin' } }))
		assert.equal(session.status, 200)
		assert.equal(session.headers.get('cache-control'), 'no-store')
		assert.equal(session.headers.get('vary'), 'Cookie')
		assert.equal(session.headers.get('cross-origin-resource-policy'), 'same-origin')
		assert.equal(session.headers.get('x-content-type-options'), 'nosniff')
		assert.match(session.headers.get('content-type') ?? '', /^application\/json/)
		assert.ok(session.headers.get('x-meeko-csrf-token'))
		const body = await session.text()
		assert.doesNotMatch(body, /hunter2|<\/script>/)
		assert.deepEqual(JSON.parse(body), { loggedIn: true, user: { name: 'ada</script><script>alert(1)</script>', role: 'owner' } })
		// Without a session: anonymous, and an empty CSRF token so a tab drops a stale one.
		const anonymousSession = await app.fetch(new Request(`${origin}/_meeko/session`))
		assert.deepEqual(await anonymousSession.json(), { loggedIn: false, user: null })
		assert.equal(anonymousSession.headers.get('x-meeko-csrf-token'), '')
		// Another site can neither read it (no CORS) nor probe it from the browser.
		const crossSite = await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie, 'sec-fetch-site': 'cross-site' } }))
		assert.equal(crossSite.status, 403)
		assert.deepEqual(await crossSite.json(), { code: 'INVALID_ORIGIN', status: 403 })
		assert.equal((await app.fetch(new Request(`${origin}/_meeko/session`, { method: 'POST', headers: { origin } }))).status, 405)
	} finally {
		await app.close()
	}
})

test('the 403 of a page keeps the layout of the signed-in user, with only its projection in the document', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: ({ session }) => ({ name: (session.current!.data as { user: string }).user }) } })
	try {
		const { cookie, token } = await login(app)
		const response = await app.fetch(new Request(`${origin}/forbidden`, { headers: { ...html, cookie } }))
		const document = await response.text()
		assert.equal(response.status, 403)
		assert.equal(who(document), 'in:ada')
		assert.match(document, /<p id="error"[^>]*>(?:<!--[^>]*-->)?403/)
		assert.ok(document.includes(`<meta name="meeko-csrf-token" content="${token}">`))
		assert.deepEqual(payloadOf(document).sharedState, { 'meeko:auth': { loggedIn: true, user: { name: 'ada' } } })
		assert.doesNotMatch(document, /hunter2|owner/)
	} finally {
		await app.close()
	}
})

test('a projection that is not a plain object fails the request instead of sending it', { timeout: 60_000 }, async () => {
	const { app, errors } = await serve({ auth: { user: () => 'ada' as never } })
	try {
		const { cookie } = await login(app)
		const response = await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie } }))
		assert.equal(response.status, 500)
		assert.doesNotMatch(await response.text(), /\bada\b/)
		assert.match(String(errors[0]), /auth\.user must return a plain object/)
	} finally {
		await app.close()
	}
})

/** Runs `action` and returns what it wrote with `console.warn`, once the warnings of the process are forgotten. */
async function warnings(action: () => Promise<void>): Promise<string[]> {
	const written: string[] = []
	const warn = console.warn
	resetEnvWarnings()
	console.warn = (...parts: unknown[]) => void written.push(parts.join(' '))
	try {
		await action()
	} finally {
		console.warn = warn
		resetEnvWarnings()
	}
	return written
}

/** The session of the request, where the projections of the next tests reach for it. */
const sessionOfRequest = (context: RequestContext): { handle: RequestContext['session']; record: NonNullable<RequestContext['session']['current']>; data: Record<string, unknown> } => ({
	handle: context.session,
	record: context.session.current!,
	data: context.session.current!.data as Record<string, unknown>,
})

for (const production of [false, true]) {
	const mode = production ? 'production' : 'development'

	test(`${mode}: auth.user that returns the session itself is refused, never sent, and reported`, { timeout: 60_000 }, async () => {
		const projections: Record<string, (context: RequestContext) => unknown> = {
			'the data of the session': (context) => sessionOfRequest(context).data,
			'the record of the session': (context) => ({ name: 'ada', session: sessionOfRequest(context).record }),
			'the data one level down': (context) => ({ name: 'ada', profile: sessionOfRequest(context).data }),
			'the data inside an array': (context) => ({ name: 'ada', list: [{ deep: sessionOfRequest(context).data }] }),
			'the handle': (context) => ({ name: 'ada', session: sessionOfRequest(context).handle }),
		}
		for (const [label, user] of Object.entries(projections)) {
			const { app, errors } = await serve({ auth: { user: user as never } }, { production })
			try {
				const { cookie } = await login(app)
				const endpoint = await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie } }))
				assert.equal(endpoint.status, 500, label)
				assert.doesNotMatch(await endpoint.text(), /\b(?:hunter2|ada|owner)\b/, label)
				const page = await app.fetch(new Request(`${origin}/`, { headers: { ...html, cookie } }))
				assert.equal(page.status, 500, label)
				assert.doesNotMatch(await page.text(), /hunter2/, label)
				assert.match(String(errors[0]), /auth\.user returned the session itself/, label)
				assert.doesNotMatch(String(errors[0]), /hunter2/, 'the report never carries the secret')
			} finally {
				await app.close()
			}
		}
	})

	test(`${mode}: auth.user with fields named like a secret or a record is sent unchanged and warned once`, { timeout: 60_000 }, async () => {
		const bio = 'x'.repeat(5000)
		const user = (context: RequestContext): unknown => {
			const data = sessionOfRequest(context).data
			return { name: String(data.user), passwordHash: 'h4sh', nested: { refresh_token: 'r', apiKey: 'k', list: [{ Secret: 's' }] }, bio, hasPassword: true, tokenCount: 3, apiKeyLabel: '' }
		}
		const { app, errors } = await serve({ auth: { user: user as never } }, { production })
		try {
			const { cookie } = await login(app)
			const written = await warnings(async () => {
				for (let attempt = 0; attempt < 3; attempt++) {
					const response = await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie } }))
					assert.equal(response.status, 200)
					// Never altered: the application decides what the browser gets.
					assert.deepEqual(await response.json(), { loggedIn: true, user: { name: 'ada', passwordHash: 'h4sh', nested: { refresh_token: 'r', apiKey: 'k', list: [{ Secret: 's' }] }, bio, hasPassword: true, tokenCount: 3, apiKeyLabel: '' } })
				}
			})
			assert.deepEqual(errors, [])
			// Once per field, never the value; booleans, numbers and empty texts carry no secret.
			const named = written.filter((line) => /nombre es el de un secreto/.test(line))
			assert.deepEqual(named.map((line) => /envía (\S+) al navegador/.exec(line)![1]).sort(), ['user.nested.apiKey', 'user.nested.list[].Secret', 'user.nested.refresh_token', 'user.passwordHash'])
			assert.equal(named.length, 4)
			assert.equal(written.filter((line) => /bytes de JSON/.test(line)).length, 1)
			assert.match(
				written.find((line) => /bytes de JSON/.test(line))!,
				/5\d\d\d bytes de JSON \(más de 4096\)/,
			)
			assert.doesNotMatch(written.join('\n'), /h4sh|hunter2|"s"/)
		} finally {
			await app.close()
		}
	})

	test(`${mode}: a public projection, even a copy of public session data or a shared object, raises neither error nor warning`, { timeout: 60_000 }, async () => {
		const prefs = { theme: 'dark', langs: ['es', 'en'] }
		const user = (context: RequestContext): unknown => {
			const data = sessionOfRequest(context).data
			return { name: String(data.user), role: String(data.role), prefs, hasPassword: true, tokenCount: 3, hashtag: '#a', keyboard: 'us' }
		}
		const { app, errors } = await serve({ auth: { user: user as never } }, { production })
		try {
			const { cookie } = await login(app)
			const written = await warnings(async () => {
				const response = await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie } }))
				assert.equal(response.status, 200)
				assert.deepEqual(await response.json(), { loggedIn: true, user: { name: 'ada', role: 'owner', prefs, hasPassword: true, tokenCount: 3, hashtag: '#a', keyboard: 'us' } })
				const page = await app.fetch(new Request(`${origin}/`, { headers: { ...html, cookie } }))
				assert.equal(page.status, 200)
				assert.equal(who(await page.text()), 'in:ada')
			})
			assert.deepEqual(errors, [])
			assert.deepEqual(written, [])
		} finally {
			await app.close()
		}
	})
}

test("a copy of the session data is the application's own act: sent as it is, and warned by its secret field names", { timeout: 60_000 }, async () => {
	const { app, errors } = await serve({ auth: { user: ((context: RequestContext) => ({ ...sessionOfRequest(context).data })) as never } })
	try {
		const { cookie } = await login(app)
		const written = await warnings(async () => {
			const response = await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie } }))
			assert.equal(response.status, 200)
			assert.deepEqual(await response.json(), { loggedIn: true, user: sessionData })
		})
		assert.deepEqual(errors, [])
		assert.equal(written.length, 1)
		assert.match(written[0]!, /envía user\.secret al navegador/)
	} finally {
		await app.close()
	}
})

test('a provider without Meeko sessions has no session to leak: its projection is only inspected', { timeout: 60_000 }, async () => {
	const { app, errors } = await serve({ sessions: false, isAuthenticated: () => true, auth: { user: (() => ({ name: 'ada', accessToken: 'abc' })) as never } })
	try {
		const written = await warnings(async () => {
			const response = await app.fetch(new Request(`${origin}/_meeko/session`))
			assert.equal(response.status, 200)
			assert.deepEqual(await response.json(), { loggedIn: true, user: { name: 'ada', accessToken: 'abc' } })
		})
		assert.deepEqual(errors, [])
		assert.match(written.join('\n'), /envía user\.accessToken al navegador/)
	} finally {
		await app.close()
	}
})

test('isSecretKey tells secret names from public ones, in any case and separator', () => {
	for (const key of ['password', 'passwordHash', 'password_hash', 'PASSWORD', 'refresh_token', 'refreshToken', 'accessToken', 'access-token', 'csrfToken', 'apiKey', 'api_key', 'API_KEY', 'APIKey', 'privateKey', 'secret', 'clientSecret', 'X-Secret', 'hash', 'salt', 'jwt', 'credentials', 'otp', 'totp', 'signingKey']) {
		assert.equal(isSecretKey(key), true, key)
	}
	for (const key of ['name', 'role', 'key', 'monkey', 'keyboard', 'hashtag', 'tokenize', 'passport', 'saltine', 'primaryKey', 'sortKey', 'email', 'avatarUrl', 'secretary', 'pin', 'id', '']) {
		assert.equal(isSecretKey(key), false, key)
	}
})

test('POST /_meeko/session/logout checks Origin and CSRF like an authenticated mutation and revokes the session', { timeout: 60_000 }, async () => {
	const { app } = await serve()
	const logout = (headers: Record<string, string>, body = ''): Promise<Response> => app.fetch(new Request(`${origin}/_meeko/session/logout`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body }))
	try {
		const { cookie, token } = await login(app)
		const loggedIn = async (): Promise<boolean> => ((await (await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie } }))).json()) as { loggedIn: boolean }).loggedIn
		const json = { accept: 'application/json', cookie }
		// No Origin, another site's Origin, a cross-site request, no token, a wrong token: nothing changes.
		for (const [headers, code] of [
			[json, 'INVALID_ORIGIN'],
			[{ ...json, origin: 'https://evil.example' }, 'INVALID_ORIGIN'],
			[{ ...json, origin, 'sec-fetch-site': 'cross-site', 'x-meeko-csrf': token }, 'INVALID_ORIGIN'],
			[{ ...json, origin }, 'INVALID_CSRF'],
			[{ ...json, origin, 'x-meeko-csrf': 'forged' }, 'INVALID_CSRF'],
		] as const) {
			const response = await logout(headers)
			assert.equal(response.status, 403, code)
			assert.equal(((await response.json()) as { code: string }).code, code)
			assert.equal(response.headers.get('set-cookie'), null)
		}
		assert.equal(await loggedIn(), true)
		// Not a logout: the wrong method, media type, size or scope.
		assert.equal((await app.fetch(new Request(`${origin}/_meeko/session/logout`, { headers: json }))).status, 405)
		assert.equal((await logout({ ...json, origin, 'x-meeko-csrf': token, 'content-type': 'application/json' }, '{}')).status, 415)
		assert.equal((await logout({ ...json, origin, 'x-meeko-csrf': token }, `x=${'a'.repeat(4096)}`)).status, 413)
		const scope = await logout({ ...json, origin, 'x-meeko-csrf': token }, 'scope=everywhere')
		assert.equal(scope.status, 400)
		assert.equal(((await scope.json()) as { code: string }).code, 'INVALID_LOGOUT_SCOPE')
		assert.equal(await loggedIn(), true)

		const response = await logout({ ...json, origin, 'x-meeko-csrf': token })
		assert.equal(response.status, 200)
		assert.deepEqual(await response.json(), { loggedIn: false, user: null })
		assert.equal(response.headers.get('cache-control'), 'no-store')
		assert.match(response.headers.get('set-cookie') ?? '', /^meeko\.sid=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0/)
		assert.equal(response.headers.get('x-meeko-csrf-token'), '')
		// The family is revoked: the old cookie is worth nothing.
		assert.equal(await loggedIn(), false)
		// Logging out without a session clears the cookie and succeeds: the button may be stale.
		const again = await logout({ accept: 'application/json', origin })
		assert.equal(again.status, 200)
	} finally {
		await app.close()
	}
})

test('the logout form works without JavaScript: _csrf, a 303 to a path of this site, never elsewhere', { timeout: 60_000 }, async () => {
	const { app } = await serve()
	try {
		const submit = async (redirect: string | undefined, csrf?: string): Promise<Response> => {
			const { cookie, token } = await login(app)
			const body = new URLSearchParams({ _csrf: csrf ?? token, ...(redirect === undefined ? {} : { redirect }) })
			return app.fetch(new Request(`${origin}/_meeko/session/logout`, { method: 'POST', headers: { accept: 'text/html', origin, cookie, 'content-type': 'application/x-www-form-urlencoded' }, body }))
		}
		const done = await submit('/account?tab=2#top')
		assert.equal(done.status, 303)
		assert.equal(done.headers.get('location'), '/account?tab=2#top')
		assert.match(done.headers.get('set-cookie') ?? '', /meeko\.sid=;.*Max-Age=0/)
		assert.equal((await submit(undefined)).headers.get('location'), '/')
		for (const target of ['//evil.example/x', 'https://evil.example/x', '/\\evil.example', '/.//evil.example', 'javascript:alert(1)', `${origin}@evil.example/`]) {
			const response = await submit(target)
			assert.equal(response.status, 303, target)
			assert.equal(response.headers.get('location'), '/', target)
		}
		// An absolute URL of this same site is its path.
		assert.equal((await submit(`${origin}/plain?x=1`)).headers.get('location'), '/plain?x=1')
		const forged = await submit('/', 'forged')
		assert.equal(forged.status, 403)
		assert.equal(await forged.text(), 'INVALID_CSRF')
	} finally {
		await app.close()
	}
})

test('requireUser() redirects with a safe next and getAuth() reads the same state, once per request', { timeout: 60_000 }, async () => {
	const fixture = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: (context.session.current.data as typeof sessionData).user } : null), loginPath: '/entrar?from=panel' } })
	const { app, loaded } = fixture
	try {
		const anonymous = await app.fetch(new Request(`${origin}/account?tab=2`, { headers: html }))
		assert.equal(anonymous.status, 302)
		assert.equal(anonymous.headers.get('location'), '/entrar?from=panel&next=%2Faccount%3Ftab%3D2')
		// A navigation payload follows the same redirect.
		const payload = await app.fetch(new Request(`${origin}/account`, { headers: { accept: 'application/meeko+json' } }))
		assert.equal(payload.status, 302)
		const { cookie } = await login(app)
		const signedIn = await app.fetch(new Request(`${origin}/account`, { headers: { ...html, cookie } }))
		assert.equal(signedIn.status, 200)
		const document = await signedIn.text()
		assert.equal(who(document), 'in:ada')
		assert.deepEqual(loaded, [{ loggedIn: true, user: { name: 'ada' } }])
		// requireUser() and getAuth() only run on the server.
		await assert.rejects(requireUser(), /MEEK073/)
		await assert.rejects(getAuth(), /runs on the server/)
	} finally {
		await app.close()
	}
})

test('a cached page that reads the user is only shared while that user is anonymous and Meeko decides it', { timeout: 60_000 }, async () => {
	const warnings: string[] = []
	const warn = console.warn
	console.warn = (message: unknown) => void warnings.push(String(message))
	try {
		const own = await serve({}, { production: true })
		try {
			const anonymous = await own.app.fetch(new Request(`${origin}/cached`, { headers: html }))
			assert.equal(anonymous.headers.get('cache-control'), 'public, max-age=0, must-revalidate')
			assert.ok(anonymous.headers.get('etag'))
			assert.equal(who(await anonymous.text()), 'out')
			const { cookie } = await login(own.app)
			const signedIn = await own.app.fetch(new Request(`${origin}/cached`, { headers: { ...html, cookie } }))
			assert.equal(signedIn.headers.get('cache-control'), 'no-store')
			assert.equal(signedIn.headers.get('etag'), null)
			assert.equal(who(await signedIn.text()), 'in:-')
		} finally {
			await own.app.close()
		}
		// The application's own authentication decides from its cookies: never cached, even anonymous.
		const external = await serve({ isAuthenticated: (context: RequestContext) => context.cookies.has('provider') })
		try {
			const anonymous = await external.app.fetch(new Request(`${origin}/cached`, { headers: html }))
			assert.equal(anonymous.headers.get('cache-control'), 'no-store')
			assert.equal(anonymous.headers.get('etag'), null)
			assert.equal(who(await anonymous.text()), 'out')
			const signedIn = await external.app.fetch(new Request(`${origin}/cached`, { headers: { ...html, cookie: 'provider=1' } }))
			assert.equal(who(await signedIn.text()), 'in:-')
			assert.ok(warnings.some((message) => /declares cache, but this response reads useAuth\(\)/.test(message)))
		} finally {
			await external.app.close()
		}
	} finally {
		console.warn = warn
	}
})

test('a stream page with earlyHead renders the state after its start, from the same request', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: async (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const { cookie } = await login(app)
		const response = await app.fetch(new Request(`${origin}/stream`, { headers: { ...html, cookie } }))
		assert.equal(response.status, 200)
		assert.equal(response.headers.get('cache-control'), 'no-store, no-transform')
		const document = await response.text()
		assert.equal(who(document), 'in:ada')
		assert.deepEqual(payloadOf(document).sharedState['meeko:auth'], { loggedIn: true, user: { name: 'ada' } })
	} finally {
		await app.close()
	}
})

test('sessions: false asks isAuthenticated, projects the provider user and signs out with auth.logout', { timeout: 60_000 }, async () => {
	const provider = (cookie: string | undefined) => (cookie ? { name: 'grace', token: 'provider-secret' } : null)
	const external = await serve({
		sessions: false,
		services: (_request, { cookies }) => ({ user: () => provider(cookies.get('provider')) }),
		isAuthenticated: ({ services }) => services.user!() !== null,
		auth: {
			user: ({ services }) => {
				const user = services.user!()
				return user && { name: user.name }
			},
			logout: ({ cookies }) => cookies.delete('provider'),
		},
	})
	try {
		const document = await (await external.app.fetch(new Request(`${origin}/`, { headers: { ...html, cookie: 'provider=1' } }))).text()
		assert.equal(who(document), 'in:grace')
		assert.doesNotMatch(document, /provider-secret|meeko-csrf-token/)
		// Without a Meeko session there is no CSRF token: Origin and Fetch Metadata protect the logout.
		assert.equal((await external.app.fetch(new Request(`${origin}/_meeko/session/logout`, { method: 'POST', headers: { cookie: 'provider=1' } }))).status, 403)
		const response = await external.app.fetch(new Request(`${origin}/_meeko/session/logout`, { method: 'POST', headers: { accept: 'application/json', origin, cookie: 'provider=1' } }))
		assert.equal(response.status, 200)
		assert.match(response.headers.get('set-cookie') ?? '', /^provider=; Path=\/; .*Max-Age=0/)
		assert.equal(response.headers.get('x-meeko-csrf-token'), null)
	} finally {
		await external.app.close()
	}
	// Without auth.logout the endpoint has nothing to close: a server error that says so.
	const noLogout = await serve({ sessions: false, isAuthenticated: () => true })
	try {
		const response = await noLogout.app.fetch(new Request(`${origin}/_meeko/session/logout`, { method: 'POST', headers: { accept: 'application/json', origin } }))
		assert.equal(response.status, 500)
		assert.match(String(noLogout.errors[0]), /does not declare auth\.logout/)
		// isAuthenticated alone gives loggedIn.
		assert.deepEqual(await (await noLogout.app.fetch(new Request(`${origin}/_meeko/session`))).json(), { loggedIn: true, user: null })
	} finally {
		await noLogout.app.close()
	}
	// With neither isAuthenticated nor auth.user, useAuth() cannot know the user: a configuration error.
	const unknown = await serve({ sessions: false })
	try {
		const response = await unknown.app.fetch(new Request(`${origin}/`, { headers: html }))
		assert.equal(response.status, 500)
		assert.match(String(unknown.errors[0]), /have no way to know the user/)
	} finally {
		await unknown.app.close()
	}
})

test('auth of server/runtime.ts is checked at startup', () => {
	assert.deepEqual(resolveServerAuth(undefined), { logoutScopes: [], loginPath: '/login', build: false })
	assert.deepEqual(resolveServerAuth({ logout: () => {}, logoutScopes: ['all', 'others', 'all'] }).logoutScopes, ['all', 'others'])
	for (const [value, message] of [
		['yes', /auth must be an object/],
		[{ user: 'ada' }, /auth\.user must be a function/],
		[{ logout: true }, /auth\.logout must be a function/],
		[{ logout: () => {}, logoutScopes: ['current'] }, /auth\.logoutScopes must be an array with "others" and "all"/],
		[{ logout: () => {}, logoutScopes: 'all' }, /auth\.logoutScopes must be an array/],
		[{ logoutScopes: ['all'] }, /auth\.logoutScopes needs auth\.logout/],
		[{ loginPath: 'login' }, /auth\.loginPath must be a path of this site/],
		[{ loginPath: '//evil.example' }, /auth\.loginPath must be a path of this site/],
		[{ users: () => null }, /unknown field users/],
	] as const) {
		assert.throws(() => resolveServerAuth(value), message, JSON.stringify(value))
	}
})

/** A browser tab of `app`: its own cookie jar, the document of `path` and the mounted application. */
interface Tab {
	readonly browser: HappyWindow
	readonly requests: string[]
	readonly reloads: string[]
	readonly errors: unknown[]
	readonly mutations: string[]
	text(id: string): string
	click(id: string): void
	dispose(): void
}

/** The cookies of the browser, shared by its tabs as HttpOnly cookies are. */
type Jar = Map<string, string>

function browserFetch(app: ServerApp, jar: Jar, requests: string[]): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init)
		const headers = new Headers(request.headers)
		if (jar.size) headers.set('cookie', [...jar].map(([name, value]) => `${name}=${value}`).join('; '))
		// Browsers send Origin and Fetch Metadata with every same-origin mutation.
		if (request.method !== 'GET' && request.method !== 'HEAD') headers.set('origin', origin)
		headers.set('sec-fetch-site', 'same-origin')
		requests.push(`${request.method} ${new URL(request.url).pathname}`)
		const response = await app.fetch(new Request(request.url, { method: request.method, headers, ...(request.body ? { body: await request.text() } : {}) }))
		for (const cookie of response.headers.getSetCookie()) {
			const [pair] = cookie.split(';')
			const [name, value] = pair!.split('=') as [string, string]
			if (/max-age=0/i.test(cookie)) jar.delete(name)
			else jar.set(name, value)
		}
		return response
	}) as typeof fetch
}

const opened: Tab[] = []

async function openTab(app: ServerApp, jar: Jar, path = '/', document?: string, plugin?: (app: PluginApp) => void | Promise<void>): Promise<Tab> {
	const { modules } = await components()
	const requests: string[] = []
	const reloads: string[] = []
	const errors: unknown[] = []
	const fetcher = browserFetch(app, jar, requests)
	const browser = new HappyWindow({ url: `${origin}${path}`, settings: { disableJavaScriptFileLoading: true, disableJavaScriptEvaluation: true } })
	browser.location.reload = () => void reloads.push('reload')
	browser.location.assign = (url: string | URL) => void reloads.push(String(url))
	browser.document.write(document ?? (await (await fetcher(`${origin}${path}`, { headers: html })).text()))
	requests.length = 0
	const mutations: string[] = []
	const observer = new browser.MutationObserver((records) => {
		for (const record of records) mutations.push(record.type)
	})
	observer.observe(browser.document.getElementById('app')!, { subtree: true, childList: true, characterData: true, attributes: true })
	const mounted = await mountClientApp({
		routes,
		root: browser.document.getElementById('app') as unknown as Element,
		payload: browser.document.getElementById('meeko-payload')!.textContent!,
		loadPage: async (file) => modules[file]!,
		serverData: true,
		fetch: fetcher,
		onError: (error) => void errors.push(error),
		browser: browser as unknown as Window,
		...(plugin ? { plugins: [{ plugin: definePlugin(plugin) }] } : {}),
	})
	await flush()
	observer.disconnect()
	const tab: Tab = {
		browser,
		requests,
		reloads,
		errors,
		mutations,
		text: (id) => browser.document.getElementById(id)?.textContent ?? '',
		click: (id) => (browser.document.getElementById(id) as unknown as HTMLElement).click(),
		dispose: () => {
			mounted.dispose()
			browser.happyDOM.abort()
		},
	}
	opened.push(tab)
	return tab
}

function closeTabs(): void {
	for (const tab of opened.splice(0)) {
		try {
			tab.dispose()
		} catch {
			/* Already released. */
		}
	}
}

async function flush(): Promise<void> {
	for (let index = 0; index < 5; index++) await new Promise((done) => setTimeout(done, 0))
}

/** Waits until `check` holds, for the channel and the requests that cross tabs. */
async function until(check: () => boolean, label: string): Promise<void> {
	for (let attempt = 0; attempt < 200; attempt++) {
		if (check()) return
		await new Promise((done) => setTimeout(done, 5))
	}
	assert.fail(`timed out waiting for ${label}`)
}

/**
 * Waits until `tab`, told by another tab that the user changed, loads its route data again. That
 * reload is an `invalidateAll()` batch of the process-wide registry that every tab shares: a test
 * that ended before it ran would leave it to refresh the tab of the next test, whose exact list of
 * requests would then carry an extra `GET /` (on Windows, where the timers coarsen, it did).
 */
async function untilRouteData(tab: Tab): Promise<void> {
	await until(() => tab.requests.includes(`GET ${new URL(tab.browser.location.href).pathname}`), "the other tab's route data")
}

test('hydration renders the server state, and logout updates every tab before the document loads again', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const jar: Jar = new Map()
		const { cookie } = await login(app)
		jar.set('meeko.sid', cookie.split('=')[1]!)
		const first = await openTab(app, jar)
		const second = await openTab(app, jar)
		assert.deepEqual(first.mutations, [], 'hydration did not touch the server HTML')
		assert.equal(first.text('who'), 'in:ada')
		assert.equal(second.text('who'), 'in:ada')
		// Nothing asked the server: the payload had the state.
		assert.deepEqual(first.requests, [])
		first.requests.length = 0
		second.requests.length = 0

		first.click('logout-evil')
		await until(() => first.text('failure') !== '-', 'the rejected redirect')
		assert.equal(first.text('failure'), 'TypeError:')
		assert.deepEqual(first.requests, [], 'an unsafe redirect rejects before the request')
		assert.equal(first.text('who'), 'in:ada')

		first.click('logout-home')
		assert.equal(first.text('pending'), 'true')
		await until(() => first.reloads.length > 0, 'the document load')
		// (Both tabs share this process's invalidation registry, so the other tab's reload of its route data reaches this one too.)
		assert.deepEqual(
			first.requests.filter((request) => request !== 'GET /'),
			['POST /_meeko/session/logout'],
		)
		assert.deepEqual(first.reloads, [`${origin}/?bye=1`])
		assert.equal(first.text('who'), 'out')
		assert.equal(first.text('token'), '-')
		assert.equal(first.browser.document.querySelector('meta[name="meeko-csrf-token"]'), null)
		assert.equal(jar.has('meeko.sid'), false)
		// The other tab hides the user at once, then confirms with the server and reloads its route data.
		await until(() => second.text('who') === 'out', 'the other tab')
		await until(() => second.requests.includes('GET /_meeko/session'), "the other tab's confirmation")
		await untilRouteData(second)
		await until(() => second.browser.document.querySelector('meta[name="meeko-csrf-token"]') === null, "the other tab's token")
		assert.deepEqual(second.reloads, [])
		assert.deepEqual([...first.errors, ...second.errors], [])
	} finally {
		closeTabs()
		await app.close()
	}
})

test('a login through the API rotates the CSRF token: the tab reads the session and tells the others', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const jar: Jar = new Map()
		const first = await openTab(app, jar)
		const second = await openTab(app, jar)
		assert.equal(first.text('who'), 'out')
		// What `api.auth.login.post()` does: the request, then the token of its response in the meta.
		const response = await browserFetch(app, jar, first.requests)(`${origin}/api/login`, { method: 'POST' })
		const meta = first.browser.document.createElement('meta')
		meta.setAttribute('name', 'meeko-csrf-token')
		meta.setAttribute('content', response.headers.get('x-meeko-csrf-token')!)
		first.browser.document.head.append(meta)
		await until(() => first.text('who') === 'in:ada', 'the refreshed state')
		assert.equal(first.requests.filter((request) => request === 'GET /_meeko/session').length, 1)
		assert.equal(first.text('token'), response.headers.get('x-meeko-csrf-token'))
		await until(() => second.text('who') === 'in:ada', 'the other tab')
		await untilRouteData(second)
		// The other tab also has the new token for its next mutation.
		assert.equal(second.browser.document.querySelector('meta[name="meeko-csrf-token"]')?.getAttribute('content'), response.headers.get('x-meeko-csrf-token'))
		assert.deepEqual(second.reloads, [])
		assert.deepEqual([...first.errors, ...second.errors], [])
	} finally {
		closeTabs()
		await app.close()
	}
})

test('a navigation payload brings the state of its request without another request', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const jar: Jar = new Map()
		const tab = await openTab(app, jar)
		assert.equal(tab.text('who'), 'out')
		// The session starts elsewhere (another device, the server): the next navigation says so.
		const { cookie } = await login(app)
		jar.set('meeko.sid', cookie.split('=')[1]!)
		tab.click('refresh')
		await until(() => tab.text('who') === 'in:ada', 'refresh()')
		assert.deepEqual(tab.requests, ['GET /_meeko/session'])
		assert.notEqual(tab.text('token'), '-')
		tab.requests.length = 0
		// The server revokes it; navigating shows the anonymous state from the payload.
		await app.fetch(new Request(`${origin}/_meeko/session/logout`, { method: 'POST', headers: { accept: 'application/json', origin, cookie, 'x-meeko-csrf': tab.text('token') } }))
		const anchor = tab.browser.document.createElement('a')
		anchor.setAttribute('href', '/cached')
		tab.browser.document.body.append(anchor)
		;(anchor as unknown as HTMLElement).click()
		await until(() => tab.text('who') === 'out', 'the navigation')
		await flush()
		assert.deepEqual(tab.requests, ['GET /cached'])
		assert.deepEqual(tab.errors, [])
	} finally {
		closeTabs()
		await app.close()
	}
})

test('a page rendered at build time hydrates the anonymous state, then reads the session', { timeout: 60_000 }, async () => {
	const warnings: string[] = []
	const warn = console.warn
	console.warn = (message: unknown) => void warnings.push(String(message))
	const build = await serve({ auth: { user: () => ({ name: 'never' }) } }, { prerendering: true })
	let stored: string
	try {
		const response = await (build.app as InternalServerApp)[renderPage](new Request(`${origin}/`, { headers: html }))
		stored = await response.text()
		assert.equal(who(stored), 'out')
		assert.deepEqual(payloadOf(stored).sharedState['meeko:auth'], { loggedIn: false, user: null, stale: true })
		assert.ok(warnings.some((message) => /se genera en el build/.test(message)))
	} finally {
		console.warn = warn
		await build.app.close()
	}
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const jar: Jar = new Map()
		const { cookie } = await login(app)
		jar.set('meeko.sid', cookie.split('=')[1]!)
		const tab = await openTab(app, jar, '/', stored)
		assert.deepEqual(
			tab.mutations.filter((type) => type !== 'characterData'),
			[],
			'hydration matched the stored HTML',
		)
		await until(() => tab.text('who') === 'in:ada', 'the session after hydration')
		assert.deepEqual(tab.requests, ['GET /_meeko/session'])
	} finally {
		closeTabs()
		await app.close()
	}
})

const namedUser = { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) }

test('a client plugin knows the user with app.auth(), asking the server only when the document does not say it', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: namedUser })
	try {
		const signedIn: Jar = new Map([['meeko.sid', (await login(app)).cookie.split('=')[1]!]])
		const ada = { loggedIn: true, user: { name: 'ada' } }
		const nobody = { loggedIn: false, user: null }
		const cases = [
			{ path: '/', jar: signedIn, expected: ada, requests: [] },
			{ path: '/plain', jar: signedIn, expected: ada, requests: ['GET /_meeko/session'] },
			{ path: '/plain', jar: new Map() as Jar, expected: nobody, requests: ['GET /_meeko/session'] },
		]
		for (const { path, jar, expected, requests } of cases) {
			const answers: unknown[] = []
			const tab = await openTab(app, jar, path, undefined, async (plugin) => {
				// Two readers at once share the question.
				answers.push(...(await Promise.all([plugin.auth(), plugin.auth()])))
			})
			assert.deepEqual(answers, [expected, expected], path)
			assert.deepEqual(tab.requests, requests, path)
		}
	} finally {
		closeTabs()
		await app.close()
	}
})

test('app.auth() awaited in the setup of a plugin does not change what a page rendered at build time hydrates', { timeout: 60_000 }, async () => {
	const build = await serve({ auth: namedUser }, { prerendering: true })
	const stored = await (await (build.app as InternalServerApp)[renderPage](new Request(`${origin}/`, { headers: html }))).text()
	await build.app.close()
	const { app } = await serve({ auth: namedUser })
	try {
		const jar: Jar = new Map([['meeko.sid', (await login(app)).cookie.split('=')[1]!]])
		let answer: unknown
		const tab = await openTab(app, jar, '/', stored, async (plugin) => {
			answer = await plugin.auth()
		})
		assert.deepEqual(answer, { loggedIn: true, user: { name: 'ada' } })
		assert.equal(tab.text('who'), 'in:ada', 'the answer reaches the components once hydrated')
		assert.deepEqual(
			tab.mutations.filter((type) => type !== 'characterData'),
			[],
			'hydration matched the stored HTML',
		)
		assert.deepEqual(tab.errors, [])
		assert.deepEqual(tab.requests, ['GET /_meeko/session'])
	} finally {
		closeTabs()
		await app.close()
	}
})

test('a server plugin reads the user of its request with app.auth(), and a cached page is then not shared', { timeout: 60_000 }, async () => {
	const answers: unknown[] = []
	const { app } = await serve(
		{ sessions: false, isAuthenticated: ({ request }) => request.headers.get('x-user') === 'ada' },
		{
			production: true,
			plugin: async (plugin) => {
				answers.push(await plugin.auth())
			},
		},
	)
	try {
		const response = await app.fetch(new Request(`${origin}/cached`, { headers: { ...html, 'x-user': 'ada' } }))
		assert.equal(response.headers.get('cache-control'), 'no-store')
		await app.fetch(new Request(`${origin}/plain`, { headers: html }))
		assert.deepEqual(answers, [
			{ loggedIn: true, user: null },
			{ loggedIn: false, user: null },
		])
	} finally {
		await app.close()
	}
})

test('dispose closes the channel and stops following the token', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const jar: Jar = new Map()
		const { cookie } = await login(app)
		jar.set('meeko.sid', cookie.split('=')[1]!)
		const tab = await openTab(app, jar)
		assert.equal(tab.text('who'), 'in:ada')
		tab.dispose()
		const channel = new BroadcastChannel(AUTH_CHANNEL)
		channel.postMessage({ type: 'logout' })
		channel.close()
		tab.browser.document.querySelector('meta[name="meeko-csrf-token"]')?.setAttribute('content', 'rotated')
		await flush()
		await new Promise((done) => setTimeout(done, 30))
		assert.equal(tab.text('who'), 'in:ada')
		assert.deepEqual(tab.requests, [])
	} finally {
		closeTabs()
		await app.close()
	}
})

test('meeko build --adapter static rejects useAuth(), getAuth() and requireUser() with MEEK143', { timeout: 60_000 }, async () => {
	const project = await createTempProject('auth-static')
	try {
		const root = project.root
		await writeStaticApp(root, '{ server: { adapter: "static" } }')
		await mkdir(join(root, 'app', 'components'), { recursive: true })
		await writeFile(join(root, 'app', 'components', 'UserMenu.meeko'), '<script lang="ts">\n// useAuth() in a comment is not a call\nconst auth = useAuth();\n</script>\n<template><p>{String(auth.loggedIn.value)}</p></template>\n')
		await writeFile(join(root, 'app', 'components', 'Notes.meeko'), '<script lang="ts">\n/* getAuth() */\nconst link = "https://example.test/";\n</script>\n<template><!-- requireUser() --><p>{link}</p></template>\n')
		const diagnostics = await staticAppDiagnostics(root, join(root, 'meeko.config.mjs'))
		assert.deepEqual(
			diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.filename]),
			[['MEEK143', join(root, 'app', 'components', 'UserMenu.meeko')]],
		)
		assert.match(diagnostics[0]!.message, /la sesión del usuario \(useAuth, getAuth, requireUser\): useAuth\(\) en app\/components\/UserMenu\.meeko/)
	} finally {
		await project.remove()
	}
})

// ---- Sessions of a user: scopes of logout, devices, useAuth().logoutOthers(), sessions() and revokeSession() ----

const LOGOUT = '/_meeko/session/logout'
const DEVICES = '/_meeko/session/devices'
const REVOKE = '/_meeko/session/devices/revoke'

/** A signed-in browser: its cookie and CSRF token. */
interface Account {
	readonly cookie: string
	readonly token: string
}

/** Signs `user` in with a session created with `{ subject: user }`, as a device that sends `agent`. */
async function loginAs(app: ServerApp, user = 'ada', agent = 'Firefox on Linux'): Promise<Account> {
	const response = await app.fetch(new Request(`${origin}/api/login-subject`, { method: 'POST', headers: { origin, 'x-user': user, 'user-agent': agent } }))
	assert.equal(response.status, 200)
	return { cookie: /meeko\.sid=[^;]+/.exec(response.headers.get('set-cookie') ?? '')![0], token: response.headers.get('x-meeko-csrf-token')! }
}

/** The headers of a `fetch` mutation from `account`'s browser. */
const mutation = (account: Account, extra: Record<string, string> = {}): Record<string, string> => ({ accept: 'application/json', origin, cookie: account.cookie, 'x-meeko-csrf': account.token, ...extra })

function postForm(app: ServerApp, path: string, headers: Record<string, string>, fields: Record<string, string> = {}): Promise<Response> {
	return app.fetch(new Request(`${origin}${path}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields).toString() }))
}

const devicesOf = (app: ServerApp, account: Account, headers: Record<string, string> = {}): Promise<Response> => app.fetch(new Request(`${origin}${DEVICES}`, { headers: { accept: 'application/json', cookie: account.cookie, ...headers } }))

async function isLoggedIn(app: ServerApp, account: Pick<Account, 'cookie'>): Promise<boolean> {
	return ((await (await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie: account.cookie } }))).json()) as { loggedIn: boolean }).loggedIn
}

/** The public id of the session of `account`. */
async function publicId(app: ServerApp, account: Account): Promise<string> {
	const list = (await (await devicesOf(app, account)).json()) as SessionInfo[]
	return list.find((session) => session.current)!.id
}

const codeOf = async (response: Response): Promise<string> => ((await response.json()) as { code: string }).code

const cookieOf = (response: Response): string => /meeko\.sid=[^;]+/.exec(response.headers.get('set-cookie') ?? '')![0]

test('logout scope=others keeps this session, rotates its id and CSRF token, and ends only the other sessions of the user', { timeout: 60_000 }, async () => {
	const { app } = await serve()
	try {
		const mine = await loginAs(app)
		const phone = await loginAs(app, 'ada', 'Safari on iPhone')
		const laptop = await loginAs(app)
		const grace = await loginAs(app, 'grace')
		// A wrong token changes nothing.
		const forged = await postForm(app, LOGOUT, mutation(mine, { 'x-meeko-csrf': 'forged' }), { scope: 'others' })
		assert.equal(forged.status, 403)
		assert.equal(await codeOf(forged), 'INVALID_CSRF')
		assert.equal(await isLoggedIn(app, phone), true)

		const response = await postForm(app, LOGOUT, mutation(mine), { scope: 'others' })
		assert.equal(response.status, 200)
		assert.deepEqual(await response.json(), { revoked: 2 })
		assert.equal(response.headers.get('cache-control'), 'no-store')
		const rotated = { cookie: cookieOf(response), token: response.headers.get('x-meeko-csrf-token')! }
		assert.notEqual(rotated.cookie, mine.cookie)
		assert.ok(rotated.token && rotated.token !== mine.token)
		// The old cookie of this browser is worth nothing, the new one is the session; the others ended, a stranger's stays.
		assert.equal(await isLoggedIn(app, mine), false)
		assert.equal(await isLoggedIn(app, rotated), true)
		assert.equal(await isLoggedIn(app, phone), false)
		assert.equal(await isLoggedIn(app, laptop), false)
		assert.equal(await isLoggedIn(app, grace), true)
		// The rotated token is the one that works.
		assert.equal((await postForm(app, LOGOUT, mutation({ cookie: rotated.cookie, token: mine.token }), { scope: 'others' })).status, 403)
		const again = await postForm(app, LOGOUT, mutation(rotated), { scope: 'others' })
		assert.deepEqual(await again.json(), { revoked: 0 })
		const list = (await (await devicesOf(app, { cookie: cookieOf(again), token: '' })).json()) as SessionInfo[]
		assert.equal(list.length, 1)
		assert.equal(list[0]!.current, true)
	} finally {
		await app.close()
	}
})

test('logout scope=all ends every session of the user, this one included, and clears the cookie', { timeout: 60_000 }, async () => {
	const { app } = await serve()
	try {
		const mine = await loginAs(app)
		const phone = await loginAs(app, 'ada', 'Safari on iPhone')
		const grace = await loginAs(app, 'grace')
		const response = await postForm(app, LOGOUT, mutation(mine), { scope: 'all' })
		assert.equal(response.status, 200)
		assert.deepEqual(await response.json(), { loggedIn: false, user: null, revoked: 2 })
		assert.match(response.headers.get('set-cookie') ?? '', /^meeko\.sid=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0/)
		assert.equal(response.headers.get('x-meeko-csrf-token'), '')
		assert.equal(await isLoggedIn(app, mine), false)
		assert.equal(await isLoggedIn(app, phone), false)
		assert.equal(await isLoggedIn(app, grace), true)
		// The default scope and an unknown one.
		const other = await loginAs(app, 'ada')
		assert.equal((await postForm(app, LOGOUT, mutation(other), { scope: 'everywhere' })).status, 400)
		assert.equal((await postForm(app, LOGOUT, mutation(other), { scope: 'ALL' })).status, 400)
		assert.equal(await isLoggedIn(app, other), true)
		const current = await postForm(app, LOGOUT, mutation(other), { scope: 'current' })
		assert.deepEqual(await current.json(), { loggedIn: false, user: null })
		// Without a session, `all` clears the cookie like `current`: the button may be stale.
		const stale = await postForm(app, LOGOUT, { accept: 'application/json', origin }, { scope: 'all' })
		assert.equal(stale.status, 200)
		assert.deepEqual(await stale.json(), { loggedIn: false, user: null, revoked: 0 })
	} finally {
		await app.close()
	}
})

test('the logout form accepts scope without JavaScript: a 303 after others (new cookie) and after all (cleared cookie)', { timeout: 60_000 }, async () => {
	const { app } = await serve()
	try {
		const submit = (account: Account, fields: Record<string, string>, csrf = account.token): Promise<Response> => postForm(app, LOGOUT, { accept: 'text/html', origin, cookie: account.cookie }, { _csrf: csrf, ...fields })
		const mine = await loginAs(app)
		const phone = await loginAs(app, 'ada', 'Safari on iPhone')
		const forged = await submit(mine, { scope: 'others' }, 'forged')
		assert.equal(forged.status, 403)
		assert.equal(await forged.text(), 'INVALID_CSRF')
		assert.equal(await isLoggedIn(app, phone), true)

		const others = await submit(mine, { scope: 'others', redirect: '/account?saved=1' })
		assert.equal(others.status, 303)
		assert.equal(others.headers.get('location'), '/account?saved=1')
		assert.notEqual(cookieOf(others), mine.cookie)
		assert.doesNotMatch(others.headers.get('set-cookie') ?? '', /Max-Age=0/)
		assert.equal(await isLoggedIn(app, phone), false)
		assert.equal(await isLoggedIn(app, { cookie: cookieOf(others) }), true)

		const all = await submit({ cookie: cookieOf(others), token: others.headers.get('x-meeko-csrf-token')! }, { scope: 'all', redirect: '//evil.example' })
		assert.equal(all.status, 303)
		assert.equal(all.headers.get('location'), '/')
		assert.match(all.headers.get('set-cookie') ?? '', /meeko\.sid=;.*Max-Age=0/)
		assert.equal(await isLoggedIn(app, { cookie: cookieOf(others) }), false)
		assert.equal((await submit(await loginAs(app), { scope: 'nope' })).status, 400)
	} finally {
		await app.close()
	}
})

test('a scope that cannot be honored fails loudly and changes nothing', { timeout: 60_000 }, async () => {
	const calls: string[] = []
	const { app, errors } = await serve({ auth: { logout: (_context, { scope }) => void calls.push(scope), logoutScopes: ['others'] } })
	try {
		// A session created without a subject cannot find its siblings: 409, never a quiet logout of this browser only.
		const plain = await login(app)
		for (const scope of ['all', 'others']) {
			const response = await postForm(app, LOGOUT, mutation(plain), { scope })
			assert.equal(response.status, 409, scope)
			assert.equal(await codeOf(response), 'SESSION_SUBJECT_REQUIRED')
			assert.equal(response.headers.get('set-cookie'), null)
		}
		assert.equal(await isLoggedIn(app, plain), true)
		assert.deepEqual(calls, [], 'the provider was not asked to close anything')
		for (const [path, method] of [
			[DEVICES, 'GET'],
			[REVOKE, 'POST'],
		] as const) {
			const response = await app.fetch(new Request(`${origin}${path}`, { method, headers: method === 'GET' ? { accept: 'application/json', cookie: plain.cookie } : { ...mutation(plain), 'content-type': 'application/x-www-form-urlencoded' }, ...(method === 'POST' ? { body: 'id=x' } : {}) }))
			assert.equal(response.status, 409, path)
			assert.equal(await codeOf(response), 'SESSION_SUBJECT_REQUIRED')
		}
		// Without a session there is nothing to keep (`others`) and no user to list.
		assert.equal((await postForm(app, LOGOUT, { accept: 'application/json', origin }, { scope: 'others' })).status, 401)
		const anonymous = await app.fetch(new Request(`${origin}${DEVICES}`, { headers: { accept: 'application/json' } }))
		assert.equal(anonymous.status, 401)
		assert.equal(await codeOf(anonymous), 'UNAUTHENTICATED')
		assert.equal((await postForm(app, REVOKE, { accept: 'application/json', origin }, { id: 'x' })).status, 401)
		assert.deepEqual(errors, [], 'a client mistake is not a server error')
	} finally {
		await app.close()
	}
})

test('a store without subject support is a configuration error with a stable code; the current scope still works', { timeout: 60_000 }, async () => {
	const inner = new MemorySessionStore<unknown>()
	const store: SessionStore<unknown> = { persistent: false, get: (id) => inner.get(id), set: (record) => inner.set(record), delete: (id) => inner.delete(id), replace: (previous, record) => inner.replace(previous, record), revokeFamily: (family) => inner.revokeFamily(family) }
	const { app, errors } = await serve({ sessions: new SessionManager({ store, secure: false }) })
	try {
		const account = await login(app)
		for (const scope of ['all', 'others']) {
			const response = await postForm(app, LOGOUT, mutation(account), { scope })
			assert.equal(response.status, 500, scope)
			assert.equal(await codeOf(response), 'SESSION_SUBJECTS_UNSUPPORTED')
		}
		const devices = await devicesOf(app, account)
		assert.equal(devices.status, 500)
		assert.equal(await codeOf(devices), 'SESSION_SUBJECTS_UNSUPPORTED')
		assert.equal(errors.length, 3, 'the operator sees each one, with the fix in the message')
		assert.match(String(errors[0]), /listSubject and revokeSubject/)
		assert.equal(await isLoggedIn(app, account), true)
		assert.equal((await postForm(app, LOGOUT, mutation(account), { scope: 'current' })).status, 200)
		assert.equal(await isLoggedIn(app, account), false)
	} finally {
		await app.close()
	}
})

test('auth.logout receives the scope: with Meeko sessions all always, others only when declared', { timeout: 60_000 }, async () => {
	const undeclared: string[] = []
	const first = await serve({ auth: { logout: (_context, { scope }) => void undeclared.push(scope) } })
	try {
		const mine = await loginAs(first.app)
		const phone = await loginAs(first.app, 'ada', 'Phone')
		// A hook that ignores the scope would sign out the session that stays: it is not called for `others`.
		assert.equal((await postForm(first.app, LOGOUT, mutation(mine), { scope: 'others' })).status, 200)
		assert.deepEqual(undeclared, [])
		assert.equal(await isLoggedIn(first.app, phone), false)
		const rotated = await loginAs(first.app)
		assert.equal((await postForm(first.app, LOGOUT, mutation(rotated), { scope: 'all' })).status, 200)
		assert.deepEqual(undeclared, ['all'])
		const third = await loginAs(first.app)
		await postForm(first.app, LOGOUT, mutation(third))
		assert.deepEqual(undeclared, ['all', 'current'])
	} finally {
		await first.app.close()
	}
	const declared: string[] = []
	const second = await serve({ auth: { logout: (_context, { scope }) => void declared.push(scope), logoutScopes: ['others'] } })
	try {
		const mine = await loginAs(second.app)
		assert.equal((await postForm(second.app, LOGOUT, mutation(mine), { scope: 'others' })).status, 200)
		assert.deepEqual(declared, ['others'])
	} finally {
		await second.app.close()
	}
})

test('with sessions: false a scope other than current goes to auth.logout only when auth.logoutScopes declares it', { timeout: 60_000 }, async () => {
	const calls: string[] = []
	const external = await serve({
		sessions: false,
		isAuthenticated: () => true,
		auth: { logout: (_context, { scope }) => void calls.push(scope), logoutScopes: ['others'] },
	})
	try {
		const call = (fields: Record<string, string>): Promise<Response> => postForm(external.app, LOGOUT, { accept: 'application/json', origin }, fields)
		const others = await call({ scope: 'others' })
		assert.equal(others.status, 200)
		assert.deepEqual(await others.json(), {})
		const all = await call({ scope: 'all' })
		assert.equal(all.status, 400)
		assert.equal(await codeOf(all), 'LOGOUT_SCOPE_UNSUPPORTED')
		assert.equal((await call({})).status, 200)
		assert.deepEqual(calls, ['others', 'current'], 'what the hook does not declare never reaches it')
		// Devices belong to Meeko sessions.
		const devices = await external.app.fetch(new Request(`${origin}${DEVICES}`, { headers: { accept: 'application/json' } }))
		assert.equal(devices.status, 501)
		assert.equal(await codeOf(devices), 'SESSIONS_DISABLED')
		assert.equal((await postForm(external.app, REVOKE, { accept: 'application/json', origin }, { id: 'x' })).status, 501)
	} finally {
		await external.app.close()
	}
	// A hook of one parameter, as before 1.15, only closes the current session.
	const legacy: string[] = []
	const old = await serve({ sessions: false, isAuthenticated: () => true, auth: { logout: () => void legacy.push('called') } })
	try {
		const others = await postForm(old.app, LOGOUT, { accept: 'application/json', origin }, { scope: 'others' })
		assert.equal(others.status, 400)
		assert.equal(await codeOf(others), 'LOGOUT_SCOPE_UNSUPPORTED')
		assert.deepEqual(legacy, [])
		assert.equal((await postForm(old.app, LOGOUT, { accept: 'application/json', origin })).status, 200)
		assert.deepEqual(legacy, ['called'])
	} finally {
		await old.app.close()
	}
})

test("GET /_meeko/session/devices lists only the user's sessions, without ids that authenticate, with the guards of GET /_meeko/session", { timeout: 60_000 }, async () => {
	const { app } = await serve()
	try {
		const mine = await loginAs(app, 'ada', 'Firefox on Linux')
		const phone = await loginAs(app, 'ada', 'Safari on iPhone')
		const grace = await loginAs(app, 'grace', 'Chrome on Windows')
		const response = await devicesOf(app, mine)
		assert.equal(response.status, 200)
		assert.equal(response.headers.get('cache-control'), 'no-store')
		assert.equal(response.headers.get('vary'), 'Cookie')
		assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin')
		assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
		assert.match(response.headers.get('content-type') ?? '', /^application\/json/)
		const text = await response.text()
		const list = JSON.parse(text) as SessionInfo[]
		assert.equal(list.length, 2)
		assert.deepEqual(list.map((session) => session.current).sort(), [false, true])
		assert.deepEqual(list.map((session) => session.userAgent).sort(), ['Firefox on Linux', 'Safari on iPhone'])
		for (const session of list) assert.deepEqual(Object.keys(session).sort(), ['createdAt', 'current', 'expiresAt', 'id', 'lastSeenAt', 'signedInAt', 'userAgent'])
		// Nothing that authenticates: not the cookies, not the CSRF tokens, not the session data.
		for (const secret of [mine, phone, grace].flatMap((account) => [account.cookie.split('=')[1]!, account.token]).concat(['hunter2', 'secret'])) assert.ok(!text.includes(secret), secret)
		assert.equal(list.find((session) => session.current)!.id, await publicId(app, mine))
		// A user sees only their own.
		const theirs = (await (await devicesOf(app, grace)).json()) as SessionInfo[]
		assert.equal(theirs.length, 1)
		assert.ok(!list.some((session) => session.id === theirs[0]!.id))
		// HEAD, the wrong method and a cross-site request.
		const head = await app.fetch(new Request(`${origin}${DEVICES}`, { method: 'HEAD', headers: { cookie: mine.cookie } }))
		assert.equal(head.status, 200)
		assert.equal(await head.text(), '')
		const post = await app.fetch(new Request(`${origin}${DEVICES}`, { method: 'POST', headers: { cookie: mine.cookie, origin } }))
		assert.equal(post.status, 405)
		assert.equal(post.headers.get('allow'), 'GET, HEAD')
		for (const site of ['cross-site', 'same-site']) {
			const refused = await devicesOf(app, mine, { 'sec-fetch-site': site })
			assert.equal(refused.status, 403, site)
			assert.equal(await codeOf(refused), 'INVALID_ORIGIN')
		}
		assert.equal((await devicesOf(app, mine, { 'sec-fetch-site': 'same-origin' })).status, 200)
	} finally {
		await app.close()
	}
})

test("POST /_meeko/session/devices/revoke revokes one session of the user; another user's id is a 404 that tells nothing", { timeout: 60_000 }, async () => {
	const calls: string[] = []
	const { app } = await serve({ auth: { logout: (_context, { scope }) => void calls.push(scope) } })
	try {
		const mine = await loginAs(app)
		const phone = await loginAs(app, 'ada', 'Safari on iPhone')
		const grace = await loginAs(app, 'grace')
		const [mineId, phoneId, graceId] = [await publicId(app, mine), await publicId(app, phone), await publicId(app, grace)] as [string, string, string]
		const revoke = (account: Account, id: string | undefined, extra: Record<string, string> = {}): Promise<Response> => postForm(app, REVOKE, mutation(account, extra), id === undefined ? {} : { id })
		// Origin, Fetch Metadata and CSRF, like logout.
		const noOrigin = await postForm(app, REVOKE, { accept: 'application/json', cookie: mine.cookie, 'x-meeko-csrf': mine.token }, { id: phoneId })
		assert.equal(await codeOf(noOrigin), 'INVALID_ORIGIN')
		assert.equal(await codeOf(await revoke(mine, phoneId, { 'sec-fetch-site': 'cross-site' })), 'INVALID_ORIGIN')
		const forged = await revoke(mine, phoneId, { 'x-meeko-csrf': 'forged' })
		assert.equal(forged.status, 403)
		assert.equal(await codeOf(forged), 'INVALID_CSRF')
		assert.equal((await app.fetch(new Request(`${origin}${REVOKE}`, { headers: { cookie: mine.cookie } }))).status, 405)
		assert.equal(await isLoggedIn(app, phone), true)
		// No id.
		const missing = await revoke(mine, undefined)
		assert.equal(missing.status, 400)
		assert.equal(await codeOf(missing), 'INVALID_SESSION_ID')
		// Another user's id, an id nobody has and a malformed one answer the same.
		const answers: string[] = []
		for (const id of [graceId, 'A'.repeat(22), 'x', 'a'.repeat(300)]) {
			const response = await revoke(mine, id)
			assert.equal(response.status, 404, id)
			answers.push(`${response.status} ${await codeOf(response)} ${response.headers.get('set-cookie')}`)
		}
		assert.equal(new Set(answers).size, 1)
		assert.equal(await isLoggedIn(app, grace), true, 'the other user keeps their session')
		assert.equal((await revoke(grace, mineId)).status, 404)
		assert.equal(await isLoggedIn(app, mine), true)
		// Their own other session: gone, and this one is untouched (same cookie, same token).
		const done = await revoke(mine, phoneId)
		assert.equal(done.status, 200)
		assert.deepEqual(await done.json(), { revoked: true, current: false })
		assert.equal(done.headers.get('set-cookie'), null)
		assert.equal(done.headers.get('x-meeko-csrf-token'), mine.token)
		assert.equal(await isLoggedIn(app, phone), false)
		assert.equal(await isLoggedIn(app, mine), true)
		assert.equal((await revoke(mine, phoneId)).status, 404, 'a second time it is gone')
		assert.deepEqual(calls, [], 'closing another device does not sign out of the provider')
		// This browser's own id behaves like logout, hook included.
		const own = await revoke(mine, mineId)
		assert.equal(own.status, 200)
		assert.deepEqual(await own.json(), { revoked: true, current: true })
		assert.match(own.headers.get('set-cookie') ?? '', /meeko\.sid=;.*Max-Age=0/)
		assert.equal(own.headers.get('x-meeko-csrf-token'), '')
		assert.equal(await isLoggedIn(app, mine), false)
		assert.deepEqual(calls, ['current'])
		assert.equal(await isLoggedIn(app, grace), true)
	} finally {
		await app.close()
	}
})

test('the revoke form works without JavaScript: _csrf, a 303 to a path of this site', { timeout: 60_000 }, async () => {
	const { app } = await serve()
	try {
		const mine = await loginAs(app)
		const phone = await loginAs(app, 'ada', 'Safari on iPhone')
		const phoneId = await publicId(app, phone)
		const submit = (id: string, fields: Record<string, string> = {}, csrf = mine.token): Promise<Response> => postForm(app, REVOKE, { accept: 'text/html', origin, cookie: mine.cookie }, { _csrf: csrf, id, ...fields })
		const forged = await submit(phoneId, {}, 'forged')
		assert.equal(forged.status, 403)
		assert.equal(await forged.text(), 'INVALID_CSRF')
		const missing = await submit('A'.repeat(22))
		assert.equal(missing.status, 404)
		assert.equal(await missing.text(), 'SESSION_NOT_FOUND')
		const done = await submit(phoneId, { redirect: '/account#devices' })
		assert.equal(done.status, 303)
		assert.equal(done.headers.get('location'), '/account#devices')
		assert.equal(await isLoggedIn(app, phone), false)
		const own = await submit(await publicId(app, mine), { redirect: 'https://evil.example' })
		assert.equal(own.status, 303)
		assert.equal(own.headers.get('location'), '/')
		assert.match(own.headers.get('set-cookie') ?? '', /meeko\.sid=;.*Max-Age=0/)
	} finally {
		await app.close()
	}
})

test('the session endpoints record activity for the idle timeout, as any request that loads the session does', { timeout: 60_000 }, async () => {
	const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
	for (const path of ['/_meeko/session', DEVICES]) {
		const { app } = await serve({ sessions: new SessionManager({ store: new MemorySessionStore(), secure: false, idleMs: 400 }) })
		try {
			const account = await loginAs(app)
			await wait(250)
			assert.equal((await app.fetch(new Request(`${origin}${path}`, { headers: { accept: 'application/json', cookie: account.cookie } }))).status, 200)
			// 500 ms after the sign-in but 250 ms after the read: alive only because the read recorded activity.
			await wait(250)
			assert.equal(await isLoggedIn(app, account), true, path)
			// Nobody asks for 450 ms: the session ends.
			await wait(450)
			assert.equal(await isLoggedIn(app, account), false, path)
		} finally {
			await app.close()
		}
	}
})

test('useAuth reads the session only on events: no timers, polling nor focus listeners', { timeout: 60_000 }, async () => {
	const source = await readFile(resolve('src/app/runtime/auth-browser.ts'), 'utf8')
	// The only timer is the zero-delay coalescing of what one commit does.
	assert.equal((source.match(/\.setTimeout\(/g) ?? []).length, 1)
	assert.match(source, /\}, 0\)/)
	assert.doesNotMatch(source, /setInterval|requestIdleCallback|requestAnimationFrame|visibilitychange|pageshow|'focus'|'online'|addEventListener/)
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const mine = await loginAs(app)
		const tab = await openTab(app, sessionJar(mine))
		await new Promise((done) => setTimeout(done, 300))
		assert.deepEqual(tab.requests, [], 'a settled tab asks nothing while nobody acts')
	} finally {
		closeTabs()
		await app.close()
	}
})

const sessionJar = (account: Account): Jar => new Map([['meeko.sid', account.cookie.split('=')[1]!]])

test('logout({ everywhere: true }) ends every session of the user and the other tabs follow', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const mine = await loginAs(app)
		const phone = await loginAs(app, 'ada', 'Safari on iPhone')
		const grace = await loginAs(app, 'grace')
		const jar = sessionJar(mine)
		const first = await openTab(app, jar)
		const second = await openTab(app, jar)
		first.requests.length = 0
		second.requests.length = 0
		first.click('logout-all')
		assert.equal(first.text('pending'), 'true')
		await until(() => first.reloads.length > 0, 'the document load')
		assert.deepEqual(first.reloads, ['reload'])
		assert.deepEqual(
			first.requests.filter((request) => request.startsWith('POST')),
			['POST /_meeko/session/logout'],
		)
		assert.equal(first.text('who'), 'out')
		assert.equal(jar.has('meeko.sid'), false)
		assert.equal(await isLoggedIn(app, phone), false, 'the other device is closed too')
		assert.equal(await isLoggedIn(app, grace), true)
		// The other tab of this browser hides the user, confirms with the server and drops its token.
		await until(() => second.text('who') === 'out', 'the other tab')
		await until(() => second.requests.includes('GET /_meeko/session'), "the other tab's confirmation")
		await untilRouteData(second)
		await until(() => second.browser.document.querySelector('meta[name="meeko-csrf-token"]') === null, "the other tab's token")
		assert.deepEqual(second.reloads, [])
		assert.deepEqual([...first.errors, ...second.errors], [])
	} finally {
		closeTabs()
		await app.close()
	}
})

test('logoutOthers() keeps this tab signed in, adopts the rotated CSRF token and the other tabs read it once', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const mine = await loginAs(app)
		const phone = await loginAs(app, 'ada', 'Safari on iPhone')
		const grace = await loginAs(app, 'grace')
		const jar = sessionJar(mine)
		const first = await openTab(app, jar)
		const second = await openTab(app, jar)
		first.requests.length = 0
		second.requests.length = 0
		assert.equal(first.text('token'), mine.token)
		first.click('logout-others')
		assert.equal(first.text('pending'), 'true')
		await until(() => first.text('revoked') === '1', 'the count')
		assert.equal(first.text('pending'), 'false')
		assert.equal(first.text('who'), 'in:ada')
		assert.deepEqual(first.reloads, [], 'no document load: this session stays')
		const token = first.text('token')
		assert.ok(token !== '-' && token !== mine.token)
		assert.equal(first.browser.document.querySelector('meta[name="meeko-csrf-token"]')?.getAttribute('content'), token)
		assert.notEqual(jar.get('meeko.sid'), mine.cookie.split('=')[1], 'the cookie rotated')
		assert.equal(await isLoggedIn(app, { cookie: `meeko.sid=${jar.get('meeko.sid')}` }), true)
		assert.equal(await isLoggedIn(app, phone), false)
		assert.equal(await isLoggedIn(app, grace), true)
		// The other tab of this browser reads the new token (and nothing else changes for it).
		await until(() => second.text('token') === token, "the other tab's token")
		assert.equal(second.text('who'), 'in:ada')
		assert.deepEqual(second.reloads, [])
		await new Promise((done) => setTimeout(done, 50))
		assert.equal(second.requests.filter((request) => request === 'GET /_meeko/session').length, 1)
		assert.equal(first.requests.filter((request) => request === 'GET /_meeko/session').length, 0, 'no message goes back and forth')
		// Its next mutation works with the rotated token.
		second.click('logout-others')
		await until(() => second.text('revoked') === '0', 'the second call')
		assert.equal(second.text('failure'), '-')
		assert.equal(first.text('who'), 'in:ada')
		assert.deepEqual([...first.errors, ...second.errors], [])
	} finally {
		closeTabs()
		await app.close()
	}
})

test("sessions() lists the devices and revokeSession() revokes them: another user's id is false, this browser's id is a logout", { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const mine = await loginAs(app)
		const phone = await loginAs(app, 'ada', 'Safari on iPhone')
		const grace = await loginAs(app, 'grace')
		const jar = sessionJar(mine)
		const first = await openTab(app, jar)
		const second = await openTab(app, jar)
		first.requests.length = 0
		first.click('list')
		assert.equal(first.text('pending'), 'true')
		await until(() => first.text('devices') !== '-', 'the list')
		const list = JSON.parse(first.text('devices')) as AuthSession[]
		assert.equal(list.length, 2)
		assert.deepEqual(first.requests, ['GET /_meeko/session/devices'])
		const [mineId, phoneId, graceId] = [await publicId(app, mine), await publicId(app, phone), await publicId(app, grace)] as [string, string, string]
		assert.deepEqual(list.map((session) => session.id).sort(), [mineId, phoneId].sort())
		assert.equal(list.find((session) => session.current)!.id, mineId)
		assert.equal(first.text('pending'), 'false')
		const revoke = (id: string, button = 'revoke'): void => {
			first.browser.document.getElementById(button)!.setAttribute('data-id', id)
			first.click(button)
		}
		// Another user's id: the server says it is not there, and the call is `false`.
		revoke(graceId)
		await until(() => first.text('revoked') === 'false', 'the refused id')
		assert.equal(await isLoggedIn(app, grace), true)
		assert.equal(first.text('failure'), '-')
		// One of the user's own other sessions.
		revoke(phoneId)
		await until(() => first.text('revoked') === 'true', 'the revocation')
		assert.equal(await isLoggedIn(app, phone), false)
		assert.equal(first.text('who'), 'in:ada')
		assert.deepEqual(first.reloads, [])
		// This browser's own session is a logout: the redirect, the anonymous state and the other tab.
		revoke(mineId, 'revoke-home')
		await until(() => first.reloads.length > 0, 'the document load')
		assert.deepEqual(first.reloads, [`${origin}/?gone=1`])
		assert.equal(first.text('who'), 'out')
		assert.equal(first.text('token'), '-')
		assert.equal(jar.has('meeko.sid'), false)
		await until(() => second.text('who') === 'out', 'the other tab')
		await untilRouteData(second)
		assert.deepEqual([...first.errors, ...second.errors], [])
	} finally {
		closeTabs()
		await app.close()
	}
})

test("the device actions reject with the server's code and leave the state alone; a session that ended elsewhere is noticed", { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		// A session without a subject.
		const plain = await login(app)
		const tab = await openTab(app, new Map([['meeko.sid', plain.cookie.split('=')[1]!]]))
		for (const [button, count] of [
			['list', 1],
			['logout-others', 2],
			['logout-all', 3],
		] as const) {
			tab.click(button)
			await until(() => tab.requests.length >= count, button)
			await until(() => tab.text('pending') === 'false', button)
			assert.equal(tab.text('failure'), 'ClientError:SESSION_SUBJECT_REQUIRED', button)
		}
		assert.equal(tab.text('who'), 'in:ada')
		assert.deepEqual(tab.reloads, [])
		assert.equal(await isLoggedIn(app, plain), true)
		tab.dispose()

		// A subject session that another browser closed: the tab learns it instead of staying "logged in".
		const mine = await loginAs(app)
		const stale = await openTab(app, sessionJar(mine))
		await postForm(app, LOGOUT, mutation(mine))
		stale.click('list')
		await until(() => stale.text('failure') === 'ClientError:UNAUTHENTICATED', 'the refusal')
		await until(() => stale.text('who') === 'out', 'the refreshed state')
		assert.deepEqual(stale.requests, ['GET /_meeko/session/devices', 'GET /_meeko/session'])
		assert.deepEqual(stale.errors, [])
	} finally {
		closeTabs()
		await app.close()
	}
})

test('the device actions check their input before any request', { timeout: 60_000 }, async () => {
	const { app } = await serve({ auth: { user: (context: RequestContext) => (context.session.current ? { name: 'ada' } : null) } })
	try {
		const mine = await loginAs(app)
		const tab = await openTab(app, sessionJar(mine))
		tab.requests.length = 0
		for (const [button, id] of [
			['revoke', ''],
			['revoke-home', ''],
		] as const) {
			tab.browser.document.getElementById(button)!.setAttribute('data-id', id)
			tab.click(button)
			await until(() => tab.text('failure') !== '-', button)
			assert.equal(tab.text('failure'), 'TypeError:', button)
		}
		await flush()
		assert.deepEqual(tab.requests, [])
	} finally {
		closeTabs()
		await app.close()
	}
})
