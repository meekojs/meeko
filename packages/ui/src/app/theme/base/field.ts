import { focusRing } from './focus'

/**
 * Border, font, transitions and focus ring of every control that looks like a field. The colors are those of the
 * context (the nearest surface): the strong border of the controls, its text and placeholder, and its focus color.
 */
export const fieldStructure = [
	'box-border block w-full py-1.5',
	'border-(length:--ui-border-width) border-solid border-ui-border-strong aria-[invalid=true]:border-ui-invalid',
	'font-sans text-(length:--ui-input-font-size) leading-snug font-regular text-ui-foreground placeholder:text-ui-placeholder',
	'transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
	focusRing,
	// With the focus the border takes the solid color of the ring, unless the field is invalid.
	'focus-visible:not-aria-[invalid=true]:border-ui-focus',
	// The browser paints an autofilled field with its own background and text color, `!important` in its stylesheet,
	// so they cannot be overridden. An inset shadow, which paints over the background, tints the field with
	// `--ui-autofill` (step 2 of the accent of the context), and the text and the caret are painted with
	// `--ui-foreground` through `-webkit-text-fill-color`, which the browser does not force. Both follow a change of
	// theme or of surface at once.
	'autofill:shadow-[inset_0_0_0_100vmax_var(--ui-autofill)] autofill:[-webkit-text-fill-color:var(--ui-foreground)] autofill:caret-ui-foreground',
	// A read-only field is no invitation to type: it takes the panel of its context (a step lighter than the control,
	// with the same text contrast), the same under the pointer, and the arrow. The attribute marks it: `:read-only` also
	// matches a button, which is what the trigger of a select is, and a disabled field.
	'[&[readonly]:not(:disabled)]:cursor-default [&[readonly]:not(:disabled)]:bg-ui-panel [&[readonly]:not(:disabled):hover]:bg-ui-panel',
]

/** The field of always: the structure on the background of the controls, which the pointer darkens. */
export const fieldLook = [...fieldStructure, 'rounded-md bg-ui-control not-disabled:hover:bg-ui-control-hover']

/** A disabled field: the element itself has the `disabled` attribute. */
export const fieldDisabled = 'disabled:cursor-not-allowed disabled:opacity-(--ui-opacity-disabled)'

/**
 * The line of a single-line field: the natural height of its font (`line-height: normal`) instead of the leading of
 * running text, which Tailwind Merge replaces, so a `leading-*` of the consumer still wins. The browser centers that line in the field, so the text, the placeholder and the caret are centered
 * between the borders at every size; with a leading taller than the font, Chromium rounds the half-leading and moves the
 * text up to a pixel and a half in the tallest sizes. A box of several lines keeps the leading of `fieldStructure` and
 * starts at the top.
 */
export const fieldLine = 'leading-[normal]'

/** A box of text, which the user can make taller; also the one of <UITextarea>. */
export const fieldBox = 'min-h-24 resize-y'

/** The padding at the start and at the end of the text of a field that has no `size`. */
export const fieldStart = 'ps-3'

export const fieldEnd = 'pe-3'
