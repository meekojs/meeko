/**
 * The server half of `useAuth()`: what a request knows of its user (computed once per request,
 * from the Meeko session or the application's own authentication, and projected by `auth.user`),
 * `GET /_meeko/session` and `POST /_meeko/session/logout`. Server code only: the browser bundle
 * never imports it.
 */
import type { AuthSnapshot, AuthWireSnapshot } from '../../shared/auth'
import type { ServerErrorObserver } from '../errors'
import type { ServerAuthOptions } from './definition'
import type { RequestContext } from './request-context'
import type { SessionHandle, SessionManager } from './sessions'

import { provideServerAuth } from '../../app/runtime/auth-context'
import { serializeJson } from '../../core/server'
import { anonymousAuth, AUTH_LOGOUT_ENDPOINT, AUTH_SESSION_ENDPOINT, DEFAULT_LOGIN_PATH, isPlainObject, isSameSitePath } from '../../shared/auth'
import { errorResponse, finish, guard } from '../contract-runtime'
import { ApiError, normalizeServerError, reportServerError } from '../errors'
import { sameOriginPath } from '../forms/index'
import { warnOnce } from './env'
import { activeRequestOf, responseStateOf, sessionOf } from './request-context'
import { hasAuthenticator, isAuthenticated, isDisabledSession, isSessionOriginAllowed } from './sessions'
import { boundedText } from './theme-endpoint'

type AuthFunction<R> = (context: RequestContext<unknown, unknown>) => R

/** `auth` of `server/runtime.ts`, checked once at startup. */
export interface ResolvedServerAuth {
	readonly user?: AuthFunction<unknown> | undefined
	readonly logout?: AuthFunction<unknown> | undefined
	readonly loginPath: string
	/** The application renders for `meeko build` (prerendered pages, static shells): no request has a user. */
	readonly build: boolean
}

/**
 * Checks `auth` of `server/runtime.ts`: an object whose `user` and `logout` are functions and whose
 * `loginPath` is a path of this site.
 * @throws {TypeError} With the field that is wrong.
 */
export function resolveServerAuth(value: unknown, build = false): ResolvedServerAuth {
	if (value === undefined) return { loginPath: DEFAULT_LOGIN_PATH, build }
	if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('server/runtime.ts: auth must be an object, such as { user: (context) => ({ name }) }')
	const options = value as ServerAuthOptions
	for (const key of Object.keys(options)) {
		if (key !== 'user' && key !== 'logout' && key !== 'loginPath') throw new TypeError(`server/runtime.ts: auth has an unknown field ${key}; use user, logout or loginPath`)
	}
	if (options.user !== undefined && typeof options.user !== 'function') throw new TypeError('server/runtime.ts: auth.user must be a function of the request context that returns the public user or null')
	if (options.logout !== undefined && typeof options.logout !== 'function') throw new TypeError('server/runtime.ts: auth.logout must be a function of the request context')
	if (options.loginPath !== undefined && !isSameSitePath(options.loginPath)) throw new TypeError(`server/runtime.ts: auth.loginPath must be a path of this site, such as "/login"; got ${JSON.stringify(options.loginPath)}`)
	return {
		user: options.user as AuthFunction<unknown> | undefined,
		logout: options.logout as AuthFunction<unknown> | undefined,
		loginPath: options.loginPath ?? DEFAULT_LOGIN_PATH,
		build,
	}
}

const configurations = new WeakMap<SessionManager<unknown>, ResolvedServerAuth>()

/** @internal Gives the requests of `sessions` the application's `auth`. */
export function registerServerAuth(sessions: SessionManager<unknown>, auth: ResolvedServerAuth): void {
	configurations.set(sessions, auth)
}

/** The manager of a handle, which a host's own request context also carries. */
function managerOf(session: SessionHandle<unknown> | undefined): SessionManager<unknown> | undefined {
	const manager = (session as unknown as { readonly manager?: SessionManager<unknown> } | undefined)?.manager
	return typeof manager === 'object' && manager !== null ? manager : undefined
}

function then<T, R>(value: PromiseLike<T> | T, next: (value: T) => R | PromiseLike<R>): R | PromiseLike<R> {
	return typeof (value as PromiseLike<T> | null)?.then === 'function' ? (value as PromiseLike<T>).then(next) : next(value as T)
}

/** A projection as it travels: a copy of a plain JSON object, or `null`. */
function publicUser(value: unknown): unknown {
	if (value === undefined || value === null) return null
	if (!isPlainObject(value)) throw new TypeError('server/runtime.ts: auth.user must return a plain object with the public user (such as { name, role }) or null')
	// The browser receives exactly this copy: no getters, prototypes nor values JSON cannot carry.
	return JSON.parse(serializeJson(value)) as unknown
}

/**
 * The state of one request. With the Meeko session and no `auth.user` it is known at once; the
 * application's `isAuthenticated` and an asynchronous `auth.user` make it a promise. A failure is
 * kept, so every reader of the request sees it.
 */
class RequestAuth {
	/** Read by a render, `getAuth()` or `requireUser()`: the response depends on the user. */
	used = false
	private state: { readonly value: AuthWireSnapshot } | { readonly error: unknown } | { readonly promise: PromiseLike<AuthWireSnapshot> } | undefined

	constructor(private readonly context: RequestContext<unknown, unknown>) {}

	read(): AuthWireSnapshot | PromiseLike<AuthWireSnapshot> {
		this.used = true
		return this.load()
	}

	load(): AuthWireSnapshot | PromiseLike<AuthWireSnapshot> {
		const state = this.state
		if (state && 'value' in state) return state.value
		if (state && 'error' in state) throw state.error
		if (state) return state.promise
		let result: AuthWireSnapshot | PromiseLike<AuthWireSnapshot>
		try {
			result = computeAuth(this.context)
		} catch (error) {
			this.state = { error }
			throw error
		}
		if (typeof (result as PromiseLike<AuthWireSnapshot>).then !== 'function') {
			this.state = { value: result as AuthWireSnapshot }
			return result
		}
		const promise = Promise.resolve(result).then(
			(value) => {
				this.state = { value }
				return value
			},
			(error: unknown) => {
				this.state = { error }
				throw error
			},
		)
		this.state = { promise }
		return promise
	}

	csrfToken(): string | undefined {
		const session = sessionOf(this.context)
		return isDisabledSession(session) ? undefined : session.current?.csrfToken
	}

	loginPath(): string {
		const manager = managerOf(sessionOf(this.context))
		return (manager && configurations.get(manager)?.loginPath) ?? DEFAULT_LOGIN_PATH
	}

	/**
	 * Whether a response that read the state belongs to its visitor alone. An anonymous state shared
	 * by every request without a session cookie is not; one that the application's own
	 * authentication decides, or a signed-in one, is.
	 */
	personal(): boolean {
		if (!this.used) return false
		const state = this.state
		if (!state || !('value' in state)) return true
		if (state.value.loggedIn) return true
		const session = sessionOf(this.context)
		const manager = managerOf(session)
		return isDisabledSession(session) || (manager !== undefined && hasAuthenticator(manager))
	}
}

/** One state per request, shared by the contexts derived from it (local API calls). */
const requests = new WeakMap<object, RequestAuth>()

/** The auth state of the request of `context`. */
export function requestAuth(context: RequestContext<unknown, unknown>): RequestAuth {
	const owner: object = responseStateOf(context) ?? context
	let auth = requests.get(owner)
	if (!auth) requests.set(owner, (auth = new RequestAuth(context)))
	return auth
}

/** Whether the response of `context` shows its visitor's user and must never be shared by a cache. */
export function authResponsePersonal(context: RequestContext<unknown, unknown>): boolean {
	return requests.get(responseStateOf(context) ?? context)?.personal() ?? false
}

/**
 * What a request knows of its user. `loggedIn` follows the rule of `auth: "required"`: the
 * application's `isAuthenticated` if it declares one, else the Meeko session. With `auth.user`,
 * `loggedIn` is `user !== null`, and the projection only runs for an authenticated request (with
 * `sessions: false` and no `isAuthenticated`, for every request: it is the only judge).
 */
function computeAuth(context: RequestContext<unknown, unknown>): AuthWireSnapshot | PromiseLike<AuthWireSnapshot> {
	const session = sessionOf(context)
	const manager = managerOf(session)
	const options = manager ? configurations.get(manager) : undefined
	if (options?.build) {
		const pathname = new URL(context.request.url).pathname
		warnOnce(`auth:build:${pathname}`, `[meeko] ${pathname} lee useAuth() o getAuth() y se genera en el build: su HTML muestra un visitante anónimo y el navegador pide la sesión al hidratar. Use render: "ssr" en las páginas que muestran al usuario.`)
		return { ...anonymousAuth, stale: true }
	}
	const project = options?.user
	const disabled = isDisabledSession(session)
	const decide = (authenticated: boolean): AuthWireSnapshot | PromiseLike<AuthWireSnapshot> => {
		if (!project) return { loggedIn: authenticated, user: null }
		if (!authenticated) return anonymousAuth
		return then(project(context), (value) => {
			const user = publicUser(value)
			return user === null ? anonymousAuth : { loggedIn: true, user }
		})
	}
	if (manager && hasAuthenticator(manager)) return isAuthenticated(context, session, manager).then(decide)
	if (!disabled) return decide(session.current !== undefined)
	if (project) return decide(true)
	throw new Error('useAuth() and getAuth() have no way to know the user: server/runtime.ts disables Meeko sessions (sessions: false) and declares neither isAuthenticated nor auth.user. Declare auth.user (the public user, or null), or isAuthenticated.')
}

// `useAuth()`, `getAuth()` and `requireUser()` of the request that the server is serving.
provideServerAuth({
	current: () => {
		const active = activeRequestOf()
		return active ? requestAuth(active.context) : undefined
	},
})

/** Whether `pathname` is one of the endpoints of `useAuth()`. */
export function isAuthEndpoint(pathname: string): boolean {
	return pathname === AUTH_SESSION_ENDPOINT || pathname === AUTH_LOGOUT_ENDPOINT
}

/** What the endpoints need from the application. */
export interface AuthEndpointHost {
	readonly sessions: SessionManager<unknown>
	readonly createContext: (request: Request) => Promise<RequestContext>
	readonly onError: ServerErrorObserver
}

/** The logout form has a few short fields; anything longer is not that form. */
const maxLogoutBody = 2048

const noStore = { 'cache-control': 'no-store' } as const

function plain(status: number, text: string, headers: Record<string, string> = {}): Response {
	return new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...noStore, ...headers } })
}

function json(status: number, value: unknown, headers: Record<string, string> = {}, head = false): Response {
	return new Response(head ? null : serializeJson(value), {
		status,
		headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', ...noStore, ...headers },
	})
}

/**
 * Serves `GET /_meeko/session` and `POST /_meeko/session/logout`. Both answer with the cookies the
 * request wrote (a provider that renews its token, the cleared session) and the CSRF token of the
 * session, like an API route.
 */
export async function authEndpoint(request: Request, host: AuthEndpointHost): Promise<Response> {
	const pathname = new URL(request.url).pathname
	return pathname === AUTH_SESSION_ENDPOINT ? sessionEndpoint(request, host) : logoutEndpoint(request, host)
}

/**
 * `GET /_meeko/session`: `{ loggedIn, user }` of the request, never cached (`no-store`, `Vary:
 * Cookie`). Another site cannot read it (no CORS), and a request the browser marks cross-site or
 * same-site is refused, so the size of the answer cannot tell another site whether its visitor is
 * signed in here.
 */
async function sessionEndpoint(request: Request, host: AuthEndpointHost): Promise<Response> {
	if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, 'Method Not Allowed', { allow: 'GET, HEAD' })
	const site = request.headers.get('sec-fetch-site')?.trim().toLowerCase()
	if ((site === 'cross-site' || site === 'same-site') && !isSessionOriginAllowed(request, host.sessions)) return json(403, { code: 'INVALID_ORIGIN', status: 403 })
	let context: RequestContext | undefined
	try {
		context = await host.createContext(request)
		const snapshot = await requestAuth(context).load()
		const body: AuthSnapshot = { loggedIn: snapshot.loggedIn, user: snapshot.user as AuthSnapshot['user'] }
		const response = finish(json(200, body, { vary: 'Cookie', 'cross-origin-resource-policy': 'same-origin' }, request.method === 'HEAD'), context)
		// The CSRF token of this request's session, also when it has none: a tab whose session ended elsewhere drops its own.
		if (!isDisabledSession(sessionOf(context)) && !response.headers.has('x-meeko-csrf-token')) response.headers.set('x-meeko-csrf-token', '')
		return response
	} catch (error) {
		return failure(error, context, true, host)
	}
}

/**
 * `POST /_meeko/session/logout`: the checks of an authenticated mutation (Origin, Fetch Metadata
 * and, with a Meeko session, the CSRF token of `x-meeko-csrf` or of the `_csrf` field), then
 * `auth.logout` and the revocation of the session's family. `logout()` asks for JSON and receives
 * the anonymous state; a native form (`application/x-www-form-urlencoded`) receives a `303` to its
 * `redirect` field, a path of this site, or `/`. `scope` names what to close: only the current
 * session (`current`, the default) for now.
 */
async function logoutEndpoint(request: Request, host: AuthEndpointHost): Promise<Response> {
	if (request.method !== 'POST') return plain(405, 'Method Not Allowed', { allow: 'POST' })
	const wantsJson = (request.headers.get('accept') ?? '').toLowerCase().includes('application/json')
	const reject = (status: number, code: string): Response => (wantsJson ? json(status, { code, status }) : plain(status, code))
	// Before the session store is read: another site's form is refused at once.
	if (!isSessionOriginAllowed(request, host.sessions)) return reject(403, 'INVALID_ORIGIN')
	const type = (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
	if (type !== '' && type !== 'application/x-www-form-urlencoded') return reject(415, 'UNSUPPORTED_MEDIA_TYPE')
	const text = await boundedText(request, maxLogoutBody)
	if (text === undefined) return reject(413, 'PAYLOAD_TOO_LARGE')
	const form = new URLSearchParams(text)
	let context: RequestContext | undefined
	try {
		context = await host.createContext(request)
		await guard({ origin: 'required' }, context, host.sessions, true, form.get('_csrf') ?? undefined)
		const scope = form.get('scope')
		if (scope !== null && scope !== '' && scope !== 'current') throw new ApiError('INVALID_LOGOUT_SCOPE', 400)
		await closeSession(context)
		if (wantsJson) return finish(json(200, anonymousAuth), context)
		const location = sameOriginPath(form.get('redirect'), new URL(request.url).origin)
		return finish(new Response(null, { status: 303, headers: { location, ...noStore } }), context)
	} catch (error) {
		return failure(error, context, wantsJson, host)
	}
}

/**
 * Closes the session of the request: `auth.logout` (the application's provider), then the Meeko
 * session, revoked even if `auth.logout` failed. With `sessions: false` there is nothing else to
 * close, so `auth.logout` is required.
 */
async function closeSession(context: RequestContext): Promise<void> {
	const session = sessionOf(context)
	const manager = managerOf(session)
	const logout = manager ? configurations.get(manager)?.logout : undefined
	if (isDisabledSession(session)) {
		if (!logout) throw new Error('POST /_meeko/session/logout has nothing to close: server/runtime.ts disables Meeko sessions (sessions: false) and does not declare auth.logout. Declare auth.logout(context) to sign out of your provider.')
		await logout(context)
		return
	}
	let failed: { readonly error: unknown } | undefined
	if (logout) {
		try {
			await logout(context)
		} catch (error) {
			failed = { error }
		}
	}
	await session.revoke()
	if (failed) throw failed.error
}

/** An error of an endpoint: JSON for `fetch`, text for a form; the cookies of the request still go out. */
function failure(error: unknown, context: RequestContext | undefined, wantsJson: boolean, host: AuthEndpointHost): Response {
	const requestId = context?.requestId ?? crypto.randomUUID()
	reportServerError(error, requestId, host.onError)
	const known = normalizeServerError(error)
	const response = wantsJson ? errorResponse(error, requestId) : plain(known.status, known.status >= 500 ? 'Internal Server Error' : known.code, { 'x-request-id': requestId })
	response.headers.set('cache-control', 'no-store')
	return context ? finish(response, context) : response
}
