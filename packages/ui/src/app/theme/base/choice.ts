import { fieldError } from '../../components/Field/theme'
import { focusRing } from './focus'

/** The label: the whole row takes the click, and dims when its input is disabled. */
export const choiceLabelLayout = 'group flex items-center gap-2'

export const choiceLabelState = 'cursor-pointer has-disabled:cursor-not-allowed has-disabled:opacity-(--ui-opacity-disabled)'

export const choiceLabel = [choiceLabelLayout, 'font-sans text-md leading-normal font-regular text-ui-foreground', choiceLabelState]

/** A row as tall as a control, and as a large one under a coarse pointer. */
export const choiceRow = 'min-h-(--ui-control-height-md) pointer-coarse:min-h-(--ui-control-height-lg)'

/**
 * The row of a choice (the label) of each size, `xs` to `xl`: the height of a control of that size and its text. `md` is the
 * row of `choiceRow` and `choiceLabel`, so it adds nothing; a coarse pointer keeps at least the height of `lg`.
 */
export const choiceSizes = {
	xs: 'min-h-(--ui-control-height-xs) text-control-xs',
	sm: 'min-h-(--ui-control-height-sm) text-control-sm',
	md: '',
	lg: 'min-h-(--ui-control-height-lg) text-control-lg',
	xl: 'min-h-(--ui-control-height-xl) pointer-coarse:min-h-(--ui-control-height-xl) text-control-xl',
} as const

/** What every input of a choice shares. */
export const choiceInput = [
	'm-0 box-border shrink-0 appearance-none accent-ui-accent cursor-[inherit]',
	'transition-[background-color,border-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
	focusRing,
	'forced-colors:appearance-auto forced-colors:before:hidden',
]

/** The box of a checkbox or a radio: filled with the accent of the context when checked, with a mark drawn by ::before. */
export const choiceBox = 'inline-grid place-content-center bg-ui-control group-hover:not-disabled:not-checked:bg-ui-control-hover checked:bg-ui-accent checked:before:bg-ui-accent-foreground'

/** The border of a visible box: the checked colour wins over the invalid one. */
export const choiceBoxBorder = 'size-4 border-(length:--ui-border-width) border-solid border-ui-border-strong checked:border-ui-accent aria-[invalid=true]:not-checked:border-ui-invalid'

/**
 * Puts the input of a choice next to the first line of its text, and not at the middle of a text of several lines. `row` is the
 * label, which still centers a single line in its minimum height: only a flex container that can wrap has `align-content`, and
 * a `text` without a basis never wraps. `input` moves from the start of the row to the center of a line, whatever its
 * size; without a text (a hidden label, whose box is `contents`) it stays in place.
 */
export const choiceFirstLine = {
	row: 'flex-wrap content-center items-start',
	input: '[font:inherit] [translate:0_calc(0.5lh-50%)] has-[+.contents]:[translate:none]',
	text: 'min-w-0 flex-1',
} as const

/** The text next to the input, its description in soft text and its error. */
export const choiceText = {
	content: ['grid gap-0.5', choiceFirstLine.text],
	description: 'text-sm/[inherit] text-ui-muted',
	error: fieldError,
}
