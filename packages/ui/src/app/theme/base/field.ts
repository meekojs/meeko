/** Border, font, transitions and focus ring of every control that looks like a field. */
export const fieldStructure = [
	'box-border block w-full py-1.5',
	'border-(length:--ui-border-width) border-solid border-control-border aria-[invalid=true]:border-danger',
	'font-sans text-(length:--ui-input-font-size) leading-snug font-regular text-text placeholder:text-text-soft',
	'transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
	'focus-visible:outline-(length:--ui-focus-ring-width) focus-visible:outline-(color:--ui-focus-ring-color) focus-visible:outline-offset-(--ui-focus-ring-offset) focus-visible:outline-solid',
	// With the focus the border takes the solid color of the ring, unless the field is invalid.
	'focus-visible:not-aria-[invalid=true]:border-ring',
	// The browser paints an autofilled field with its own background and text color, `!important` in its stylesheet,
	// so they cannot be overridden. An inset shadow, which paints over the background, tints the field with
	// `--ui-color-autofill` (primary 2), and the text and the caret are painted with `--ui-color-text` through
	// `-webkit-text-fill-color`, which the browser does not force. Both follow a change of theme at once.
	'autofill:shadow-[inset_0_0_0_100vmax_var(--ui-color-autofill)] autofill:[-webkit-text-fill-color:var(--ui-color-text)] autofill:caret-text',
]

/** The field of always: the structure on the background of the controls, which the pointer darkens. */
export const fieldLook = [...fieldStructure, 'rounded-md bg-control not-disabled:hover:bg-control-hover']

/** A disabled field: the element itself has the `disabled` attribute. */
export const fieldDisabled = 'disabled:cursor-not-allowed disabled:opacity-(--ui-opacity-disabled)'

/** A box of text, which the user can make taller; also the one of <UITextarea>. */
export const fieldBox = 'min-h-24 resize-y'

/** The padding at the start and at the end of the text of a field that has no `size`. */
export const fieldStart = 'ps-3'

export const fieldEnd = 'pe-3'
