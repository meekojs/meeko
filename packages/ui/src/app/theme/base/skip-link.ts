import { focusRing } from './focus'

/** No transition when the reader asks for less motion. */
const still = 'motion-reduce:transition-none motion-reduce:duration-0'

/**
 * The link that skips to `<main>`, shared by <UIPage> and <UILayoutDefault>: off the screen until the keyboard
 * reaches it, so it never takes room; no shadow while it is hidden, or it would show above the header.
 */
export const skipLink = [
	'fixed start-2 top-2 z-(--ui-z-floating) [translate:0_calc(-100%_-_var(--ui-space-4))] focus-visible:[translate:0_0]',
	'rounded-md bg-primary px-3 py-2 text-md font-medium text-primary-contrast no-underline decoration-current',
	'focus-visible:[box-shadow:var(--ui-shadow-md)]',
	'transition-[translate] duration-(--ui-duration-fast) ease-out',
	still,
	focusRing,
]
