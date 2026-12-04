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
