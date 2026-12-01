// The focus ring of the navigation: outward where the element has room around it, inward inside a row or a
// panel that clips its overflow, where an outer ring would be cut. The color is `--ui-focus`, the one of the
// context (the nearest surface), mixed at 25 % on the element itself: a halo that a token of :root could not follow
// into a colored surface. Under `prefers-contrast: more` the halo is the full color.

/** The ring outside the element. */
export const focusRing = 'focus-visible:outline-(length:--ui-focus-ring-width) focus-visible:outline-solid focus-visible:outline-ui-focus/25 contrast-more:focus-visible:outline-ui-focus focus-visible:outline-offset-(--ui-focus-ring-offset)'

/** The ring inside the element. */
export const focusRingInset = 'focus-visible:outline-(length:--ui-focus-ring-width) focus-visible:outline-solid focus-visible:outline-ui-focus/25 contrast-more:focus-visible:outline-ui-focus focus-visible:-outline-offset-(--ui-focus-ring-width)'
