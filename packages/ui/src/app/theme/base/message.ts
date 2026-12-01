import { appearance } from './appearance'
import { focusRing } from './focus'
import { stillTreatments } from './still'

/** Tratamientos que admiten un aviso y una notificación. */
export const messageVariants = ['soft', 'surface', 'outline', 'solid'] as const

const selection = appearance({ variant: messageVariants, color: true }, { slot: 'base' })

/** The catalog of a message, aimed at its root, without the pointer states: a message does not react to the pointer. */
export const messageSelection = { variants: { ...selection.variants, variant: stillTreatments(selection.variants.variant) } }

/** A soft message has the border of step 7 of its tone, which the catalog leaves transparent. */
const softBorder = { variant: 'soft', class: { base: 'border-tone-7' } } as const

/** On a solid, the close button keeps the contrast text and darkens it a little under the pointer. */
const solidDismiss = { variant: 'solid', class: { dismiss: 'hover:bg-gray-a4 hover:text-inherit' } } as const

/**
 * The compound variants of a message. `neutral` is the look of the neutral soft one, which reads the semantic
 * tokens of the page (`ui.tokens` only sets those): the surface of an alert, the raised one of a toast.
 */
export const messageCompounds = <const N extends string>(neutral: N) => [softBorder, { variant: 'soft', color: 'neutral', class: { base: neutral } } as const, solidDismiss]

/** The box of an alert and a toast: `color` gives the tone and `variant` paints with it. */
export const messageBox = [
	'box-border flex [align-items:start] gap-3 p-4',
	'rounded-lg border-(length:--ui-border-width) border-solid',
	'font-sans text-md leading-normal font-regular wrap-anywhere',
]

/** The buttons of the `actions` snippet, under the message. */
export const messageActions = 'mt-3 flex flex-wrap gap-2'

/** The close button of an alert and a toast: a square as tall as a control, centered on the first line, in the color of its message. */
export const messageDismiss = [
	'ms-auto mt-[calc((var(--ui-font-size-md)*var(--ui-line-height-normal)-var(--ui-control-height-md))/2)]',
	'inline-flex size-(--ui-control-height-md) flex-none cursor-pointer items-center justify-center',
	'rounded-md [border:0] bg-transparent text-inherit hover:bg-ui-hover hover:text-ui-foreground',
	focusRing,
]
