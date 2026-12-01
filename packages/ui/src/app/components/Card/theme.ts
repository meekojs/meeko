// The look of <UICard>; <UILinkCard> has its own recipe (../LinkCard/theme.ts), on the same catalog. The color comes
// from the shared catalog (`appearance()`), aimed at the `base` slot: `color` adds the class of its tone and
// `variant` paints with its steps. A card is not a control, so it drops the pointer states of the catalog
// (`not-disabled:hover:*`, `not-disabled:active:*`), which a <section> would match; a link card keeps them, because
// it is a link. A card that paints a background is a surface (styles/surfaces.css): a colored one paints its root
// with its tone (`ui-paint-*`) and its header, body and footer declare the colors of the context again for the
// content (`ui-context-*`), so a button with `color="auto"` or a field inside it follows the card, and a card with
// `color="auto"` can read the accent of its parent on its root; a neutral one is the neutral surface. The
// transparent treatments (`outline`, `glass`, `plain`) consume the context of their parent. The space between the
// content and the edge is `padding`, which <UICard> also fills from `density`. `defineTheme` merges the classes with
// Tailwind Merge, so the `class` of the consumer wins over the one of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { inProse } from '../../theme/base/prose'
import { stillTreatments } from '../../theme/base/still'
import { paintedSurface, tintedColors } from '../../theme/base/surface'
import { defineTheme } from '../../utils/theme'

/** Tratamientos que admite una card: los del catálogo salvo `ghost` y `link`, que son de acciones. */
export const cardVariants = ['surface', 'outline', 'soft', 'subtle', 'solid', 'glass', 'plain'] as const

/** Espacio entre el contenido de una card y su borde. */
export const cardPaddings = ['none', 'sm', 'md', 'lg'] as const

const options = { variant: cardVariants, color: true, radius: true, elevation: true } as const

/** The catalog aimed at the root of the card. */
export const selection = appearance(options, { slot: 'base' })

/** The treatments of the catalog for a static surface, without the pointer states. */
const stillVariants = { ...selection.variants, variant: stillTreatments(selection.variants.variant) }

/** The elements of a card that hold its content: each one declares the context of a colored card. */
const contentSlots = ['header', 'body', 'footer'] as const

/**
 * The surface each treatment establishes: a solid one on step 9 of its tone, a soft one on step 3 and a subtle one
 * on step 2 (`surface` paints step 2 too), painted on the root and declared on the header, the body and the footer. A
 * neutral filled card is the neutral surface instead, on its root: the context of the page, so its content looks as
 * on the page. A neutral solid is a solid of the neutral scale.
 */
export const cardSurfaces = [
	{ variant: 'solid', class: paintedSurface('solid', contentSlots) },
	{ variant: 'soft', color: tintedColors, class: paintedSurface('soft', contentSlots) },
	{ variant: ['subtle', 'surface'], color: tintedColors, class: paintedSurface('subtle', contentSlots) },
	{ color: 'neutral', variant: ['surface', 'soft', 'subtle'], class: { base: 'ui-surface-neutral' } },
] as const

/**
 * A neutral card holds content and reads the colors of its context, not the neutral scale: its text is
 * `--ui-foreground` and its description the muted text, where the catalog gives step 11 to every neutral
 * treatment, and a neutral surface is `--ui-surface` (`--ui-color-surface`) with `--ui-border`. On the page they
 * are the semantic tokens, which `ui.tokens` (`surface`, `border`, `text`, `textSoft`, `surfaceHover`) sets; inside
 * a colored surface, an outline or glass card takes its colors. A solid keeps its contrast text.
 */
export const neutralText = { color: 'neutral', variant: ['outline', 'subtle', 'glass'], class: { base: 'text-ui-foreground', description: 'text-ui-muted' } } as const

const neutralSurface = { color: 'neutral', variant: 'surface', class: { base: 'border-ui-border bg-ui-surface text-ui-foreground', description: 'text-ui-muted' } } as const

/**
 * A neutral soft card is the hovered control of its context. On that fill step 11 of success does not reach 4.5:1,
 * so it declares the explicit colors adapted to it (`ui-adapt-control-hover`, styles/adapted.css), as a colored surface
 * does: a text with a meaning (the change of a <UIStat>) is a darker green there.
 */
const neutralSoft = { color: 'neutral', variant: 'soft', class: { base: 'ui-adapt-control-hover bg-ui-control-hover text-ui-foreground', description: 'text-ui-muted' } } as const

/**
 * `surface` on a component without `color` (a modal, a popover, a table…), a CSS color in `--ui-surface-source`: the
 * custom surface. `ui-surface` brings its own tone and replaces a tone and a family in Tailwind Merge, and the
 * background and text of the surface replace those of the recipe.
 */
export const customSurface = 'ui-surface bg-ui-surface text-ui-foreground'

/**
 * `surface` on <UICard>, <UIAlert> and <UIToast>, a CSS color in `--ui-surface-source`: a solid surface of that color
 * whatever `variant` and `color` say. The component paints it as the solid treatment (it passes `variant: 'solid'`),
 * on the scale `tone-custom` synthesises from the source, which replaces the tone of `color` in Tailwind Merge; as
 * every colored surface of these components, the root paints and the elements inside it declare the context.
 */
export const paintedCustomSurface = 'tone-custom [--ui-tone-source:var(--ui-surface-source)]'

/** An app rule such as `.page p { color }` would leave the text of a solid unreadable. */
const solidText = { variant: 'solid', class: { base: '[&_:where(p,li):not([class])]:text-inherit' } } as const

/** The border is always there, transparent where the treatment has none, so every card has the same size. */
export const frame = 'border-(length:--ui-border-width) border-transparent'

/**
 * Receta de `UICard`: `variant`, `color`, `radius`, `elevation`, `padding` y `actionsWrap`, con los slots `base`,
 * `header`, `title`, `description`, `actions`, `body` y `footer`. Sin ellas es una superficie `surface` `neutral`
 * de radio `lg` y padding `md`. Su padding vive en `--card-padding`, que también lee una `<UITable>` del cuerpo:
 * una tabla se alinea con el resto del cuerpo, y una tabla sola llega a los bordes de la card, que es su marco,
 * mientras sus celdas primera y última conservan el padding de la card.
 *
 * @example
 * ```ts
 * import { cardTheme } from '@meekojs/ui/theme'
 *
 * const { base, body } = cardTheme({ variant: 'soft', color: 'primary', radius: 'xl' })
 * const classes = base({ class: 'my-panel' })
 * ```
 */
export const cardTheme = defineTheme({
	slots: {
		base: ['group/card box-border flex min-w-0 flex-col', frame, 'font-sans leading-normal', inProse],
		header: [
			'grid gap-y-1.5 px-(--card-padding) pt-(--card-padding) pb-0 [overflow-wrap:anywhere]',
			'group-has-[>div>:only-child>table[role=table]]/card:pb-3',
			// The title, or the headings of the `header` snippet.
			'[&_:is(h1,h2,h3,h4)]:m-0 [&_:is(h1,h2,h3,h4)]:text-xl [&_:is(h1,h2,h3,h4)]:leading-snug [&_:is(h1,h2,h3,h4)]:font-semibold [&_:is(h1,h2,h3,h4)]:tracking-tight [&_:is(h1,h2,h3,h4)]:text-inherit',
		],
		title: '',
		description: 'm-0 text-md',
		actions: 'flex min-h-lh flex-wrap items-center [align-self:start] gap-2',
		body: [
			'flex-1 p-(--card-padding) [overflow-wrap:anywhere] [&>:first-child]:mt-0 [&>:last-child]:mb-0',
			'[&_table[role=table]>*>tr>:first-child]:ps-0 [&_table[role=table]>*>tr>:last-child]:pe-0',
			'has-[>:only-child>table[role=table]]:p-0 [&>:only-child:has(>table[role=table])]:rounded-[inherit] [&>:only-child>table[role=table]]:bg-transparent',
			'[&>:only-child>table[role=table]>*>tr>:first-child]:ps-(--card-padding) [&>:only-child>table[role=table]>*>tr>:last-child]:pe-(--card-padding)',
		],
		footer: 'px-(--card-padding) pt-0 pb-(--card-padding) [overflow-wrap:anywhere] [&>:first-child]:mt-0 [&>:last-child]:mb-0',
	},
	variants: {
		...stillVariants,
		padding: {
			none: { base: '[--card-padding:var(--ui-space-0)]' },
			sm: { base: '[--card-padding:var(--ui-space-3)]' },
			md: { base: '[--card-padding:var(--ui-space-5)]' },
			lg: { base: '[--card-padding:var(--ui-space-6)]' },
		},
		/** With actions the text stays in the first column; `actionsWrap` places the actions. */
		actions: {
			true: { header: '[&>:not(:last-child)]:col-[1]' },
			false: { header: 'gap-x-1.5' },
		},
		/** Where the actions go: it only applies with actions, in the compound variants below. */
		actionsWrap: {
			inline: {},
			below: {},
			auto: {},
		},
	},
	compoundVariants: [
		...cardSurfaces,
		neutralSurface,
		neutralSoft,
		neutralText,
		solidText,
		// Two columns: the text, and the actions beside the title and description.
		{ actions: true, actionsWrap: 'inline', class: { header: 'grid-cols-[minmax(0,1fr)_auto] gap-x-4', actions: 'col-[2] row-[1/span_2] justify-end' } },
		// One column: the actions follow the text, in the order of the DOM.
		{ actions: true, actionsWrap: 'below', class: { actions: 'pt-1.5' } },
		// The header is the container: below the width of --container-card-narrow the actions leave the second
		// column for a row of their own, and the empty column takes no space because the gap is their margin.
		{
			actions: true,
			actionsWrap: 'auto',
			class: {
				header: '@container grid-cols-[minmax(0,1fr)_auto]',
				actions: ['col-[2] row-[1/span_2] ms-4 justify-end', '@max-card-narrow:col-[1] @max-card-narrow:row-auto @max-card-narrow:ms-0 @max-card-narrow:justify-start @max-card-narrow:pt-1.5'],
			},
		},
	],
	defaultVariants: { variant: 'surface', color: 'neutral', radius: 'lg', padding: 'md', actions: false, actionsWrap: 'inline' },
})

/** Variantes de la receta de `UICard`, derivadas de `cardTheme`. */
export type CardThemeProps = ThemeVariants<typeof cardTheme>

/** Tratamiento visual de una card: `surface`, `outline`, `soft`, `subtle`, `solid`, `glass` o `plain`. */
export type UICardVariant = NonNullable<CardThemeProps['variant']>

/** Color de una card: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`. */
export type UICardColor = NonNullable<CardThemeProps['color']>

/** Radio del contorno de una card, de `none` a `full`. */
export type UICardRadius = NonNullable<CardThemeProps['radius']>

/** Sombra de una card, de `none` a `2xl`. */
export type UICardElevation = NonNullable<CardThemeProps['elevation']>

/** Espacio entre el contenido de una card y su borde: `none`, `sm`, `md` o `lg`. */
export type UICardPadding = NonNullable<CardThemeProps['padding']>
