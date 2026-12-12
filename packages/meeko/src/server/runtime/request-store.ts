// What the running code knows of its request, in a single `AsyncLocalStorage`: each storage that a
// request enters costs a copy of the asynchronous context, and one per module added up to half a
// dozen. The modules that own a field read and write it through their own functions.
import { AsyncLocalStorage } from 'node:async_hooks'

import type { RouteRecord } from '../../app/runtime/router'
import type { SocketHub } from '../socket/runtime'
import type { ServerPlatform } from './platform'
import type { RequestScope } from './process-errors'
import type { ActiveRequest } from './request-context'

/** Every field is optional: code outside a `ServerApp`, such as a host of its own, sets only some. */
export interface RequestStore {
	/** The request that a process failure names. */
	readonly scope?: RequestScope
	/** The platform of the request and the application that serves it, which is the only one to read it. */
	readonly platform?: { readonly app: object; readonly value: ServerPlatform }
	/** The hub of the generated server `socket`. */
	readonly hub?: SocketHub
	/** The route manifest of `href(id)`. */
	readonly routes?: readonly RouteRecord[]
	/** What the page marked with `documentHtml`. */
	readonly htmlMarks?: Set<string>
	/** The request of the automatic server clients and `getRequestContext()`. */
	readonly active?: ActiveRequest
}

/**
 * One storage per process, also with two copies of Meeko loaded: the `meeko dev` host and the
 * application it loads through Vite may resolve the package separately.
 */
const storage = ((globalThis as { [key: symbol]: AsyncLocalStorage<RequestStore> | undefined })[Symbol.for('meeko.request-store')] ??= new AsyncLocalStorage<RequestStore>())
const empty: RequestStore = {}

/** The fields of the request whose asynchronous work is running; none outside a request. */
export function requestStore(): RequestStore {
	return storage.getStore() ?? empty
}

/** Runs `run` with `fields` over those of the current request, across its asynchronous work. */
export function withRequestStore<T>(fields: RequestStore, run: () => T): T {
	const current = storage.getStore()
	return storage.run(current ? { ...current, ...fields } : fields, run)
}
