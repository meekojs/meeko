import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import type { ClientComponent } from '../src/app/runtime/client.ts'
import type { AppManifest, RequestContext, ServerApp, ServerRuntime } from '../src/framework-server.ts'
import type { InternalServerApp } from '../src/server/runtime/app.ts'

import { mountClientApp } from '../src/app/runtime/client.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { compile } from '../src/compiler.ts'
import { createServerApp, defineApiRoute, defineServerRuntime, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { getAuth, requireUser } from '../src/framework.ts'
import { staticAppDiagnostics } from '../src/framework/static-adapter.ts'
import { defineServerRouteMiddleware } from '../src/server/middleware/definitions.ts'
import { renderPage } from '../src/server/runtime/app.ts'
import { resolveServerAuth } from '../src/server/runtime/auth.ts'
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
const who = (): string => {
	const user = auth.user.value as { name?: string } | null;
	return auth.loggedIn.value ? \`in:\${user?.name ?? "-"}\` : "out";
};
const fail = (error: unknown): void => {
	failure.value = error instanceof Error ? \`\${error.name}:\${(error as { code?: string }).code ?? ""}\` : String(error);
};
</script>
<template><header><span id="who">{who()}</span><span id="pending">{String(auth.pending.value)}</span><span id="token">{auth.csrfToken.value ?? "-"}</span><span id="failure">{failure.value || "-"}</span><button id="logout" type="button" on:click="() => auth.logout().catch(fail)">salir</button><button id="logout-home" type="button" on:click="() => auth.logout({ redirect: '/?bye=1' }).catch(fail)">salir</button><button id="logout-evil" type="button" on:click="() => auth.logout({ redirect: '//evil.example/x' }).catch(fail)">salir</button><button id="refresh" type="button" on:click="() => auth.refresh().catch(fail)">leer</button></header><main><component is="props.outlet"></component></main></template>`

const sources: Record<string, string> = {
	'app.meeko': layout,
	'index.meeko': '<template><p id="home">home</p></template>',
	'account.meeko': '<template><p id="account">account</p></template>',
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
])

const manifest: AppManifest = {
	version: 1,
	routes,
	server: { api: [{ kind: 'api', file: '/server/api/login.post.ts', pathname: '/api/login', method: 'POST', clientKey: 'login' }], rpc: [], socket: [] },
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

async function serve(runtime: Partial<ServerRuntime<{ user?: () => { name: string; token: string } | null }>> = {}, options: { production?: boolean; prerendering?: boolean } = {}): Promise<Fixture> {
	const { modules } = await components()
	const errors: unknown[] = []
	const loaded: unknown[] = []
	const all: Record<string, unknown> = {
		...modules,
		'/app/pages/account.route.ts': { route: { load: async () => ({ auth: loaded[loaded.push(await getAuth()) - 1] }) } },
		'/app/pages/cached.route.ts': { route: { cache: { etag: () => 'v1' } } },
		'/app/pages/stream.route.ts': { route: { render: 'stream', earlyHead: true, load: () => ({ ok: true }) } },
		'/app/middleware/auth.server.ts': {
			default: defineServerRouteMiddleware(
				async () => {
					await requireUser()
				},
				{ global: false },
			),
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

test('a projection that is not a plain object fails the request instead of sending it', { timeout: 60_000 }, async () => {
	const { app, errors } = await serve({ auth: { user: () => 'ada' as never } })
	try {
		const { cookie } = await login(app)
		const response = await app.fetch(new Request(`${origin}/_meeko/session`, { headers: { cookie } }))
		assert.equal(response.status, 500)
		assert.doesNotMatch(await response.text(), /ada/)
		assert.match(String(errors[0]), /auth\.user must return a plain object/)
	} finally {
		await app.close()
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
	assert.deepEqual(resolveServerAuth(undefined), { loginPath: '/login', build: false })
	for (const [value, message] of [
		['yes', /auth must be an object/],
		[{ user: 'ada' }, /auth\.user must be a function/],
		[{ logout: true }, /auth\.logout must be a function/],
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

async function openTab(app: ServerApp, jar: Jar, path = '/', document?: string): Promise<Tab> {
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
		await until(() => second.requests.includes('GET /'), "the other tab's route data")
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
