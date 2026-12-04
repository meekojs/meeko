// The look of <UIItem>: a row of content, a medium (icon, avatar or image), a title with its description and the actions.
// Its corners are `--ui-item-radius`, which a group of connected rows sets to 0.
// With a destination, the link is the title and stretches over the whole row (`after:absolute after:inset-0`), so the
// row is one link and the actions, which come after it in the document, stay clickable above it.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

// Written out, not derived from `focusRingInset`: Tailwind reads the classes as text from the source.
/** The ring of the focus of the link, drawn on the row that it stretches over and inside it, where a list clips it. */
const stretchedFocus = 'focus-visible:after:outline-(length:--ui-focus-ring-width) focus-visible:after:outline-solid focus-visible:after:outline-ui-focus focus-visible:after:-outline-offset-(--ui-focus-ring-width) focus-visible:after:inset-ring-(length:--ui-focus-halo-spread-inset) focus-visible:after:inset-ring-ui-focus/25'

/**
 * The classes of the root of a row with a destination: it answers the pointer as a link does. Not a variant, so that
 * the props of `UIItem` do not offer it: the component adds it when it has `to` or `href`.
 */
export const itemLinked = 'hover:bg-ui-hover active:bg-ui-active transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0'

/**
 * Receta de `UIItem`: `variant` (`default`, `outline` o `muted`) y `size` (`sm` o `md`), con los slots `base`, `media`,
 * `content`, `title`, `link`, `description`, `extra` y `actions`. Sin ellas es `default` y `md`: una fila sin fondo ni
 * borde. Todas llevan un borde transparente, así que cambiar de `variant` no mueve el contenido.
 *
 * @example
 * ```ts
 * import { itemTheme } from '@meekojs/ui/theme'
 *
 * const { base, title } = itemTheme({ variant: 'outline', size: 'sm' })
 * ```
 */
export const itemTheme = defineTheme({
	slots: {
		base: 'relative flex w-full min-w-0 items-center rounded-[var(--ui-item-radius,var(--ui-radius-md))] border-(length:--ui-border-width) border-solid border-transparent font-sans text-ui-foreground',
		/** The medium: an icon, an avatar or an image, in a box of its own size that does not shrink. */
		media: 'flex flex-none items-center justify-center self-start text-ui-muted [&>img]:size-full [&>img]:rounded-sm [&>img]:object-cover',
		content: 'flex min-w-0 flex-1 flex-col gap-0.5 [overflow-wrap:anywhere]',
		title: 'm-0 font-medium',
		/** The link of the title, without the look of a link: it is the row. Its `::after` covers the root. */
		link: ['text-inherit no-underline decoration-current after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-hidden', stretchedFocus],
		description: 'm-0 text-sm leading-normal text-ui-muted',
		/** Free content under the description. It sits above the stretched link, so what it holds can be clicked. */
		extra: 'relative mt-1',
		/** The actions: buttons or links, above the stretched link. */
		actions: 'relative flex flex-none items-center gap-2 self-center',
	},
	variants: {
		variant: {
			default: '',
			outline: { base: 'border-ui-border' },
			muted: { base: 'bg-ui-panel' },
		},
		size: {
			sm: { base: 'gap-3 px-3 py-2', media: 'size-(--ui-item-media-size-sm)', title: 'text-md leading-snug' },
			md: { base: 'gap-4 px-4 py-3', media: 'size-(--ui-item-media-size-md)', title: 'text-lg leading-snug' },
		},
	},
	defaultVariants: { variant: 'default', size: 'md' },
})

/** Variantes de la receta de `UIItem`, derivadas de `itemTheme`. */
export type ItemThemeProps = ThemeVariants<typeof itemTheme>
