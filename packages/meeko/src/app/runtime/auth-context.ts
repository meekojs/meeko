import type { ReadonlySignal } from '../../core/reactivity'
import type { RequiredPermissions } from '../../shared/access'
import type { AuthState, AuthWireSnapshot } from '../../shared/auth'

import { isDryRender } from '../../core/reactivity'
import { grants } from '../../shared/access'
import { anonymousAuth, AUTH_STATE_KEY, DEFAULT_LOGIN_PATH } from '../../shared/auth'
import { useState } from '../composables/useState'
import { suspend } from './suspense'

/**
 * The auth state of one server request. `read` gives the snapshot when it is known, or a promise
 * of it; it starts the work on its first call and marks the request as one whose response depends
 * on the user.
 */
export interface ServerAuthSource {
	read(): AuthWireSnapshot | PromiseLike<AuthWireSnapshot>
	/** The CSRF token of the request's Meeko session, for the `_csrf` field of a native form. */
	csrfToken(): string | undefined
	/** `auth.loginPath` of `server/runtime.ts`, where `requireUser()` sends an anonymous request. */
	loginPath(): string
}

interface ServerAuthProvider {
	/** The source of the request being served, or `undefined` outside one. */
	current(): ServerAuthSource | undefined
}

/** Set by the server runtime when it loads; the browser bundle never imports it. */
let provider: ServerAuthProvider | undefined

/** @internal Binds `useAuth()`, `getAuth()` and `requireUser()` to the requests of the server. */
export function provideServerAuth(next: ServerAuthProvider): void {
	provider = next
}

/** The auth source of the server request in progress, if this process serves one. */
export function currentServerAuth(): ServerAuthSource | undefined {
	return provider?.current()
}

/** Whether this process runs Meeko's server runtime. */
export function serverAuthLoaded(): boolean {
	return provider !== undefined
}

/** A render outside a request (a host without request context): nobody is logged in. */
export const anonymousServerAuth: ServerAuthSource = Object.freeze({ read: () => anonymousAuth, csrfToken: () => undefined, loginPath: () => DEFAULT_LOGIN_PATH })

function constant<T>(value: T): ReadonlySignal<T> {
	return Object.freeze({
		get value() {
			return value
		},
	})
}

const serverOnly = (name: string) => (): Promise<never> => Promise.reject(new Error(`useAuth().${name}() runs in the browser, not during a server render`))

/**
 * `useAuth()` in a server render: the request's snapshot, which the page state carries to the
 * browser so hydration renders the same. Unknown data suspends the render pass until it loads.
 */
export function useServerAuthState(source: ServerAuthSource): AuthState {
	const value = source.read()
	if (typeof (value as PromiseLike<AuthWireSnapshot>).then === 'function') suspend(value as PromiseLike<AuthWireSnapshot>, 'useAuth()')
	const snapshot = value as AuthWireSnapshot
	// The dry passes of a navigation in the browser never reach here; a dry server pass writes no state.
	if (!isDryRender()) useState<AuthWireSnapshot>(AUTH_STATE_KEY, () => snapshot)
	return Object.freeze({
		user: constant(snapshot.user as AuthState['user']['value']),
		loggedIn: constant(snapshot.loggedIn),
		can: (permission: RequiredPermissions) => grants(snapshot.permissions, permission),
		pending: constant(false),
		csrfToken: constant(source.csrfToken()),
		logout: serverOnly('logout'),
		refresh: serverOnly('refresh'),
		logoutOthers: serverOnly('logoutOthers'),
		sessions: serverOnly('sessions'),
		revokeSession: serverOnly('revokeSession'),
	})
}
