/** No transition when the reader asks for less motion. */
const still = 'motion-reduce:transition-none motion-reduce:duration-0'

/**
 * The chevron of a <details> that folds: it points to the text while closed, and down when open. Also used
 * by <UIDisclosure>.
 */
export const chevron = [
	'-rotate-90 rtl:rotate-90 [details[open]>summary>&]:rotate-0 text-text-soft',
	'transition-[rotate] duration-(--ui-duration-base) ease-out',
	still,
].join(' ')
