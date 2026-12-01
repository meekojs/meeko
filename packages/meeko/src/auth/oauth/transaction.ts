import type { RequestCookies } from '../../server/runtime/cookies'

import { decodeBase64Url, decodeUtf8, encodeBase64Url, utf8 } from './encoding'
import { isJsonObject } from './http'

/** What the login step remembers in the browser until the callback. */
export interface Transaction {
	readonly state: string
	readonly codeVerifier: string
	/** OIDC only. */
	readonly nonce: string | undefined
	/** Provider id, as configured in the client. */
	readonly provider: string
	/** Same-origin path to go to after the callback. */
	readonly next: string
	/** Milliseconds since 1970. */
	readonly createdAt: number
	/** `max_age` sent, in seconds. */
	readonly maxAgeSeconds: number | undefined
}

/** Seconds a transaction lives: long enough to sign in and approve, short enough to bound replays. */
export const transactionTtlSeconds = 600
/** At most this many transactions per browser; a new login drops the oldest beyond it. */
export const maxPendingTransactions = 5
/** Longest `next` kept: a longer one falls back to the default. */
export const maxNextLength = 512

/** `state`, `code_verifier` and `nonce`: 32 random bytes as base64url. */
const randomValuePattern = /^[A-Za-z0-9_-]{43}$/
const providerPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/

/** Whether a string has the shape of the `state` this client generates. */
export function isStateShape(value: string): boolean {
	return randomValuePattern.test(value)
}

/** Whether a string is a valid provider id. */
export function isProviderId(value: string): boolean {
	return providerPattern.test(value)
}

/** The name of the cookie prefix: `__Host-` over HTTPS, so no subdomain can plant or read it. */
export function cookiePrefix(secure: boolean): string {
	return secure ? '__Host-meeko.oauth.' : 'meeko.oauth.'
}

/**
 * The cookie of one transaction: one cookie per flow, named after the first 16 characters (96 bits)
 * of its `state`, so several tabs can sign in at once without overwriting each other, and the
 * callback finds its own without trying the others.
 */
export function transactionCookieName(state: string, secure: boolean): string {
	return `${cookiePrefix(secure)}${state.slice(0, 16)}`
}

/** The cookie value: base64url JSON, which needs no percent-encoding. */
export function encodeTransaction(transaction: Transaction): string {
	const record = { v: 1, s: transaction.state, c: transaction.codeVerifier, n: transaction.nonce, p: transaction.provider, r: transaction.next, t: transaction.createdAt, m: transaction.maxAgeSeconds }
	return encodeBase64Url(utf8(JSON.stringify(record)))
}

/** Reads a cookie value back, or `undefined` if it is not a transaction of this version. */
export function decodeTransaction(value: string): Transaction | undefined {
	if (value.length > 4096) return undefined
	const bytes = decodeBase64Url(value)
	const text = bytes && decodeUtf8(bytes)
	if (text === undefined) return undefined
	let record: unknown
	try {
		record = JSON.parse(text)
	} catch {
		return undefined
	}
	if (!isJsonObject(record) || record.v !== 1) return undefined
	const { s, c, n, p, r, t, m } = record
	if (typeof s !== 'string' || !randomValuePattern.test(s)) return undefined
	if (typeof c !== 'string' || !randomValuePattern.test(c)) return undefined
	if (n !== undefined && (typeof n !== 'string' || !randomValuePattern.test(n))) return undefined
	if (typeof p !== 'string' || !providerPattern.test(p)) return undefined
	if (typeof r !== 'string' || r.length > maxNextLength) return undefined
	if (typeof t !== 'number' || !Number.isSafeInteger(t)) return undefined
	if (m !== undefined && (typeof m !== 'number' || !Number.isSafeInteger(m) || m < 0)) return undefined
	return { state: s, codeVerifier: c, nonce: n, provider: p, next: r, createdAt: t, maxAgeSeconds: m }
}

/**
 * Deletes the oldest transaction cookies so that, with the one about to be written, at most
 * {@link maxPendingTransactions} remain: abandoned logins cannot grow the `Cookie` header without
 * bound. Unreadable ones go first.
 */
export function prunePendingTransactions(cookies: RequestCookies, secure: boolean): void {
	const prefix = cookiePrefix(secure)
	const pending = cookies
		.getAll()
		.filter((cookie) => cookie.name.startsWith(prefix))
		.map((cookie) => ({ name: cookie.name, createdAt: decodeTransaction(cookie.value)?.createdAt ?? -Infinity }))
		.sort((a, b) => a.createdAt - b.createdAt)
	for (const cookie of pending.slice(0, Math.max(0, pending.length - (maxPendingTransactions - 1)))) cookies.delete(cookie.name, { path: '/', secure })
}

/**
 * A path of this origin to go to after signing in, or `fallback`: the value must start with a single
 * `/`, contain no `\` nor control characters, stay on `origin` once resolved (so `//evil.example`,
 * `/\evil.example` and `/.//evil.example` do not), and be at most {@link maxNextLength} characters.
 * An absolute URL is never accepted, not even one of this origin.
 */
export function safeNextPath(value: unknown, origin: string, fallback: string): string {
	if (typeof value !== 'string' || value.length === 0 || value.length > maxNextLength) return fallback

	if (!value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(value)) return fallback
	let url: URL
	try {
		url = new URL(value, origin)
	} catch {
		return fallback
	}
	if (url.origin !== origin || url.pathname.startsWith('//')) return fallback
	const path = `${url.pathname}${url.search}${url.hash}`
	return path.length > maxNextLength ? fallback : path
}
