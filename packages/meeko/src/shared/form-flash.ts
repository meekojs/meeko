/**
 * The state a native form submission leaves for the page it returns to (Meeko 1.7). An API route
 * with `form` answers a `<form method="post">` without JavaScript with a `303` and a single-use
 * cookie; the server reads it while it renders that page and `useForm({ action })` shows it. The
 * state travels to the browser in the page state, so hydration paints the same thing.
 *
 * This contract has no render or request dependencies. The app context lives in
 * `app/runtime/form-flash.ts`; cookie handling lives in `server/forms/index.ts`.
 */
import type { ValidationIssue } from './clients'

/** What a native submission of the form of `action` left: its outcome and, on failure, its messages. */
export interface FormFlash {
	/** Pathname of the API route the form was sent to, such as `/api/feedback`. */
	readonly action: string
	/** Whether the submission ended well. */
	readonly ok: boolean
	/** Public error code of a failed submission. */
	readonly code?: string | undefined
	/** HTTP status of a failed submission. */
	readonly status?: number | undefined
	/** Request ID of a failed submission. */
	readonly requestId?: string | undefined
	/** Field messages of a failed submission, as in a `400`. */
	readonly issues?: readonly ValidationIssue[] | undefined
	/**
	 * Values the user sent, so the form shows them again (never files nor secrets). A nested object
	 * (since 1.15): `{ address: { city } }` for the path `address.city`; an array is a whole value, and
	 * a path through an array index (`items.1.name`) is an object keyed by index.
	 */
	readonly values?: Readonly<Record<string, unknown>> | undefined
	/** The entries of `form.echo` that `values` answers for: what they lack was not sent, like an unchecked box. */
	readonly echo?: readonly string[] | undefined
	/** Paths sent empty that the schema reads as not given: their field is `undefined`. */
	readonly blank?: readonly string[] | undefined
}

/** Names of the one-time cookie of a native form: `__Host-` over HTTPS, so no subdomain can plant it. */
export const formFlashCookies = { secure: '__Host-meeko-form', plain: 'meeko-form' } as const

/** Key of the page state that carries the flash of `action` to the browser. */
export function formStateKey(action: string): string {
	return `meeko:form:${action}`
}

/** The pathname of an action such as `/api/feedback?x=1#y`. */
export function actionPathname(action: string): string {
	const end = action.search(/[?#]/)
	return end === -1 ? action : action.slice(0, end)
}

/**
 * Levels of a value of the flash at most: the seven segments of the deepest name of a form (`maxFormDepth` of the
 * server), and the element of its list is the eighth.
 */
export const maxFlashDepth = 8

const reservedKeys = new Set(['__proto__', 'constructor', 'prototype'])

/** What {@link flashValue} returns for a value that is not a text, a finite number, a boolean, an array or an object. */
const invalid: unique symbol = Symbol('meeko.invalid-flash-value')

function isScalar(value: unknown): value is string | number | boolean {
	return typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))
}

/**
 * A copy of the value of a flash at `depth` (1 for the value of a field): scalars, arrays and
 * objects of them, no deeper than {@link maxFlashDepth}. The objects have no prototype and lose their
 * reserved keys; anything else, in any place, makes the whole value `invalid`.
 */
function flashValue(value: unknown, depth: number): unknown {
	if (isScalar(value)) return value
	if (depth >= maxFlashDepth || value === null || typeof value !== 'object') return invalid
	if (Array.isArray(value)) {
		const items: unknown[] = []
		for (const item of value as unknown[]) {
			const checked = flashValue(item, depth + 1)
			if (checked === invalid) return invalid
			items.push(checked)
		}
		return items
	}
	const prototype = Object.getPrototypeOf(value) as unknown
	if (prototype !== Object.prototype && prototype !== null) return invalid
	// A null prototype: a key of the cookie or the state is a field, never a prototype.
	const result: Record<string, unknown> = Object.create(null)
	for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
		if (reservedKeys.has(key)) continue
		const checked = flashValue(entry, depth + 1)
		if (checked === invalid) return invalid
		result[key] = checked
	}
	return result
}

/** The paths of a list of the flash: texts without empty or reserved segments. */
function flashPaths(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) return undefined
	const paths = value.filter((path: unknown): path is string => typeof path === 'string' && path.split('.').every((segment) => segment !== '' && !reservedKeys.has(segment)))
	return paths.length ? paths : undefined
}

/** Checks a flash read from a cookie or from the page state; anything malformed is ignored. */
export function parseFormFlash(value: unknown): FormFlash | undefined {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
	const raw = value as Record<string, unknown>
	if (typeof raw.action !== 'string' || !raw.action.startsWith('/') || typeof raw.ok !== 'boolean') return undefined
	const flash: { -readonly [K in keyof FormFlash]: FormFlash[K] } = { action: raw.action, ok: raw.ok }
	if (typeof raw.code === 'string') flash.code = raw.code
	if (typeof raw.status === 'number' && Number.isInteger(raw.status)) flash.status = raw.status
	if (typeof raw.requestId === 'string') flash.requestId = raw.requestId
	if (Array.isArray(raw.issues)) {
		flash.issues = raw.issues.filter((issue: unknown): issue is ValidationIssue => issue !== null && typeof issue === 'object' && typeof (issue as { path?: unknown }).path === 'string' && typeof (issue as { message?: unknown }).message === 'string').map(({ path, message }) => ({ path, message }))
	}
	if (raw.values !== null && typeof raw.values === 'object' && !Array.isArray(raw.values)) {
		const values: Record<string, unknown> = Object.create(null)
		for (const [key, entry] of Object.entries(raw.values as Record<string, unknown>)) {
			if (reservedKeys.has(key)) continue
			const checked = flashValue(entry, 1)
			// A value with anything else inside is left out whole, never half of it.
			if (checked !== invalid) values[key] = checked
		}
		flash.values = values
	}
	const echo = flashPaths(raw.echo)
	if (echo) flash.echo = echo
	const blank = flashPaths(raw.blank)
	if (blank) flash.blank = blank
	return flash
}
