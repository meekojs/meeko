/**
 * The structure of a button, shared with the recipes of <UIIconButton> and <UICopyButton>. A native <button>
 * starts transparent and without color of its own: the pair of `variant` and `color` paints it.
 */
export const buttonBase = [
	'meeko-ui-component m-0 box-border inline-flex cursor-pointer items-center justify-center gap-1.5',
	'border-(length:--ui-border-width) border-transparent bg-transparent font-sans font-control tracking-snug',
	'indent-0 text-center whitespace-nowrap normal-case no-underline [text-shadow:none] [word-spacing:normal]',
	'transition-[background-color,border-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
	'focus-visible:outline-(length:--ui-focus-ring-width) focus-visible:outline-(color:--ui-focus-ring-color) focus-visible:outline-offset-(--ui-focus-ring-offset) focus-visible:outline-solid',
	'disabled:cursor-not-allowed disabled:opacity-(--ui-opacity-disabled)',
	// Busy: a spinner before the text, and the pointer says so.
	'aria-busy:cursor-progress',
	'aria-busy:before:box-border aria-busy:before:size-(--ui-icon-size-sm) aria-busy:before:flex-none aria-busy:before:rounded-full',
	'aria-busy:before:border-2 aria-busy:before:border-current aria-busy:before:border-e-transparent',
	'aria-busy:before:animate-spin motion-reduce:aria-busy:before:animate-none',
]

/**
 * A neutral outline button is a form control: its border is the one of the controls, `--ui-color-control-border`,
 * with a contrast of 3:1 on every surface (tests/tokens.test.mjs), not the decorative step 7 of the scale, and the
 * pointer does not lighten it.
 */
export const controlBorder = { variant: 'outline', color: 'neutral', class: 'border-control-border not-disabled:hover:border-control-border' } as const

/**
 * With the focus, an outline button of any color turns its border `--ui-color-ring`, as a field does: on a dark
 * background the halo of the ring alone is faint. `not-disabled:` makes it win over the hover border.
 */
export const outlineFocusBorder = { variant: 'outline', class: 'focus-visible:not-disabled:border-ring' } as const

/**
 * The pressed state of a toggle (`pressed`, read from `aria-pressed`, so it needs no class of its own), shared
 * with <UIIconButton>: a deeper solid. Each recipe adds its own `variant` and slot.
 */
export const pressedSolid = [
	{ color: 'primary', class: 'aria-pressed:bg-primary-10 aria-pressed:not-disabled:hover:bg-primary-10' },
	{ color: 'secondary', class: 'aria-pressed:bg-secondary-10 aria-pressed:not-disabled:hover:bg-secondary-10' },
	{ color: 'neutral', class: 'aria-pressed:bg-neutral-10 aria-pressed:not-disabled:hover:bg-neutral-10' },
	{ color: 'success', class: 'aria-pressed:bg-success-10 aria-pressed:not-disabled:hover:bg-success-10' },
	{ color: 'info', class: 'aria-pressed:bg-info-10 aria-pressed:not-disabled:hover:bg-info-10' },
	{ color: 'warning', class: 'aria-pressed:bg-warning-10 aria-pressed:not-disabled:hover:bg-warning-10' },
	{ color: 'danger', class: 'aria-pressed:bg-danger-10 aria-pressed:not-disabled:hover:bg-danger-10' },
] as const

/**
 * The pressed state of every treatment but `solid`: the soft background of the color with its border. A neutral
 * toggle takes the primary accent. The pointer keeps the border: without `aria-pressed:not-disabled:hover:`, the
 * hover border of `outline` and `surface` (`not-disabled:hover:border-*`, more specific than `aria-pressed:`)
 * would replace it.
 */
export const pressedSoft = [
	{ color: ['neutral', 'primary'], class: 'aria-pressed:border-primary-7 aria-pressed:not-disabled:hover:border-primary-7 aria-pressed:bg-primary-3 aria-pressed:text-primary-11 aria-pressed:not-disabled:hover:bg-primary-4' },
	{ color: 'secondary', class: 'aria-pressed:border-secondary-7 aria-pressed:not-disabled:hover:border-secondary-7 aria-pressed:bg-secondary-3 aria-pressed:text-secondary-11 aria-pressed:not-disabled:hover:bg-secondary-4' },
	{ color: 'success', class: 'aria-pressed:border-success-7 aria-pressed:not-disabled:hover:border-success-7 aria-pressed:bg-success-3 aria-pressed:text-success-11 aria-pressed:not-disabled:hover:bg-success-4' },
	{ color: 'info', class: 'aria-pressed:border-info-7 aria-pressed:not-disabled:hover:border-info-7 aria-pressed:bg-info-3 aria-pressed:text-info-11 aria-pressed:not-disabled:hover:bg-info-4' },
	{ color: 'warning', class: 'aria-pressed:border-warning-7 aria-pressed:not-disabled:hover:border-warning-7 aria-pressed:bg-warning-3 aria-pressed:text-warning-11 aria-pressed:not-disabled:hover:bg-warning-4' },
	{ color: 'danger', class: 'aria-pressed:border-danger-7 aria-pressed:not-disabled:hover:border-danger-7 aria-pressed:bg-danger-3 aria-pressed:text-danger-11 aria-pressed:not-disabled:hover:bg-danger-4' },
] as const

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
