// The look of <UIItem>: a row of content, a medium (icon, avatar or image), a title with its metadata, the description,
// free content, a footer and the actions. Its corners are `--ui-item-radius`, which a group of connected rows sets to 0,
// and its side padding is `--ui-item-padding-x`, which a `flush` group sets to 0: both fall back to the size of the row.
// With a destination, the link (or the button of `type="button"`) is the title and stretches over the whole row
// (`after:absolute after:inset-0`), so the row is one target and the actions and the footer, which come after it in the
// document and are `relative`, stay clickable above it.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { defineTheme } from '../../utils/theme'

// Written out, not derived from `focusRingInset`: Tailwind reads the classes as text from the source.
/** The ring of the focus of the link, drawn on the row that it stretches over and inside it, where a list clips it. */
const stretchedFocus = 'focus-visible:after:outline-(length:--ui-focus-ring-width) focus-visible:after:outline-solid focus-visible:after:outline-ui-focus focus-visible:after:-outline-offset-(--ui-focus-ring-width) focus-visible:after:inset-ring-(length:--ui-focus-halo-spread-inset) focus-visible:after:inset-ring-ui-focus/25'

/**
 * The classes of the root of a row with a destination: it answers the pointer as a link does. Not a variant, so that
 * the props of `UIItem` do not offer it: the component adds it when it has `to`, `href` or `type="button"`.
 */
export const itemLinked = 'hover:bg-ui-hover active:bg-ui-active transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0'

/**
 * The classes of the root of a selected row with a destination and a `color`: the pointer goes one step up the scale of
 * its tone instead of painting the neutral hover over the selection. A selected row without `color` keeps its
 * background under the pointer. Not a variant either: the component adds it.
 */
export const itemSelectedLinked = 'hover:bg-tone-4 active:bg-tone-5 transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0'

/** The colors of the catalog, which tint only a selected row. */
const colors = ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger', 'auto'] as const

const selection = appearance({ color: true }, { slot: 'base' })

/**
 * Receta de `UIItem`: `variant` (`default`, `outline` o `muted`), `size` (`sm`, `md` o `lg`), `orientation` (`row` o
 * `split`), `mediaVariant` (`default`, `plain`, `icon` o `avatar`), `color` y `selected`, con los slots `base`, `media`,
 * `content`, `header`, `title`, `link`, `meta`, `description`, `extra`, `footer` y `actions`. Sin ellas es `default`, `md`
 * y `row`: una fila sin fondo ni borde. Todas llevan un borde transparente, así que cambiar de `variant` no mueve el
 * contenido. `color` sólo tiñe la fila elegida (`selected`): sin él, la selección es `bg-ui-selected`.
 *
 * @example
 * ```ts
 * import { itemTheme } from '@meekojs/ui/theme'
 *
 * const { base, title } = itemTheme({ variant: 'outline', size: 'sm' })
 * const chosen = itemTheme({ selected: true, color: 'primary' }).base()
 * ```
 */
export const itemTheme = defineTheme({
	slots: {
		base: 'relative flex w-full min-w-0 items-center rounded-[var(--ui-item-radius,var(--ui-radius-md))] border-(length:--ui-border-width) border-solid border-transparent font-sans text-ui-foreground',
		/** The medium: an icon, an avatar or an image, in a box of its own size that does not shrink. */
		media: 'flex flex-none items-center justify-center self-start text-ui-muted [&>img]:size-full [&>img]:rounded-sm [&>img]:object-cover',
		content: 'flex min-w-0 flex-1 flex-col gap-0.5 [overflow-wrap:anywhere]',
		/** The line of the title and its metadata, which wraps under it when they do not fit. */
		header: 'flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5',
		/** The title: a `<p>` or, with `headingLevel`, a heading. */
		title: 'm-0 min-w-0 flex-1 font-medium',
		/** The link or the button of the title, without the look of one: it is the row. Its `::after` covers the root. */
		link: ['m-0 cursor-pointer border-0 bg-transparent p-0 text-start text-inherit no-underline decoration-current after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-hidden', stretchedFocus],
		/** The metadata beside the title (a date, a counter, a badge), under the stretched link: the row stays one target. */
		meta: 'flex flex-none flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-snug text-ui-muted',
		description: 'm-0 text-sm leading-normal text-ui-muted',
		/** Free content under the description. It sits above the stretched link, so what it holds can be clicked. */
		extra: 'relative mt-1',
		/** The footer of the text column, in a row (badges, secondary links), above the stretched link. */
		footer: 'relative mt-1 flex min-w-0 flex-wrap items-center gap-2',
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
			sm: { base: 'gap-3 px-[var(--ui-item-padding-x,var(--ui-space-3))] py-2', media: 'size-(--ui-item-media-size-sm)', title: 'text-md leading-snug' },
			md: { base: 'gap-4 px-[var(--ui-item-padding-x,var(--ui-space-4))] py-3', media: 'size-(--ui-item-media-size-md)', title: 'text-lg leading-snug' },
			// The row of an editorial list: more air, a title of card and a description of reading.
			lg: {
				base: 'gap-x-6 gap-y-4 px-[var(--ui-item-padding-x,var(--ui-space-6))] py-6',
				media: 'size-(--ui-item-media-size-md)',
				title: 'text-xl leading-snug font-semibold',
				description: 'text-lg leading-normal',
			},
		},
		orientation: {
			row: '',
			// The title (with its metadata) in the first column and the rest in the second, from `sm`; stacked below it.
			split: {
				content: 'sm:grid sm:grid-cols-[minmax(0,0.65fr)_minmax(0,1.35fr)] sm:gap-x-6 sm:gap-y-1',
				description: 'sm:col-start-2',
				extra: 'sm:col-start-2',
				footer: 'sm:col-start-2',
			},
		},
		mediaVariant: {
			default: '',
			/** Its own size and color: a column of metadata, a large icon. */
			plain: { media: 'text-inherit' },
			/** A square chip with a border: a number or an icon. */
			icon: { media: 'rounded-md border-(length:--ui-border-width) border-solid border-ui-border bg-ui-control text-xs leading-none font-medium tabular-nums' },
			/** A round crop: an avatar or a photo. */
			avatar: { media: 'overflow-hidden rounded-full' },
		},
		color: selection.variants.color,
		selected: {
			false: '',
			true: { base: 'bg-ui-selected' },
		},
	},
	compoundVariants: [
		// After the sizes, which fix the side of the box.
		{ mediaVariant: 'plain', class: { media: 'size-auto' } },
		// The color tints the selection only: step 3 of its tone, and the border of an outline row.
		{ selected: true, color: [...colors], class: { base: 'bg-tone-3' } },
		{ selected: true, variant: 'outline', color: [...colors], class: { base: 'border-tone-7' } },
	],
	defaultVariants: { variant: 'default', size: 'md', orientation: 'row', mediaVariant: 'default', selected: false },
})

/** Variantes de la receta de `UIItem`, derivadas de `itemTheme`. */
export type ItemThemeProps = ThemeVariants<typeof itemTheme>

/**
 * Color de la selección de un `UIItem`: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o
 * `auto`, el acento de la superficie en la que está.
 *
 * @since 1.16.0
 */
export type UIItemColor = NonNullable<ItemThemeProps['color']>
