// What a row of controls shares to look like one piece: <UIButtonGroup> and <UIToggleGroup>. The group joins its
// children with rules on them, so they do not know they are in one: the shared border, the radius only at the ends and
// the focus of a child above its neighbors. A child that takes part is any element that is not the content of a
// popover (`[popover]`, the list of a <UIMenu> or the bubble of a <UITooltip>, which are siblings of their trigger) nor
// the announcement of a <UICopyButton> (`.sr-only`): they take no room, so they must not decide who is first or last.
// Each class is written whole so that Tailwind finds it; do not build them at run time.

/** A row: the children side by side, one over the border of the next, with the radius only at the outer ends. */
export const groupHorizontal = [
	'flex-row',
	// A pressed child would shrink and open a gap in the shared border: no press inside a group (see theme/base/button.ts).
	'[--ui-press-scale:1]',
	'[&>:not([popover],.sr-only)]:relative',
	'[&>:not([popover],.sr-only):hover]:z-10',
	'[&>:not([popover],.sr-only):focus-within]:z-20',
	'[&>:not([popover],.sr-only)~:not([popover],.sr-only)]:-ms-px',
	'[&>:not([popover],.sr-only)~:not([popover],.sr-only)]:rounded-s-none',
	'[&>:not([popover],.sr-only):has(~:not([popover],.sr-only))]:rounded-e-none',
	// A field in the row takes the room that the buttons leave.
	'[&>input]:w-auto [&>input]:min-w-0 [&>input]:flex-1',
]

/** A column: the same, from top to bottom. */
export const groupVertical = [
	'flex-col',
	'[--ui-press-scale:1]',
	'[&>:not([popover],.sr-only)]:relative',
	'[&>:not([popover],.sr-only):hover]:z-10',
	'[&>:not([popover],.sr-only):focus-within]:z-20',
	'[&>:not([popover],.sr-only)~:not([popover],.sr-only)]:-mt-px',
	'[&>:not([popover],.sr-only)~:not([popover],.sr-only)]:rounded-t-none',
	'[&>:not([popover],.sr-only):has(~:not([popover],.sr-only))]:rounded-b-none',
]

/**
 * A line between the children of a row, for the treatments without a border (`solid`, `soft`, `subtle`, `ghost`): the
 * text color at a quarter, which reads on a solid and on a tint. A bordered child already has its shared border.
 */
export const dividedHorizontal = '[&>:not([popover],.sr-only)~:not([popover],.sr-only)]:border-s-[color-mix(in_oklab,currentColor_25%,transparent)]'

/** The same for a column. */
export const dividedVertical = '[&>:not([popover],.sr-only)~:not([popover],.sr-only)]:border-t-[color-mix(in_oklab,currentColor_25%,transparent)]'
