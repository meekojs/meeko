import { focusRing } from './focus'

/**
 * The structure of a button, shared with the recipes of <UIIconButton> and <UICopyButton>. A native <button>
 * starts transparent and without color of its own: `color` gives it a tone and `variant` paints with it.
 */
export const buttonBase = [
	'meeko-ui-component m-0 box-border inline-flex cursor-pointer items-center justify-center gap-1.5',
	'border-(length:--ui-border-width) border-transparent bg-transparent font-sans font-control [letter-spacing:var(--ui-button-tracking,var(--ui-tracking-snug))]',
	'indent-0 text-center select-none whitespace-nowrap [text-transform:var(--ui-button-text-transform,none)] no-underline [text-shadow:none] [word-spacing:normal]',
	'transition-[background-color,border-color,color,scale] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
	// The press: a barely visible shrink while it is held. It reads `--ui-press-scale`, so a group that joins its buttons
	// (theme/base/group.ts, <UIInputGroup>), the `link` treatment and reduced motion set it to 1; a disabled or busy button
	// does not press.
	'not-disabled:not-aria-busy:not-aria-disabled:active:scale-(--ui-press-scale) motion-reduce:[--ui-press-scale:1]',
	// The shrink would leave the pointer out on the edge of a wide button, and the click would be lost: while it is held, a
	// clear box as large as the button was takes it.
	'active:after:absolute active:after:inset-[calc((1-1/var(--ui-press-scale))*50%)]',
	focusRing,
	'disabled:cursor-not-allowed disabled:opacity-(--ui-opacity-disabled)',
	// Busy: a spinner before the text, and the pointer says so.
	'aria-busy:cursor-progress',
	'aria-busy:before:box-border aria-busy:before:size-(--ui-icon-size-sm) aria-busy:before:flex-none aria-busy:before:rounded-full',
	'aria-busy:before:border-2 aria-busy:before:border-current aria-busy:before:border-e-transparent',
	'aria-busy:before:animate-spin motion-reduce:aria-busy:before:animate-none',
]

/**
 * A neutral outline button is a form control: its border is the strong one of the context, `--ui-border-strong`,
 * with a contrast of 3:1 on its surface (tests/tokens.test.mjs), not the decorative step 7 of the scale, and the
 * pointer does not lighten it.
 */
export const controlBorder = { variant: 'outline', color: 'neutral', class: 'border-ui-border-strong not-disabled:hover:border-ui-border-strong' } as const

/**
 * With the focus, an outline button of any color turns its border the focus color of the context, as a field does:
 * on a dark background the halo of the ring alone is faint. `not-disabled:` makes it win over the hover border.
 */
export const outlineFocusBorder = { variant: 'outline', class: 'focus-visible:not-disabled:border-ui-focus' } as const

/**
 * The pressed state of a solid toggle (`pressed`, read from `aria-pressed`, so it needs no class of its own), shared
 * with <UIIconButton>: the deeper solid of its tone, with the text for that step. Each recipe adds its own slot.
 */
export const pressedSolid = 'aria-pressed:bg-tone-10 aria-pressed:not-disabled:hover:bg-tone-10 aria-pressed:text-tone-contrast-hover'

/**
 * The pressed state of every treatment but `solid`: the soft background of its tone with its border. The pointer
 * keeps the border: without `aria-pressed:not-disabled:hover:`, the hover border of `outline` and `surface`
 * (`not-disabled:hover:border-*`, more specific than `aria-pressed:`) would replace it.
 */
export const pressedSoft = 'aria-pressed:border-tone-7 aria-pressed:not-disabled:hover:border-tone-7 aria-pressed:bg-tone-3 aria-pressed:text-tone-11 aria-pressed:not-disabled:hover:bg-tone-4'

/**
 * A neutral toggle that is not solid takes the accent of the context when pressed, instead of the gray of its tone:
 * primary on the page, the inverted accent on a solid surface. It goes after {@link pressedSoft}, which it replaces.
 */
export const pressedNeutral = 'aria-pressed:border-ui-accent-border aria-pressed:not-disabled:hover:border-ui-accent-border aria-pressed:bg-ui-accent-soft aria-pressed:text-ui-accent-text aria-pressed:not-disabled:hover:bg-ui-accent-soft-hover'

/**
 * The spinner of a busy button for an element that cannot take `aria-busy`, such as the "more" link of
 * Pagination, which marks itself with `aria-disabled` while the next page loads.
 */
export const disabledBusy = [
	'aria-disabled:cursor-progress',
	'aria-disabled:before:box-border aria-disabled:before:size-(--ui-icon-size-sm) aria-disabled:before:flex-none aria-disabled:before:rounded-full',
	'aria-disabled:before:border-2 aria-disabled:before:border-current aria-disabled:before:border-e-transparent',
	'aria-disabled:before:animate-spin motion-reduce:aria-disabled:before:animate-none',
].join(' ')
