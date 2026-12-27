// The copies of `cache.memory`: the LRU of each route in a process and, with `server.workers`, the
// one that its processes share through their primary. Loads nothing of the application: the primary
// imports it too.

import type { HeaderWrite } from './cookies'

/** A response kept by `cache.memory`: its validator, its body and headers, and the UTF-8 size of the body. */
export interface StoredPage<Body = Uint8Array> {
	readonly etag: string
	readonly body: Body
	readonly bytes: number
	readonly headers: readonly (readonly [string, string])[]
	/** What its render wrote in `context.responseHeaders`. */
	readonly writes: readonly HeaderWrite[]
}

/** The limits of one route's `cache.memory`. */
export interface PageMemoryLimits {
	readonly maxEntries: number
	readonly maxBytes: number
}

/**
 * The LRU of one route's `cache.memory`. A slot is a URL, a theme and a kind of response; it holds
 * one ETag, so a changed ETag replaces (invalidates) what the slot had.
 */
export class PageMemory<Body = Uint8Array> {
	private readonly entries = new Map<string, StoredPage<Body>>()
	private bytes = 0
	constructor(private readonly limits: PageMemoryLimits) {}
	/** The stored response of `slot` when it still has `etag`; a stale one is dropped. */
	get(slot: string, etag: string): StoredPage<Body> | undefined {
		const entry = this.entries.get(slot)
		if (!entry) return undefined
		this.delete(slot)
		if (entry.etag !== etag) return undefined
		// Most recently used last.
		this.entries.set(slot, entry)
		this.bytes += entry.bytes
		return entry
	}
	set(slot: string, entry: StoredPage<Body>): void {
		this.delete(slot)
		if (entry.bytes > this.limits.maxBytes) return
		this.entries.set(slot, entry)
		this.bytes += entry.bytes
		for (const oldest of this.entries.keys()) {
			if (this.entries.size <= this.limits.maxEntries && this.bytes <= this.limits.maxBytes) break
			this.delete(oldest)
		}
	}
	private delete(slot: string): void {
		const entry = this.entries.get(slot)
		if (!entry) return
		this.entries.delete(slot)
		this.bytes -= entry.bytes
	}
}

/**
 * The copies that the processes of `server.workers` share. A process asks for a page only when its
 * own memory has none with the ETag of the request, so a copy is never older than what `cache.etag`
 * says and no invalidation has to travel.
 */
export interface SharedPages {
	get(route: string, slot: string, etag: string): Promise<StoredPage<string> | undefined>
	set(route: string, limits: PageMemoryLimits, slot: string, page: StoredPage<string>): void
}

/** Shared through `globalThis`: a second copy of Meeko in the process reads the same pages. */
const sharedPagesKey = Symbol.for('meeko.shared-pages')

/** Gives `cache.memory` of this process the pages of the others, or takes them away with `undefined`. */
export function setSharedPages(pages: SharedPages | undefined): void {
	;(globalThis as { [sharedPagesKey]?: SharedPages | undefined })[sharedPagesKey] = pages
}

/** The pages shared with the other processes of `server.workers`; `undefined` with one process. */
export function sharedPages(): SharedPages | undefined {
	return (globalThis as { [sharedPagesKey]?: SharedPages | undefined })[sharedPagesKey]
}

/** What a worker sends about the shared pages. */
export type SharedPagesRequest = { readonly meeko: 'page-get'; readonly id: number; readonly route: string; readonly slot: string; readonly etag: string } | { readonly meeko: 'page-set'; readonly route: string; readonly limits: PageMemoryLimits; readonly slot: string; readonly page: StoredPage<string> }
/** The answer to a `page-get`, without `page` when the primary has none. */
export type SharedPagesReply = { readonly meeko: 'page'; readonly id: number; readonly page?: StoredPage<string> | undefined }

/**
 * Largest body sent to the primary: it accepts the connections of every worker, and reading a huge
 * message would hold them. A larger page stays in the memory of the process that rendered it.
 */
const maxSharedBytes = 1024 * 1024
/** A primary that does not answer by then costs a render, not a stuck request. */
const replyTimeoutMs = 1_000

/** The worker's side: asks the primary with `send`, which is `false` without a channel to it. */
export class SharedPagesClient implements SharedPages {
	private readonly pending = new Map<number, (page: StoredPage<string> | undefined) => void>()
	private lastId = 0
	constructor(private readonly send: (message: SharedPagesRequest) => boolean) {}
	get(route: string, slot: string, etag: string): Promise<StoredPage<string> | undefined> {
		return new Promise((resolve) => {
			const id = ++this.lastId
			const timer = setTimeout(() => settle(undefined), replyTimeoutMs)
			const settle = (page: StoredPage<string> | undefined): void => {
				clearTimeout(timer)
				this.pending.delete(id)
				resolve(page)
			}
			this.pending.set(id, settle)
			if (!this.send({ meeko: 'page-get', id, route, slot, etag })) settle(undefined)
		})
	}
	set(route: string, limits: PageMemoryLimits, slot: string, page: StoredPage<string>): void {
		if (page.bytes <= maxSharedBytes) this.send({ meeko: 'page-set', route, limits, slot, page })
	}
	/** Takes a message of the primary; any other kind is ignored. */
	receive(message: unknown): void {
		const reply = message as Partial<SharedPagesReply> | undefined
		if (reply?.meeko === 'page') this.pending.get(reply.id!)?.(reply.page)
	}
}

/** The primary's side: one LRU per route, with the limits of its `cache.memory`. */
export class SharedPagesStore {
	private readonly routes = new Map<string, PageMemory<string>>()
	/** Handles a message of a worker and returns what to answer; `undefined` for none. */
	receive(message: unknown): SharedPagesReply | undefined {
		const request = message as Partial<SharedPagesRequest> | undefined
		if (request?.meeko === 'page-get') {
			const { id, route, slot, etag } = request as Extract<SharedPagesRequest, { meeko: 'page-get' }>
			return { meeko: 'page', id, page: this.routes.get(route)?.get(slot, etag) }
		}
		if (request?.meeko === 'page-set') {
			const { route, limits, slot, page } = request as Extract<SharedPagesRequest, { meeko: 'page-set' }>
			let memory = this.routes.get(route)
			if (!memory) this.routes.set(route, (memory = new PageMemory(limits)))
			memory.set(slot, page)
		}
		return undefined
	}
}
