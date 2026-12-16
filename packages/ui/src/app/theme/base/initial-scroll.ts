/**
 * The box that scrolls a navigation is first painted with the current link in view, before any script runs: only
 * waiting for the hydration to scroll it makes the list jump. Its selectors are those of `revealCurrentLink`, which does
 * the same in the browsers without `scroll-initial-target` and then holds the scroll. What has it must always be inside
 * a scroll box of its own: without one, the document would be what scrolls. Shared by <UISidebar> and <UILayoutDocs>.
 *
 * The browser aligns the link to an edge of the box whether it is in view or not, and there is no alignment for "only if
 * it is out of view". The list starts at its top, so aligning the link to the end of the box moves it only when it would
 * not fit below the start; the box takes `initialScrollMargin` to leave room under the link then.
 */
export const initialScrollToCurrent = [
	'[&_a[aria-current]:not([popover]_*)]:[scroll-initial-target:nearest] [&_a[aria-current]:not([popover]_*)]:[scroll-snap-align:end_none]',
	'[&_button[data-current]]:[scroll-initial-target:nearest] [&_button[data-current]]:[scroll-snap-align:end_none]',
]

/** For the box that scrolls what has `initialScrollToCurrent`: the room that stays under a link scrolled into view. */
export const initialScrollMargin = '[scroll-padding-block-end:var(--ui-space-16)]'
