import type { ReadonlySignal } from '@meekojs/meeko'
import type { ProvidedBoundary } from '@meekojs/meeko/framework'

import { computed, signal } from '@meekojs/meeko'
import { provideBoundary } from '@meekojs/meeko/framework'

/** What decides when the content mounts and when its loading state shows: the props `lazy` and `loadingDelay` of the component. */
export interface ContentOptions {
	readonly lazy?: boolean | undefined
	readonly loadingDelay?: number | undefined
}

/** What a component that waits for its content shares: the loading boundary of that content and whether it is mounted. */
export interface ContentBoundary {
	readonly boundary: ProvidedBoundary
	/** Whether the content is rendered: always, or from the first time it is visible with `lazy`, and then it stays. */
	readonly mounted: ReadonlySignal<boolean>
	/** Loads again what failed; the body takes the focus of the button, which leaves. */
	retry(): void
}

const never = signal(false)
const always = signal(true)
const noError = signal<Error | null>(null)

/** The state of a content that nobody waits for: always mounted, never loading, never failed. Shared, because nothing writes to it. */
const unwatched: ContentBoundary = {
	boundary: {
		pending: never,
		ready: always,
		loading: never,
		covered: never,
		error: noError,
		track: (promise) => Promise.resolve(promise),
		trackPending: () => {},
		retry: () => {},
	},
	mounted: always,
	retry: () => {},
}

/**
 * Makes a component the loading boundary of its content: the `loading` and `error` snippets, the `lazy` mount and the
 * `loadingDelay`. `visible` says when the content is in sight (open, selected) and `body` is the element that holds it.
 * With `watch` false (nobody asked for `lazy`, `loading` or `error`) it is no boundary at all, and the content mounts
 * as it always did: a component that is used by the hundred, such as a menu, pays nothing for it. Called once, in the
 * script of the component.
 */
export function useContentBoundary(visible: () => boolean, options: ContentOptions, body: ReadonlySignal<HTMLElement | null | undefined>, watch = true): ContentBoundary {
	if (!watch) return unwatched
	let shown = false
	// Derived, not written by an effect: the content mounts before it is in sight, so the native focus finds it.
	const mounted = computed(() => {
		shown ||= visible()
		return shown || !options.lazy
	})
	const boundary = provideBoundary({ active: () => mounted.value, content: () => body.value, delay: () => options.loadingDelay })
	return {
		boundary,
		mounted,
		retry() {
			const element = body.value
			if (element) {
				if (!element.hasAttribute('tabindex')) element.tabIndex = -1
				element.focus({ preventScroll: true })
			}
			boundary.retry()
		},
	}
}
