/**
 * The box that scrolls a navigation is first painted with the current link in its middle, before any script runs: only
 * waiting for the hydration to scroll it makes the list jump. Its selectors are those of `revealCurrentLink`, which does
 * the same in the browsers without `scroll-initial-target` and then holds the scroll. What has it must always be inside
 * a scroll box of its own: without one, the document would be what scrolls. Shared by <UISidebar> and <UILayoutDocs>.
 */
export const initialScrollToCurrent = [
	'[&_a[aria-current]:not([popover]_*)]:[scroll-initial-target:nearest] [&_a[aria-current]:not([popover]_*)]:[scroll-snap-align:center]',
	'[&_button[data-current]]:[scroll-initial-target:nearest] [&_button[data-current]]:[scroll-snap-align:center]',
]
