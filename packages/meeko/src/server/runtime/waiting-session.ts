// A waiting session: the person proved the password and still has to give the second factor. It has
// the cookie, the store and the expiry of any session, but `SessionHandle.current` stays undefined,
// so nothing that asks for the session of the request (`auth: "required"`, permissions, sockets,
// `useAuth()`, the code of the application) can take it for a complete one. Only the accounts
// service reads it, through the symbols below.

/**
 * The only key of the data of a waiting session. It lives in the data because every store keeps
 * them whole, while a column that a SQL driver does not know would be lost.
 */
const waitingKey = 'meeko:waiting'

/** @internal Reads the data of the waiting session of a handle. Shared by key: `/auth` and `/server` may be separate bundles. */
export const readWaitingSession: unique symbol = Symbol.for('meeko.session.readWaiting') as never

/** @internal Whether the store still has the waiting session of a handle: another request may have replaced it. */
export const hasWaitingSession: unique symbol = Symbol.for('meeko.session.hasWaiting') as never

/** @internal Replaces the session of a handle with a waiting one. */
export const createWaitingSession: unique symbol = Symbol.for('meeko.session.createWaiting') as never

/** What `SessionHandle` offers to the accounts service. */
export interface WaitingSessionHandle {
	[readWaitingSession](): unknown
	[hasWaitingSession](): Promise<boolean>
	[createWaitingSession](data: object, ttlMs: number): Promise<void>
}

/** The data of a session record that waits. */
export function waitingData(data: object): object {
	return { [waitingKey]: data }
}

/** Whether the data of a session record say that it waits. */
export function isWaitingData(data: unknown): data is { readonly [waitingKey]: unknown } {
	return typeof data === 'object' && data !== null && Object.hasOwn(data, waitingKey)
}

/** What {@link waitingData} kept. */
export function waitingContent(data: unknown): unknown {
	return isWaitingData(data) ? data[waitingKey] : undefined
}
