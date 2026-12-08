import type { ElementAttributes } from '@meekojs/meeko'

import type { UICardActionsWrap } from '../../types/config'
import type { UIDensity } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { cardTheme, UICardColor, UICardElevation, UICardPadding, UICardRadius, UICardVariant } from './theme'

/**
 * Superficie de contenido con cabecera, cuerpo y pie. Sus snippets son `default`, `header`, `actions`,
 * junto al título, y `footer`. Los demás atributos, como `id` o `aria-label`, llegan a la `<section>`.
 * Una `<UITable>` sola en el cuerpo llega hasta el borde de la card. Una card que pinta un fondo (`solid`, `soft`,
 * `subtle`, `surface`) es una superficie: su contenido (un `<UIButton color="auto">`, un campo, un enlace) toma
 * sus colores; `outline`, `glass` y `plain` toman los de la superficie en la que está. Su aspecto es la receta `cardTheme` de
 * `@meekojs/ui/theme`: `variant`, `color`, `radius` y `elevation`, del catálogo compartido; sin ellas, los
 * valores de `ui.defaults.card` y, después, `surface`, `neutral` y radio `lg`. `class` se fusiona con
 * Tailwind Merge: una utilidad tuya gana a la de la receta que fija la misma propiedad. `ui` añade clases a
 * sus slots: `base`, `header`, `title`, `description`, `actions`, `body` y `footer`.
 *
 * @example `<UICard title="Resumen" variant="soft" color="primary" density="compact" padding="sm">Contenido</UICard>`
 */
export type UICardProps = Omit<ElementAttributes<'section'>, 'class' | 'title'> &
	Omit<
		UIThemeProps<
			typeof cardTheme,
			{
				/** Título de la sección. */
				title?: string
				/**
				 * Nivel del encabezado del título, de `2` a `6`; `2` por defecto. Elige el que sigue al de la sección donde
				 * está la card: una card dentro de un `<h2>` lleva `3`. La card sigue nombrada por su título con
				 * `aria-labelledby`.
				 *
				 * @since 1.16.0
				 * @example `<UICard title="Resumen" bind:headingLevel="3">Contenido</UICard>`
				 */
				headingLevel?: 2 | 3 | 4 | 5 | 6
				/** `id` del título, que también recibe `tabindex="-1"`: sirve para llevarle el foco desde código. */
				headingId?: string
				/** Descripción de la sección. */
				description?: string
				/**
				 * Tratamiento visual: `surface`, `outline`, `soft`, `subtle`, `solid`, `glass` o `plain`; `"surface"`
				 * por defecto. `plain` no pinta fondo, borde ni color.
				 */
				variant?: UICardVariant
				/**
				 * Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de
				 * la superficie en la que está; `"neutral"` por defecto.
				 */
				color?: UICardColor
				/**
				 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): la card
				 * es un sólido de ese color, con el texto que más contraste le da, y su contenido toma colores
				 * derivados de él. Gana a `variant` y `color`, que no pintan el fondo. Va en
				 * `--ui-surface-source`: la card se pinta como `variant="solid"` con el tono `tone-custom`. En un
				 * contenedor propio, la clase `ui-surface` con la misma variable.
				 *
				 * @since 1.15.0
				 * @example `<UICard title="Plan Pro" surface="#7c3aed"><UIButton color="auto">Elegir</UIButton></UICard>`
				 */
				surface?: string
				/** Radio del contorno, de `none` a `full`; `"lg"` por defecto. */
				radius?: UICardRadius
				/** Sombra, de `none` a `2xl`; sin ella, ninguna. */
				elevation?: UICardElevation
				/** Espacio predeterminado entre el contenido y el borde. */
				density?: UIDensity
				/** Padding explícito; gana sobre density. */
				padding?: UICardPadding
				/**
				 * Dónde van las acciones del snippet `actions` respecto al título: `inline` (por defecto) a su lado,
				 * `below` siempre debajo y `auto` debajo cuando la cabecera es más estrecha que el tamaño de
				 * contenedor `card-narrow` del tema (24rem). Es CSS puro, con una container query sobre la cabecera,
				 * así que no salta al hidratar, y el orden del DOM no cambia: título, descripción y acciones. Con
				 * `auto` la cabecera no aporta ancho intrínseco a la card. Admite `ui.defaults.card.actionsWrap`.
				 *
				 * @since 1.10.0
				 * @example
				 * ```meeko
				 * <UICard title="Pedidos" actionsWrap="auto">
				 * 	<snippet name="actions"><UIButton>Exportar</UIButton></snippet>
				 * 	Contenido
				 * </UICard>
				 * ```
				 */
				actionsWrap?: UICardActionsWrap
				/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
				class?: string
			}
		>,
		// The columns of the header follow the `actions` snippet: it is not a prop.
		'actions'
	>

export type { UICardColor, UICardElevation, UICardPadding, UICardRadius, UICardVariant }
