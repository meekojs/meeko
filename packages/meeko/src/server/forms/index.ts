import type { PluginRegistration } from '../../app/definitions/define-plugin'
import type { FormFlashSource } from '../../app/runtime/form-flash'
import type { FormFlash } from '../../shared/form-flash'

import { definePlugin } from '../../app/definitions/define-plugin'
import { formFlashKey } from '../../app/runtime/form-flash'
import { hashPath } from '../../app/runtime/ids'
/**
 * Native HTML forms against API routes (Meeko 1.7): the body of a `<form method="post">` as an
 * object, the conversion of its text guided by the route's schema, the destination of the `303`
 * and the single-use cookie that carries the outcome to the page the browser returns to.
 */
import { actionPathname, formFlashCookies, maxFlashDepth, parseFormFlash } from '../../shared/form-flash'
import { ApiError } from '../errors'
import { encodeBase64Url } from '../runtime/base64url'
import { cookieNamed } from '../runtime/cookies'
import { currentRequest, sessionOf } from '../runtime/request-context'
import { themeReturnPath } from '../runtime/theme-endpoint'

/** A field of a native form: text, a file (only when the route accepts them) or a list of them. */
export type FormFieldValue = string | File | (string | File)[]

/**
 * A value of the object of a form: a field, or an object or array built from dotted names such as
 * `address.city` and `items.0.name` (since 1.15).
 */
export type FormNode = FormFieldValue | FormNode[] | { [key: string]: FormNode }

/** The two encodings of an HTML form; anything else is not a native form. */
export function formEncoding(request: Request): 'urlencoded' | 'multipart' | undefined {
	const type = (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
	if (type === 'application/x-www-form-urlencoded') return 'urlencoded'
	if (type === 'multipart/form-data') return 'multipart'
	return undefined
}

/**
 * The entries of an urlencoded body. A name without `=` gets one, which reads the same: Node takes a
 * time that grows with the square of their number to read them without it.
 */
export function urlencodedEntries(body: string): URLSearchParams {
	return new URLSearchParams(
		body
			.split('&')
			.map((pair) => (pair === '' || pair.includes('=') ? pair : `${pair}=`))
			.join('&'),
	)
}

/** The fields of a native form, and the reserved `_csrf` and `return` fields apart. */
export interface ParsedForm {
	readonly fields: Record<string, FormNode>
	readonly csrf: string | undefined
	readonly returnTo: string | undefined
	/** A file arrived for a route, or a field of `form.files`, that does not accept files. */
	readonly rejectedFile: boolean
}

const reservedKeys = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * Segments of a dotted name at most; a deeper name is rejected. The deepest name a typed form gives a field: the
 * row of `useFieldArray` over a path of five segments (`a.b.c.d.list.0.name`), or a property four levels inside
 * the row of `order.items`. `maxFlashDepth` is one more, for the elements of a list at that depth.
 */
export const maxFormDepth = 7

/** The highest index of a dotted name unless `form.maxIndex` says another. */
export const defaultMaxFormIndex = 1000

const indexSegment = /^(0|[1-9]\d*)$/

/** The objects and arrays `formObject` builds from dotted names; a list of a field is not one. */
const formContainers = new WeakSet<object>()

function isContainer(node: unknown): node is Record<string, unknown> | unknown[] {
	return typeof node === 'object' && node !== null && formContainers.has(node)
}

/** The form has a name that cannot be built: too deep, too high an index, a gap or a mixed node. */
export class InvalidFormError extends ApiError {
	/** The `return` field of that form, so the `303` still goes back to its page. */
	readonly returnTo: string | undefined

	constructor(returnTo: string | undefined) {
		super('INVALID_FORM', 400)
		this.returnTo = returnTo
	}
}

/**
 * Builds the object of a form: a name is a key; a repeated name or a name ending in `[]` is a list.
 * A name with dots (`address.city`, `items.0.name`, `items.1.tags[]`) is a path: a segment that is
 * `0` or a number without leading zeros is an index of an array, any other an object key; the
 * objects have no prototype. A name with more than {@link maxFormDepth} segments, an index over
 * `maxIndex`, an array with a gap, a node used as object and as array or as field and as container
 * throw an {@link InvalidFormError} (`400 INVALID_FORM`). A reserved segment (`__proto__`,
 * `constructor`, `prototype`) or an empty one leaves the entry out, as a reserved or empty name
 * always did. `_csrf` and `return` are taken apart. An empty file input (no file chosen) is left out.
 * `files` is whether files are accepted: in any field, or only in the fields (names without `[]`) of a set.
 * With `maxFields`, more entries than that, `_csrf` and `return` aside, are an {@link InvalidFormError} too.
 */
export function formObject(entries: Iterable<[string, FormDataEntryValue]>, files: boolean | ReadonlySet<string>, maxIndex: number = defaultMaxFormIndex, maxFields: number = Infinity): ParsedForm {
	const fields: Record<string, FormNode> = Object.create(null)
	const arrays: unknown[][] = []
	let csrf: string | undefined
	let returnTo: string | undefined
	let rejectedFile = false
	let invalid = false
	let count = 0
	for (const [rawName, value] of entries) {
		if (rawName === '_csrf') {
			if (csrf === undefined && typeof value === 'string') csrf = value
			continue
		}
		if (rawName === 'return') {
			if (returnTo === undefined && typeof value === 'string') returnTo = value
			continue
		}
		// After the first structural error only `return` is still read, to know where to go back.
		if (invalid) continue
		// Every entry counts, also the ones left out below: the limit is on what arrived.
		if (++count > maxFields) {
			invalid = true
			continue
		}
		const list = rawName.endsWith('[]')
		const name = list ? rawName.slice(0, -2) : rawName
		if (!name) continue
		const segments = name.split('.')
		if (segments.some((segment) => !segment || reservedKeys.has(segment))) continue
		if (segments.length > maxFormDepth || segments.some((segment, depth) => depth > 0 && indexSegment.test(segment) && Number(segment) > maxIndex)) {
			invalid = true
			continue
		}
		let container: Record<string, unknown> | unknown[] = fields
		for (let depth = 0; depth < segments.length - 1 && !invalid; depth++) {
			const key = segments[depth]!
			const wantsArray = indexSegment.test(segments[depth + 1]!)
			let child = (container as Record<string, unknown>)[key]
			if (child === undefined) {
				child = wantsArray ? [] : Object.create(null)
				formContainers.add(child as object)
				if (wantsArray) arrays.push(child as unknown[])
				;(container as Record<string, unknown>)[key] = child
			} else if (!isContainer(child) || Array.isArray(child) !== wantsArray) {
				invalid = true
				continue
			}
			container = child as Record<string, unknown> | unknown[]
		}
		if (invalid) continue
		const leaf = segments.at(-1)!
		const slot = container as Record<string, unknown>
		if (isContainer(slot[leaf])) {
			invalid = true
			continue
		}
		if (list && slot[leaf] === undefined) slot[leaf] = []
		const declaredFile = typeof files === 'object' && files.has(name)
		if (typeof value === 'string') {
			// workerd reads an empty file input as an empty text.
			if (value === '' && declaredFile) continue
		} else {
			// Bun leaves `name` undefined where the others give an empty string.
			if (!value.name && value.size === 0) continue
			if (files !== true && !declaredFile) {
				rejectedFile = true
				continue
			}
		}
		const previous = slot[leaf]
		if (previous === undefined) slot[leaf] = value
		else if (Array.isArray(previous)) previous.push(value)
		else slot[leaf] = [previous, value]
	}
	// An array of rows has every index from 0 to its length: a skipped one is a form nobody wrote.
	if (!invalid) invalid = arrays.some((array) => Object.keys(array).length !== array.length)
	if (invalid) throw new InvalidFormError(returnTo)
	return { fields, csrf, returnTo, rejectedFile }
}

const numberText = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

function convertText(text: string): unknown {
	if (text === '') return undefined
	if (text === 'true' || text === 'on') return true
	if (text === 'false') return false
	if (numberText.test(text)) {
		const number = Number(text)
		if (Number.isFinite(number)) return number
	}
	return text
}

/**
 * The typed reading of a field whose text the schema rejected: `""` is `undefined` (an empty field
 * was not given), `"true"` and `"on"` (a checked checkbox) are `true`, `"false"` is `false`, a
 * decimal number is a `number`; in a list, each item, without the empty ones. Files stay.
 */
export function convertFormValue(value: FormFieldValue): unknown {
	if (Array.isArray(value)) return value.map((item) => (typeof item === 'string' ? convertText(item) : item)).filter((item) => item !== undefined)
	return typeof value === 'string' ? convertText(value) : value
}

function sameValue(left: unknown, right: unknown): boolean {
	if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every((item, index) => Object.is(item, right[index]))
	return Object.is(left, right)
}

/** What `planFormConversion` decided: the object of the second validation and the paths it converted. */
export interface FormConversion {
	readonly value: Record<string, unknown>
	/** The converted fields as paths joined with `.`: `rating`, `items.0.qty`. */
	readonly converted: ReadonlySet<string>
}

function isFieldValue(node: unknown): node is FormFieldValue {
	return typeof node === 'string' || (typeof node === 'object' && node !== null && !isContainer(node))
}

/** The converted field that holds `path` (the path itself or, for an item of a list, the list), if any. */
export function convertedPrefix(path: string, converted: ReadonlySet<string>): string | undefined {
	const segments = path.split('.')
	for (let length = 1; length <= segments.length; length++) {
		const prefix = segments.slice(0, length).join('.')
		if (converted.has(prefix)) return prefix
	}
	return undefined
}

/**
 * The second attempt of a form the schema rejected as text: only the fields (text, files, or lists
 * of them) at the paths of the issues (`paths`, joined with `.`) that have a typed reading different
 * from their text are converted; the objects and arrays on the way are copied, the rest is shared.
 * An issue about a whole object or array, or a path that is not in the form, converts nothing.
 * `undefined` if no field has a typed reading.
 */
export function planFormConversion(fields: Record<string, FormNode>, paths: Iterable<string>): FormConversion | undefined {
	const value: Record<string, unknown> = Object.assign(Object.create(null), fields)
	const copies = new Map<unknown, Record<string, unknown> | unknown[]>([[fields, value]])
	const converted = new Set<string>()
	// Each field is read once: a list may have an issue for every item.
	const read = new Set<string>()
	for (const path of paths) {
		if (!path) continue
		const segments = path.split('.')
		const walked: (Record<string, unknown> | unknown[])[] = []
		let node: unknown = fields
		let length = 0
		// Down to a field; an issue deeper than a list (`tags.1`) belongs to the list.
		while (length < segments.length && (length === 0 || isContainer(node))) {
			const segment = segments[length]!
			if (!Object.hasOwn(node as object, segment)) {
				node = undefined
				break
			}
			walked.push(node as Record<string, unknown> | unknown[])
			node = (node as Record<string, unknown>)[segment]
			length++
		}
		if (!isFieldValue(node)) continue
		const leafPath = segments.slice(0, length).join('.')
		if (read.has(leafPath)) continue
		read.add(leafPath)
		const next = convertFormValue(node)
		if (sameValue(next, node)) continue
		// Copy the containers from the root to the field's parent, once each.
		let parent: Record<string, unknown> | unknown[] = value
		for (let step = 1; step < length; step++) {
			const original = walked[step]!
			let copy = copies.get(original)
			if (!copy) {
				copy = Array.isArray(original) ? [...original] : Object.assign(Object.create(null), original)
				copies.set(original, copy!)
				;(parent as Record<string, unknown>)[segments[step - 1]!] = copy
			}
			parent = copy!
		}
		;(parent as Record<string, unknown>)[segments[length - 1]!] = next
		converted.add(leafPath)
	}
	return converted.size ? { value, converted } : undefined
}

/** Field names whose values never travel back to the page: credentials and card codes. */
const secretName = /password|passcode|secret|token|cvc|cvv/i

const invalidEcho: unique symbol = Symbol('meeko.invalid-echo')

function isEchoObject(value: unknown): value is Record<string, unknown> {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
	const prototype = Object.getPrototypeOf(value) as unknown
	return prototype === Object.prototype || prototype === null
}

/**
 * A copy of the value of an echo entry that lies `depth` levels down: text, finite numbers and
 * booleans, in arrays and objects of them. A key whose field the conversion read as not given
 * (`undefined`) is left out and its path, under `path`, goes to `blank`. A file, any other value, a
 * key that looks like a credential or a reserved one, or a level beyond what the flash keeps makes
 * the whole entry `invalidEcho`.
 */
function echoNode(value: unknown, depth: number, path: string, blank: string[]): unknown {
	if (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value
	if (depth >= maxFlashDepth) return invalidEcho
	if (Array.isArray(value)) {
		const items: unknown[] = []
		for (const item of value as unknown[]) {
			const checked = echoNode(item, depth + 1, `${path}.${items.length}`, blank)
			if (checked === invalidEcho) return invalidEcho
			items.push(checked)
		}
		return items
	}
	if (!isEchoObject(value)) return invalidEcho
	const copy: Record<string, unknown> = Object.create(null)
	for (const [key, entry] of Object.entries(value)) {
		if (reservedKeys.has(key) || secretName.test(key)) return invalidEcho
		if (entry === undefined) {
			blank.push(`${path}.${key}`)
			continue
		}
		const checked = echoNode(entry, depth + 1, `${path}.${key}`, blank)
		if (checked === invalidEcho) return invalidEcho
		copy[key] = checked
	}
	return copy
}

/**
 * The values a failed submission shows again: only the fields of `form.echo`, as text, numbers and
 * booleans, never files nor names that look like credentials. Without `echo`, none. Since 1.15 an
 * entry may be a path with dots (`address.city`, `items`): its value is returned at the same path
 * of a nested object, if it holds only text, numbers and booleans (in objects and arrays), no file
 * and no name that looks like a credential at any level; otherwise the entry is skipped. An array is
 * kept whole, and a path through an index of an array (`items.1.name`) keeps the index as a key.
 * `echo` lists only the entries that the form has to complete: those not sent (an unchecked box),
 * objects and lists, which may lack something, and a checked box that no schema read (`"on"`).
 * `blank` lists the paths sent empty that the schema reads as not given.
 */
export function echoForm(values: Readonly<Record<string, unknown>>, names: readonly string[]): { readonly values: Record<string, unknown>; readonly echo: string[]; readonly blank: string[] } {
	const result: Record<string, unknown> = Object.create(null)
	const echo: string[] = []
	const blank: string[] = []
	entries: for (const name of new Set(names)) {
		const segments = name.split('.')
		if (segments.length > maxFlashDepth || segments.some((segment) => !segment || reservedKeys.has(segment) || secretName.test(segment))) continue
		// Down to the value, through objects and arrays of the submitted form.
		let source: unknown = values
		for (const segment of segments) {
			if (Array.isArray(source) && indexSegment.test(segment) && Number(segment) < source.length) {
				source = source[Number(segment)]
			} else if (isEchoObject(source) && Object.hasOwn(source, segment)) {
				source = source[segment]
			} else {
				echo.push(name)
				continue entries
			}
		}
		if (source === undefined) {
			blank.push(name)
			continue
		}
		const blanks = blank.length
		const value = echoNode(source, segments.length, name, blank)
		if (value === invalidEcho) {
			blank.length = blanks
			continue
		}
		if (typeof value === 'object' || value === 'on') echo.push(name)
		let target = result
		for (const segment of segments.slice(0, -1)) {
			const existing = target[segment]
			// A whole array already covers any of its rows.
			if (Array.isArray(existing)) continue entries
			if (existing === undefined) target[segment] = Object.create(null)
			target = target[segment] as Record<string, unknown>
		}
		target[segments.at(-1)!] = value
	}
	return { values: result, echo, blank }
}

/** Only the `values` of {@link echoForm}. */
export function echoValues(values: Readonly<Record<string, unknown>>, names: readonly string[]): Record<string, unknown> {
	return echoForm(values, names).values
}

/**
 * A path of this origin for the `Location` of the `303`: the checks of `POST /_meeko/theme` (no
 * `//`, no `\`, no scheme nor control characters), so it never leaves the site. An absolute URL of
 * this same origin is accepted as its path. Anything else is `/`.
 */
export function sameOriginPath(value: string | undefined | null, origin: string): string {
	if (!value) return '/'
	if (value.startsWith('/')) return themeReturnPath(value, origin)
	let target: URL
	try {
		target = new URL(value)
	} catch {
		return '/'
	}
	if (target.origin !== origin) return '/'
	return themeReturnPath(`${target.pathname}${target.search}${target.hash}`, origin)
}

/** Where a failed submission returns: the `return` field, or this site's `Referer`, or `/`. */
export function formReturnPath(returnTo: string | undefined, request: Request): string {
	const origin = new URL(request.url).origin
	if (returnTo !== undefined) return sameOriginPath(returnTo, origin)
	const referer = request.headers.get('referer')
	if (referer) {
		try {
			const url = new URL(referer)
			if (url.origin === origin) return sameOriginPath(`${url.pathname}${url.search}`, origin)
		} catch {
			/* A malformed Referer is not a destination. */
		}
	}
	return '/'
}

/** The cookie name: `__Host-` over HTTPS, so no subdomain can plant it. */
function cookieName(request: Request): { readonly name: string; readonly secure: boolean } {
	const secure = new URL(request.url).protocol === 'https:'
	return { name: secure ? formFlashCookies.secure : formFlashCookies.plain, secure }
}

/** A cookie a little under the 4 KiB that browsers keep. */
const maxCookieValue = 3600

/** A pathname longer than this goes in the cookie as a hash, so it leaves room for the messages. */
const maxFlashPath = 256

/** What names in the cookie the page that may read the flash: its pathname, or a hash of a long one. */
function flashPage(url: URL): string {
	return url.pathname.length <= maxFlashPath ? url.pathname : `#${hashPath(url.pathname)}`
}

/** The flash of a page as JSON: `p` is its {@link flashPage}. */
function flashJson(flash: FormFlash, path: string): string {
	return JSON.stringify({ v: 1, p: path, ...flash })
}

function encodeFlash(json: string): string {
	return encodeBase64Url(new TextEncoder().encode(json))
}

/** Whether the cookie of `flash` fits. Its JSON, never longer than the cookie, is measured before encoding it. */
function fits(flash: FormFlash, path: string): boolean {
	const json = flashJson(flash, path)
	return json.length <= maxCookieValue && encodeFlash(json).length <= maxCookieValue
}

/** How many of the first `items` could fit in the cookie, by the size of their own JSON. */
function couldFit(items: readonly unknown[]): number {
	let count = 0
	for (let size = 0; count < items.length; count++) {
		size += JSON.stringify(items[count]).length
		if (size > maxCookieValue) break
	}
	return count
}

/**
 * `flash` without the issues that cannot fit, from the first one that does not. The echoed values go
 * with them, as they only stay with every issue.
 */
function withoutLongIssues(flash: FormFlash): FormFlash {
	const { issues = [] } = flash
	const count = couldFit(issues)
	if (count === issues.length) return flash
	const { action, ok, code, status, requestId } = flash
	return { action, ok, code, status, requestId, issues: flash.issues && issues.slice(0, count) }
}

/** A scalar, a list or an empty object of the echoed values, and its keys from the top. */
interface EchoLeaf {
	readonly keys: readonly string[]
	readonly value: unknown
}

/** The leaves of `values`, in the order of its keys. */
function echoLeaves(values: Readonly<Record<string, unknown>>, parents: readonly string[] = [], leaves: EchoLeaf[] = []): EchoLeaf[] {
	for (const [key, value] of Object.entries(values)) {
		const keys = [...parents, key]
		if (isEchoObject(value) && Object.keys(value).length) echoLeaves(value, keys, leaves)
		else leaves.push({ keys, value })
	}
	return leaves
}

/** The object that holds `leaves`, or `undefined` without any. */
function fromLeaves(leaves: readonly EchoLeaf[]): Record<string, unknown> | undefined {
	if (!leaves.length) return undefined
	const values: Record<string, unknown> = Object.create(null)
	for (const { keys, value } of leaves) {
		let target = values
		for (const key of keys.slice(0, -1)) target = (target[key] ??= Object.create(null)) as Record<string, unknown>
		target[keys.at(-1)!] = value
	}
	return values
}

/**
 * For a path of `echo` or `blank`, how many of the first `leaves` must stay for it to keep its own:
 * the leaf it is or lies in, and every one under it.
 */
function leavesNeeded(leaves: readonly EchoLeaf[]): (path: string) => number {
	const under = new Map<string, number>()
	const exact = new Map<string, number>()
	leaves.forEach(({ keys }, index) => {
		let path = ''
		for (const key of keys) {
			path = path ? `${path}.${key}` : key
			under.set(path, index + 1)
		}
		exact.set(path, index + 1)
	})
	return (path) => {
		let needed = under.get(path) ?? 0
		for (let end = path.indexOf('.'); end !== -1; end = path.indexOf('.', end + 1)) needed = Math.max(needed, exact.get(path.slice(0, end)) ?? 0)
		return needed
	}
}

/**
 * `flash` with as many of its first values as fit in the cookie, searched by halves. An entry of
 * `echo`, or a path of `blank`, that loses a value goes with it: it no longer answers for what it
 * lacks. When not even the paths fit, they go too.
 */
function fitValues(flash: FormFlash, path: string): FormFlash {
	const { values = {}, echo = [], blank = [], ...others } = flash
	const leaves = echoLeaves(values)
	const needed = leavesNeeded(leaves)
	const needs = (paths: readonly string[]) => paths.map((name) => [name, needed(name)] as const)
	const echoNeeds = needs(echo)
	const blankNeeds = needs(blank)
	const kept = (entries: typeof echoNeeds, count: number) => {
		const names = entries.filter(([, least]) => least <= count).map(([name]) => name)
		return names.length ? names : undefined
	}
	const first = (count: number): FormFlash => ({ ...others, values: fromLeaves(leaves.slice(0, count)), echo: kept(echoNeeds, count), blank: kept(blankNeeds, count) })
	// The paths alone are measured before encoding: there may be many more than a cookie holds.
	const fitsWithPaths = (candidate: FormFlash): boolean => [...(candidate.echo ?? []), ...(candidate.blank ?? [])].reduce((size, name) => size + name.length, 0) <= maxCookieValue && fits(candidate, path)
	let low = 0
	let high = couldFit(leaves.map(({ value }) => value))
	while (low < high) {
		const middle = Math.ceil((low + high) / 2)
		if (fitsWithPaths(first(middle))) low = middle
		else high = middle - 1
	}
	const fitted = first(low)
	return fitsWithPaths(fitted) ? fitted : others
}

/**
 * `Set-Cookie` of the flash for the page at `location`. When the cookie would not fit, the echoed
 * values go from the last to the first (a path of `echo` at a time, so the first ones survive), and
 * then the issues; the code always fits.
 */
export function formFlashCookie(request: Request, flash: FormFlash, location: string): string {
	const { name, secure } = cookieName(request)
	const path = flashPage(new URL(location, request.url))
	let current = withoutLongIssues(flash)
	if ((current.values || current.echo || current.blank) && !fits(current, path)) current = fitValues(current, path)
	while (current.issues?.length && !fits(current, path)) current = { ...current, issues: current.issues.slice(0, -1) }
	return `${name}=${encodeFlash(flashJson(current, path))}; Path=/; Max-Age=60; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

/** The `303 See Other` of a native form, never cached. */
export function seeOther(location: string, cookie: string): Response {
	return new Response(null, { status: 303, headers: { location, 'set-cookie': cookie, 'cache-control': 'no-store' } })
}

function decodeBase64Url(value: string): Uint8Array | undefined {
	if (!/^[A-Za-z0-9_-]*$/.test(value)) return undefined
	try {
		const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4))
		return Uint8Array.from(binary, (character) => character.charCodeAt(0))
	} catch {
		return undefined
	}
}

function cookieValue(header: string | null, name: string): string | undefined {
	for (const cookie of (header ?? '').split(';')) {
		const separator = cookie.indexOf('=')
		if (separator >= 0 && cookie.slice(0, separator).trim() === name) return cookie.slice(separator + 1).trim()
	}
	return undefined
}

/**
 * The flash a `GET` of a page carries: from the cookie of a native submission, for this pathname.
 * Any other request, or a malformed or foreign cookie, has none.
 */
export function readFormFlash(request: Request): FormFlash | undefined {
	if (request.method !== 'GET') return undefined
	const raw = cookieValue(request.headers.get('cookie'), cookieName(request).name)
	if (!raw || raw.length > 4096) return undefined
	const bytes = decodeBase64Url(raw)
	if (!bytes) return undefined
	let decoded: unknown
	try {
		decoded = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
	} catch {
		return undefined
	}
	if (decoded === null || typeof decoded !== 'object') return undefined
	const { v, p } = decoded as { v?: unknown; p?: unknown }
	if (v !== 1 || p !== flashPage(new URL(request.url))) return undefined
	const flash = parseFormFlash(decoded)
	return flash ? { ...flash, action: actionPathname(flash.action) } : undefined
}

/** A flash cookie bypasses prerendering and response caches, even if its value is invalid. */
export function hasFormFlash(request: Request): boolean {
	const header = request.headers.get('cookie')
	return [formFlashCookies.secure, formFlashCookies.plain].some((name) => cookieNamed(header, name))
}

/** The page response that read the flash: the cookie is deleted and the response is never stored. */
export function consumeFormFlash(request: Request, response: Response): Response {
	const { name, secure } = cookieName(request)
	const headers = new Headers(response.headers)
	headers.append('set-cookie', `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`)
	headers.set('cache-control', 'no-store')
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/**
 * The built-in server plugin of `createServerApp`: publishes, for `useForm`, the flash of the page
 * request and the CSRF token of its session.
 */
export const formFlashPlugin: PluginRegistration = {
	name: 'meeko:forms',
	plugin: definePlugin((app) => {
		const request = app.request
		let csrfToken: string | undefined
		try {
			csrfToken = sessionOf(currentRequest().context).current?.csrfToken
		} catch {
			csrfToken = undefined
		}
		const source: FormFlashSource = { flash: request ? readFormFlash(request) : undefined, csrfToken }
		app.provide(formFlashKey, source)
	}),
}
