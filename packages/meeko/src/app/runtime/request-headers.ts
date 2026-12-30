import { untrack } from '../../core/reactivity'

/** A provider of `app.requestHeaders`. */
export type RequestHeadersProvider = () => HeadersInit

/** Those of the application of the page: only a browser fills it, never a server, shared by requests. */
let providers: readonly RequestHeadersProvider[] = []

/** Replaces the providers, with the list the plugins of the starting application register into. */
export function useRequestHeaderProviders(next: readonly RequestHeadersProvider[]): void {
	providers = next
}

/**
 * `init` with the headers of the providers, for a request to the origin of the page only: they may
 * name data of the user. The headers of the call win. A provider that throws fails the request.
 */
export function withRequestHeaders(input: RequestInfo | URL, init: RequestInit | undefined): RequestInit | undefined {
	if (providers.length === 0 || typeof document === 'undefined') return init
	if (new URL(input instanceof Request ? input.url : input, document.baseURI).origin !== document.location.origin) return init
	const headers = new Headers()
	const add = (source: HeadersInit | undefined): void => {
		for (const [name, value] of new Headers(source)) headers.set(name, value)
	}
	// Untracked: a signal read here must not repeat the query or the effect that sends the request.
	for (const provider of providers) add(untrack(provider))
	add(init?.headers ?? (input instanceof Request ? input.headers : undefined))
	return { ...init, headers }
}
