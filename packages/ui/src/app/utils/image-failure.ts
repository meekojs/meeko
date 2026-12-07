import { computed, signal } from '@meekojs/meeko'

/** Whether an `<img>` already finished loading and failed: with SSR the `error` can fire before hydration and is lost. */
export function imageBroken(element: HTMLImageElement | null | undefined): boolean {
	return Boolean(element && element.complete && element.naturalWidth === 0)
}

/**
 * The state of an `<img>` that may fail to load (an expired or broken URL), for a component that falls back to something
 * else: `shown` is false once the current `source` failed, and a different `source` tries again. `fail` goes in the `error`
 * event; `check` goes in `onMounted` with the element, to catch an error that fired before hydration.
 *
 * @example
 * ```ts
 * const thumbnail = imageFailure(() => props.src)
 * onMounted(() => thumbnail.check(image.value))
 * ```
 */
export function imageFailure(source: () => string | undefined) {
	// The URL that failed: another one is tried again.
	const failed = signal<string | undefined>(undefined)
	function fail(): void {
		failed.value = source()
	}
	return {
		shown: computed(() => Boolean(source()) && failed.value !== source()),
		fail,
		check(element: HTMLImageElement | null | undefined): void {
			if (imageBroken(element)) fail()
		},
	}
}
