import type { ReadonlySignal, Signal } from '../../core/reactivity'
import type { RequiredPermissions } from '../../shared/access'
import type { AuthLogoutOptions, AuthRevokeSessionOptions, AuthSession, AuthState, AuthWireSnapshot } from '../../shared/auth'

import { batch, isDryRender, signal, untrack } from '../../core/reactivity'
import { grants } from '../../shared/access'
import { anonymousAuth, AUTH_CHANNEL, AUTH_DEVICE_REVOKE_ENDPOINT, AUTH_DEVICES_ENDPOINT, AUTH_LOGOUT_ENDPOINT, AUTH_SESSION_ENDPOINT, isPlainObject, isSameSitePath, readAuthSessions, readAuthSnapshot } from '../../shared/auth'
import { ClientError } from '../../shared/clients'
import { currentBrowser } from '../composables/useStorage'
import { afterMountBatch, setupPhase } from './lifecycle'

/** What the mounted application gives the session state of its window. */
export interface BrowserAuthHost {
	/** The `fetch` of the application's navigations. */
	readonly fetch: typeof fetch
	/** `false` on a static host: there is no server to ask nor to log out from. */
	readonly server: boolean
	/**
	 * The user changed: the application drops what it keeps of the previous one (the data a link
	 * prefetched, the loaded data of unmounted components) and, when another tab changed it, loads
	 * the data of the current page again, so a page that needs a session redirects as the server says.
	 */
	readonly identityChanged: (remote: boolean) => void
	/** A failure of a refresh nobody awaits (another tab, a token change) goes to the app's observer. */
	readonly report: (error: unknown) => void
}

/** What a tab tells the others. Anything else on the channel is ignored. */
type AuthMessage =
	| { readonly type: 'logout' }
	| { readonly type: 'state'; readonly state: AuthWireSnapshot }
	// The session of this browser rotated its id and CSRF token (`logoutOthers()`): the others read the new one.
	| { readonly type: 'token' }

/** Where a change comes from: this tab's code or a page payload, or another tab. */
type ChangeSource = 'local' | 'remote'

function sameIdentity(a: AuthWireSnapshot | undefined, b: AuthWireSnapshot | undefined): boolean {
	if (!a || !b) return a === b
	// Permissions come in the order of `defineAccess`: losing one is a change, as another user is.
	return a.loggedIn === b.loggedIn && JSON.stringify([a.user, a.permissions]) === JSON.stringify([b.user, b.permissions])
}

function readonlyView<T>(read: () => T): ReadonlySignal<T> {
	return Object.freeze({
		get value() {
			return read()
		},
	})
}

const csrfMetaSelector = 'meta[name="meeko-csrf-token"]'

/**
 * The session state of a mounted browser application: one per window. It hydrates with the
 * server's snapshot and then follows the session: `refresh()` and `logout()`, the snapshots that
 * navigation payloads carry, the CSRF token that a login or a logout through `api.*`, `rpc.*` or
 * `useForm` rotates, and the other tabs of the origin through a `BroadcastChannel`.
 */
export class BrowserAuth {
	readonly state: AuthState
	/** `undefined` while the state is unknown: no snapshot yet, or one rendered without a request. */
	private readonly snapshot: Signal<AuthWireSnapshot | undefined>
	private readonly pendingCount = signal(0)
	private readonly token: Signal<string | undefined>
	/** The token this state already accounts for; a different one means the session changed. */
	private knownToken: string | undefined
	private started = false
	private disposed = false
	private channel: BroadcastChannel | undefined
	private observer: MutationObserver | undefined
	private checkTimer: ReturnType<Window['setTimeout']> | undefined
	/** A payload brought a snapshot since the last check: a token change in the same commit needs no request. */
	private receivedSinceCheck = false
	/** The CSRF token changed since the last check. */
	private tokenChanged = false
	private refreshing: AbortController | undefined
	/** The snapshot of the document is one rendered without a request, or none: the browser asks once. */
	private settled: boolean
	/** The question of an unknown state in flight, shared by everyone who needs the answer. */
	private asking: Promise<void> | undefined
	/** Until the application hydrates, components render the snapshot of the document: what arrives earlier waits here. */
	private hydrating = true
	private held: { readonly state: AuthWireSnapshot; readonly source: ChangeSource } | undefined

	constructor(
		private readonly browser: Window,
		private readonly host: BrowserAuthHost,
		initial: unknown,
	) {
		const read = readAuthSnapshot(initial)
		// Hydration renders what the server rendered, a stale snapshot included; `settle` replaces it.
		this.snapshot = signal<AuthWireSnapshot | undefined>(read)
		this.settled = read !== undefined && read.stale !== true
		this.knownToken = this.readToken()
		this.token = signal(this.knownToken)
		const current = (): AuthWireSnapshot => this.snapshot.value ?? anonymousAuth
		this.state = Object.freeze({
			user: readonlyView(() => current().user as AuthState['user']['value']),
			loggedIn: readonlyView(() => current().loggedIn),
			can: (permission: RequiredPermissions) => grants(current().permissions, permission),
			pending: readonlyView(() => this.pendingCount.value > 0),
			csrfToken: readonlyView(() => this.token.value),
			logout: (options?: AuthLogoutOptions) => this.logout(options),
			refresh: () => this.refresh('local'),
			logoutOthers: () => this.logoutOthers(),
			sessions: () => this.sessions(),
			revokeSession: (id: string, options?: AuthRevokeSessionOptions) => this.revokeSession(id, options),
		})
		// A document whose server rendered the state is an application that uses it: it follows the
		// other tabs from the start, also on a page that does not read it.
		if (read !== undefined) this.start()
	}

	/** The state for a component script. An unknown state is asked for once the component mounts. */
	use(): AuthState {
		this.start()
		// A dry pass of a navigation only loads data: the payload it commits usually brings the state.
		if (!this.settled && this.host.server && !isDryRender()) {
			this.settled = true
			const ask = (): void => {
				if (!this.disposed) this.ask().catch(this.host.report)
			}
			if (setupPhase() === 'mount') afterMountBatch(ask)
			else queueMicrotask(ask)
		}
		return this.state
	}

	/**
	 * The state for `app.auth()` of a plugin, which may run before hydration: the known one, or the
	 * server's answer when the document carries none (no component of the page reads it) or a stale one.
	 */
	async current(): Promise<AuthWireSnapshot> {
		for (;;) {
			const known = this.held?.state ?? untrack(() => this.snapshot.value)
			if (known && !known.stale) return known
			if (this.disposed || !this.host.server) return anonymousAuth
			// A newer refresh aborts this one, which then brings nothing.
			await this.ask()
		}
	}

	private ask(): Promise<void> {
		this.asking ??= this.refresh('local').finally(() => {
			this.asking = undefined
		})
		return this.asking
	}

	/** The application hydrated: what arrived meanwhile reaches its components. */
	hydrated(): void {
		this.hydrating = false
		this.token.value = this.knownToken
		const held = this.held
		this.held = undefined
		if (held && !this.disposed) this.apply(held.state, held.source)
	}

	/** The snapshot of a navigation or a refresh payload: the server's word for this request. */
	receive(value: unknown): void {
		const next = readAuthSnapshot(value)
		if (!next || this.disposed) return
		if (next.stale) {
			// A stored payload (a prerendered page) knows nobody: ask the server, if anybody listens.
			if (this.started && this.host.server) this.refresh('local').catch(this.host.report)
			return
		}
		this.receivedSinceCheck = true
		this.scheduleCheck()
		this.apply(next, 'local')
	}

	/** `GET /_meeko/session`: the latest call wins, an earlier one in flight is aborted. */
	async refresh(source: ChangeSource): Promise<void> {
		if (this.disposed) return
		if (!this.host.server) throw new Error('useAuth().refresh() needs a Meeko server; a static site has no session')
		this.refreshing?.abort()
		const control = new AbortController()
		this.refreshing = control
		this.pendingCount.value++
		try {
			const response = await this.host.fetch(new URL(AUTH_SESSION_ENDPOINT, this.browser.location.href).href, {
				credentials: 'same-origin',
				headers: { accept: 'application/json' },
				signal: control.signal,
			})
			if (!response.ok) throw await clientError(response)
			const next = readAuthSnapshot(await response.json())
			if (!next || next.stale) throw new ClientError('INVALID_RESPONSE', response.status, response.headers.get('x-request-id') ?? undefined)
			if (control.signal.aborted || this.disposed) return
			this.applyToken(response.headers.get('x-meeko-csrf-token'))
			this.apply(next, source)
		} catch (error) {
			if (control.signal.aborted || this.disposed) return
			throw error
		} finally {
			if (this.refreshing === control) this.refreshing = undefined
			this.pendingCount.value--
		}
	}

	/** `POST /_meeko/session/logout`, then the anonymous state, the other tabs and a document load. */
	async logout(options: AuthLogoutOptions = {}): Promise<void> {
		if (this.disposed) return
		if (typeof options !== 'object' || options === null) throw new TypeError('useAuth().logout(options): options must be an object, such as { redirect: "/" }')
		if (options.everywhere !== undefined && typeof options.everywhere !== 'boolean') throw new TypeError('useAuth().logout(options): everywhere must be a boolean')
		if (!this.host.server) throw new Error('useAuth().logout() needs a Meeko server; a static site has no session')
		const target = this.sessionTarget('logout', options.redirect)
		// A refresh in flight would bring back the state before the logout.
		this.refreshing?.abort()
		this.pendingCount.value++
		try {
			const response = await this.submit(AUTH_LOGOUT_ENDPOINT, options.everywhere ? { scope: 'all' } : {})
			await response.body?.cancel().catch(() => {})
			if (this.disposed) return
			this.finishLogout(response, target)
		} finally {
			this.pendingCount.value--
		}
	}

	/**
	 * `POST /_meeko/session/logout` with `scope=others`: the user's other sessions end, this one stays
	 * and rotates its CSRF token, which the response brings; the other tabs of this browser read it.
	 */
	async logoutOthers(): Promise<number | undefined> {
		if (this.disposed) return undefined
		if (!this.host.server) throw new Error('useAuth().logoutOthers() needs a Meeko server; a static site has no session')
		// A refresh in flight carries the token that is about to rotate.
		this.refreshing?.abort()
		this.pendingCount.value++
		try {
			const response = await this.submit(AUTH_LOGOUT_ENDPOINT, { scope: 'others' })
			const body = await responseRecord(response)
			if (this.disposed) return undefined
			this.applyToken(response.headers.get('x-meeko-csrf-token'))
			this.post({ type: 'token' })
			return typeof body.revoked === 'number' ? body.revoked : undefined
		} finally {
			this.pendingCount.value--
		}
	}

	/** `GET /_meeko/session/devices`: the user's open sessions. */
	async sessions(): Promise<readonly AuthSession[]> {
		if (this.disposed) return []
		if (!this.host.server) throw new Error('useAuth().sessions() needs a Meeko server; a static site has no session')
		this.pendingCount.value++
		try {
			const response = await this.host.fetch(new URL(AUTH_DEVICES_ENDPOINT, this.browser.location.href).href, {
				credentials: 'same-origin',
				headers: { accept: 'application/json' },
			})
			if (!response.ok) {
				const error = await clientError(response)
				// The session ended elsewhere: this state learns it from the server.
				if (response.status === 401 && !this.disposed) this.refresh('local').catch(this.host.report)
				throw error
			}
			const sessions = readAuthSessions(await response.json().catch(() => undefined))
			if (!sessions) throw new ClientError('INVALID_RESPONSE', response.status, response.headers.get('x-request-id') ?? undefined)
			return Object.freeze(sessions)
		} finally {
			this.pendingCount.value--
		}
	}

	/**
	 * `POST /_meeko/session/devices/revoke`. `404 SESSION_NOT_FOUND` (an id that is not the user's)
	 * resolves `false`; the session of this browser ends like a `logout()`.
	 */
	async revokeSession(id: string, options: AuthRevokeSessionOptions = {}): Promise<boolean> {
		if (this.disposed) return false
		if (typeof id !== 'string' || id === '') throw new TypeError('useAuth().revokeSession(id): id must be the id of a session of useAuth().sessions()')
		if (typeof options !== 'object' || options === null) throw new TypeError('useAuth().revokeSession(id, options): options must be an object, such as { redirect: "/login" }')
		if (!this.host.server) throw new Error('useAuth().revokeSession() needs a Meeko server; a static site has no session')
		const target = this.sessionTarget('revokeSession', options.redirect)
		this.pendingCount.value++
		try {
			let response: Response
			try {
				response = await this.submit(AUTH_DEVICE_REVOKE_ENDPOINT, { id })
			} catch (error) {
				if (error instanceof ClientError && error.status === 404 && error.code === 'SESSION_NOT_FOUND') return false
				throw error
			}
			const body = await responseRecord(response)
			if (this.disposed) return true
			if (body.current === true) {
				// The session of this browser: a logout, whose refresh in flight must not bring the state back.
				this.refreshing?.abort()
				this.finishLogout(response, target)
			}
			return true
		} finally {
			this.pendingCount.value--
		}
	}

	/** A `POST` of form fields to `endpoint` with the CSRF token; a refused request rejects with its `ClientError`. */
	private async submit(endpoint: string, fields: Record<string, string>): Promise<Response> {
		const token = this.readToken()
		const response = await this.host.fetch(new URL(endpoint, this.browser.location.href).href, {
			method: 'POST',
			credentials: 'same-origin',
			headers: {
				accept: 'application/json',
				'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
				...(token ? { 'x-meeko-csrf': token } : {}),
			},
			body: new URLSearchParams(fields).toString(),
		})
		if (!response.ok) throw await clientError(response)
		return response
	}

	/** The session of this browser ended: the anonymous state, the other tabs and a document load. */
	private finishLogout(response: Response, target: string | undefined): void {
		this.applyToken(response.headers.get('x-meeko-csrf-token') ?? '')
		this.apply(anonymousAuth, 'local', false)
		this.post({ type: 'logout' })
		// A document load leaves nothing of the session in memory: stores, cached data, sockets.
		// The user asked for it, so using the page meanwhile does not cancel it, unlike `loadDocumentAgain`;
		// and a copy in the HTTP cache may still show the session, which `reload()` skips.
		if (target) this.browser.location.assign(target)
		else this.browser.location.reload()
	}

	dispose(): void {
		if (this.disposed) return
		this.disposed = true
		this.refreshing?.abort()
		if (this.checkTimer !== undefined) this.browser.clearTimeout(this.checkTimer)
		this.observer?.disconnect()
		if (this.channel) {
			this.channel.onmessage = null
			this.channel.close()
		}
		this.channel = undefined
		this.observer = undefined
	}

	/** Starts following the other tabs and the CSRF token, once. */
	private start(): void {
		if (this.started || this.disposed) return
		this.started = true
		const Channel = (this.browser as Window & { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel ?? globalThis.BroadcastChannel
		if (typeof Channel === 'function') {
			try {
				this.channel = new Channel(AUTH_CHANNEL)
				this.channel.onmessage = (event: MessageEvent) => this.onMessage(event.data)
			} catch {
				this.channel = undefined
			}
		}
		const head = this.browser.document?.head
		const Observer = (this.browser as Window & { MutationObserver?: typeof MutationObserver }).MutationObserver
		if (head && typeof Observer === 'function') {
			const observer = new Observer(() => this.onTokenMutation())
			observer.observe(head, { subtree: true, childList: true, attributes: true, attributeFilter: ['content', 'name'] })
			this.observer = observer
		}
		// The others learn the state of a document that a native form or another login just loaded.
		const known = untrack(() => this.snapshot.value)
		if (known && !known.stale) this.post({ type: 'state', state: known })
	}

	private onMessage(data: unknown): void {
		if (this.disposed || typeof data !== 'object' || data === null) return
		const message = data as Partial<AuthMessage>
		if (message.type === 'logout') {
			// Hidden at once: the server confirms it and sends the new CSRF token.
			this.apply(anonymousAuth, 'remote')
			if (this.host.server) this.refresh('remote').catch(this.host.report)
			return
		}
		if (message.type === 'token') {
			// The session of this browser rotated in another tab: only the server knows the token that is worth anything now.
			if (this.host.server) this.refresh('remote').catch(this.host.report)
			return
		}
		if (message.type === 'state') {
			const state = readAuthSnapshot((message as { state?: unknown }).state)
			if (
				!state ||
				sameIdentity(
					state,
					untrack(() => this.snapshot.value),
				)
			)
				return
			// Never taken from the message: the server says what this tab's cookie is worth.
			if (this.host.server) this.refresh('remote').catch(this.host.report)
		}
	}

	private onTokenMutation(): void {
		const token = this.readToken()
		const changed = token !== this.knownToken
		this.adoptToken(token)
		if (changed) this.scheduleCheck(true)
	}

	/**
	 * Coalesces what one commit does: a navigation applies its payload's snapshot and its CSRF token
	 * together, so only a token change without a snapshot (a login through `api.*`) asks the server.
	 */
	private scheduleCheck(tokenChanged = false): void {
		if (tokenChanged) this.tokenChanged = true
		if (this.checkTimer !== undefined) return
		this.checkTimer = this.browser.setTimeout(() => {
			this.checkTimer = undefined
			const ask = this.tokenChanged && !this.receivedSinceCheck
			this.tokenChanged = false
			this.receivedSinceCheck = false
			if (ask && this.host.server && !this.disposed) this.refresh('local').catch(this.host.report)
		}, 0)
	}

	/** `undefined` when nothing is known yet: the first snapshot is no change of user. */
	private apply(next: AuthWireSnapshot, source: ChangeSource, announce = true): void {
		const previous = untrack(() => this.snapshot.value)
		const clean: AuthWireSnapshot = { loggedIn: next.loggedIn, user: next.user, ...(next.permissions ? { permissions: next.permissions } : {}) }
		this.settled = true
		if (this.hydrating) {
			this.held = { state: clean, source }
			return
		}
		if (previous && !previous.stale && sameIdentity(previous, clean)) return
		batch(() => {
			this.snapshot.value = clean
		})
		const changed = previous !== undefined && !sameIdentity(previous, clean)
		if (changed) {
			try {
				this.host.identityChanged(source === 'remote')
			} catch (error) {
				this.host.report(error)
			}
		}
		if (announce && source === 'local' && changed) this.post({ type: 'state', state: clean })
	}

	private post(message: AuthMessage): void {
		try {
			this.channel?.postMessage(message)
		} catch {
			/* A closed channel or a value the browser cannot clone: the other tabs learn it later. */
		}
	}

	private readToken(): string | undefined {
		try {
			return this.browser.document?.querySelector(csrfMetaSelector)?.getAttribute('content') || undefined
		} catch {
			return undefined
		}
	}

	/** The CSRF token of a response of this state's own requests, which it already accounts for. */
	private applyToken(token: string | null): void {
		if (token === null) return
		const document = this.browser.document
		let meta = document.querySelector(csrfMetaSelector)
		if (!token) meta?.remove()
		else {
			if (!meta) {
				meta = document.createElement('meta')
				meta.setAttribute('name', 'meeko-csrf-token')
				document.head.append(meta)
			}
			meta.setAttribute('content', token)
		}
		this.adoptToken(token || undefined)
	}

	private adoptToken(token: string | undefined): void {
		this.knownToken = token
		if (!this.hydrating) this.token.value = token
	}

	/** The absolute URL of `redirect`, a path of this site; anything else rejects before the request. */
	private sessionTarget(method: string, redirect: unknown): string | undefined {
		if (redirect === undefined) return undefined
		const origin = this.browser.location.origin
		if (isSameSitePath(redirect)) {
			const url = new URL(redirect, origin)
			if (url.origin === origin) return url.href
		}
		throw new TypeError(`useAuth().${method}(): redirect must be a path of this site, such as "/" or "/login"; got ${JSON.stringify(redirect)}`)
	}
}

/** The JSON object of a successful response; a body that is not one is empty. */
async function responseRecord(response: Response): Promise<Record<string, unknown>> {
	try {
		const payload = (await response.json()) as unknown
		return isPlainObject(payload) ? payload : {}
	} catch {
		return {}
	}
}

async function clientError(response: Response): Promise<ClientError> {
	let record: Record<string, unknown> = {}
	try {
		const payload = (await response.json()) as unknown
		if (payload && typeof payload === 'object') record = payload as Record<string, unknown>
	} catch {
		/* A body that is not Meeko's JSON still gives a normalized error. */
	}
	const code = typeof record.code === 'string' ? record.code : 'HTTP_ERROR'
	const requestId = typeof record.requestId === 'string' ? record.requestId : (response.headers.get('x-request-id') ?? undefined)
	return new ClientError(code, response.status, requestId)
}

/** One session state per browser window, the one `mountClientApp` created. */
const browserAuths = new WeakMap<object, BrowserAuth>()

/** Registers the session state of a mounted application; the returned function releases it. */
export function registerBrowserAuth(browser: Window, auth: BrowserAuth): () => void {
	browserAuths.set(browser, auth)
	return () => {
		if (browserAuths.get(browser) === auth) browserAuths.delete(browser)
		auth.dispose()
	}
}

export function browserAuth(): BrowserAuth | undefined {
	const browser = currentBrowser()
	return browser ? browserAuths.get(browser) : undefined
}
