// The focus indicator of the navigation: a solid line of the focus color of the context (`--ui-focus`, the one of the
// nearest surface, 3:1 on it), `--ui-focus-ring-width` wide, and outside it a soft halo of the same color at 25 %,
// `--ui-focus-halo-width` more. The line is an `outline`, which `forced-colors` keeps; the halo is Tailwind's ring, a
// `box-shadow` that composes with the `shadow-*` of an elevation and that `forced-colors` drops. Outward where the
// element has room around it; inward inside a row or a panel that clips its overflow, where an outer ring would be cut.

/** The indicator outside the element. */
export const focusRing = 'focus-visible:outline-(length:--ui-focus-ring-width) focus-visible:outline-solid focus-visible:outline-ui-focus focus-visible:outline-offset-(--ui-focus-ring-offset) focus-visible:ring-(length:--ui-focus-halo-spread) focus-visible:ring-ui-focus/25'

/** The indicator inside the element: the line over its edge and the halo inside it. */
export const focusRingInset = 'focus-visible:outline-(length:--ui-focus-ring-width) focus-visible:outline-solid focus-visible:outline-ui-focus focus-visible:-outline-offset-(--ui-focus-ring-width) focus-visible:inset-ring-(length:--ui-focus-halo-spread-inset) focus-visible:inset-ring-ui-focus/25'

/**
 * The indicator of a trigger while its list is open, the same as {@link focusRing}. It keeps the focus then, but the
 * browser does not match `:focus-visible` on a button that was pressed with the pointer.
 */
export const focusRingOpen = 'aria-expanded:outline-(length:--ui-focus-ring-width) aria-expanded:outline-solid aria-expanded:outline-ui-focus aria-expanded:outline-offset-(--ui-focus-ring-offset) aria-expanded:ring-(length:--ui-focus-halo-spread) aria-expanded:ring-ui-focus/25'
