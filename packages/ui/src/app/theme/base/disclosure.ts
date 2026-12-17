// What a <details> that folds shares in <UIDisclosure> and <UIAccordion>: the summary without the marker of the
// browser, which the chevron of ./chevron.ts replaces. The focus ring is not here: a lone summary draws it outside,
// and the one of a row of an accordion, which touches the next one, inside.

/** The summary of a folding <details>: the marker of the browser out, the text and the hover of a muted control. */
export const disclosureSummary = [
	'cursor-pointer list-none items-center gap-1 rounded-sm',
	'text-md text-ui-muted hover:text-ui-foreground [&::-webkit-details-marker]:hidden',
	'transition-[color] duration-(--ui-duration-fast) ease-[ease]',
	'motion-reduce:transition-none motion-reduce:duration-0',
]

/**
 * The fold of a <details> that animates by its height, where the browser animates to `auto`: the content is clipped
 * and has no height while closed, and opens to `auto`. The clip lifts once the height is done (`overflow` switches
 * after the delay), so a focus ring or a shadow of the content is not cut when open. Closing clips at once.
 */
export const disclosureFold = [
	'supports-[interpolate-size:allow-keywords]:[interpolate-size:allow-keywords]',
	'supports-[interpolate-size:allow-keywords]:details-content:[block-size:0] supports-[interpolate-size:allow-keywords]:details-content:overflow-clip',
	'supports-[interpolate-size:allow-keywords]:details-content:[transition:block-size_var(--ui-duration-base)_var(--ui-ease-out),content-visibility_var(--ui-duration-base)_allow-discrete]',
	'supports-[interpolate-size:allow-keywords]:open:details-content:[block-size:auto] supports-[interpolate-size:allow-keywords]:open:details-content:overflow-visible',
	'supports-[interpolate-size:allow-keywords]:open:details-content:[transition:block-size_var(--ui-duration-base)_var(--ui-ease-out),overflow_0s_var(--ui-duration-base)_allow-discrete]',
	'motion-reduce:details-content:[transition:none] motion-reduce:open:details-content:[transition:none]',
]
