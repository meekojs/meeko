import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../Container/types'
import type { sectionTheme } from './theme'

/** Etiquetas que puede tener la banda de `<UISection>`; se conservan en SSR e hidratación. */
export type UISectionTag = 'section' | 'div' | 'article' | 'aside' | 'header' | 'footer'

/** Relleno vertical de la banda: `none` lo quita; los demás crecen con la pantalla. */
export type UISectionPadding = 'none' | 'sm' | 'md' | 'lg' | 'xl'

/**
 * Fondo de la banda: `plain` no pinta, `muted` es la superficie tenue, `accent` un sólido del color principal e
 * `inverse` (desde 1.18.0) un sólido del color del texto: oscura sobre una página clara y clara sobre una oscura.
 */
export type UISectionVariant = 'plain' | 'muted' | 'accent' | 'inverse'

/**
 * Props de `<UISection>`, una banda de una página a sangre (landing, marketing): el fondo va de lado a lado, el
 * relleno vertical sigue una escala que crece con la pantalla y el contenido se centra dentro con el ancho y el margen
 * de `<UIContainer>`. Sustituye a `<section class="py-16"><UIContainer>…</UIContainer></section>`. Sus slots de `ui`
 * son `base` (la banda) y `container` (la caja del contenido). Los demás atributos (`id` para un ancla, `aria-label`,
 * `aria-labelledby`, `data-theme`…) llegan a la banda: `data-theme="dark"` hace de ella una isla del tema oscuro. Una
 * `<section>` es un landmark `region` sólo si tiene nombre accesible.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UISection id="precios" aria-labelledby="precios-titulo" padding="lg" variant="muted">
 * 	<UISectionHeader headingId="precios-titulo" title="Un plan para cada equipo" />
 * </UISection>
 * ```
 */
export type UISectionProps = Omit<ElementAttributes<'section'>, 'class'> &
	UIThemeProps<
		typeof sectionTheme,
		{
			/** Etiqueta de la banda: `section`, `div`, `article`, `aside`, `header` o `footer`; `"section"` por defecto. */
			readonly as?: UISectionTag
			/** Relleno vertical, simétrico y adaptable (menor en pantallas estrechas): `none`, `sm`, `md`, `lg` o `xl`; `"md"` por defecto. */
			readonly padding?: UISectionPadding
			/** Ancho máximo del contenido, como en `<UIContainer>`; `"xl"` por defecto. */
			readonly width?: UIContainerSize
			/** Margen lateral del contenido, como en `<UIContainer>`; `"md"` por defecto. */
			readonly gutter?: UIContainerGutter
			/** Fondo de la banda: `plain` no pinta, `muted` es la superficie tenue, `accent` un sólido del color principal e `inverse` uno del color del texto; `"plain"` por defecto. Sus colores y los de su contenido son los de la superficie. */
			readonly variant?: UISectionVariant
			/**
			 * Superficie de un color cualquiera (un color CSS: `#0f172a`, `oklch(…)`, `var(--marca)`), como en `<UIHeader>`:
			 * la banda es un sólido de ese color, con el texto que más contraste le da. Gana a `variant`. Va en
			 * `--ui-surface-source`, con la clase `ui-surface`.
			 */
			readonly surface?: string
			/** Una línea superior con el color de borde de UI, para separar bandas del mismo fondo; `false` por defecto. */
			readonly divided?: boolean
			/**
			 * Suma `--ui-header-height` al relleno superior: para la primera banda bajo una cabecera transparente
			 * (`overlay` de `<UILayoutDefault>`). Sirve también con `padding="none"`. Sin ella (por defecto) la primera banda
			 * de la zona de la página lo hace sola bajo una cabecera `overlay`, y `false` lo impide; `true` lo suma siempre,
			 * por ejemplo fuera de ese layout.
			 */
			readonly offsetHeader?: boolean
			/**
			 * Identificador del encabezado que nombra la banda: se pone en su `aria-labelledby` (el `headingId` de
			 * `<UISectionHeader>`), para que una `<section>` sea un landmark `region` sin escribirlo a mano. Un
			 * `aria-labelledby` propio gana.
			 *
			 * @since 1.18.0
			 * @example `<UISection headingId="precios-titulo"><UISectionHeader headingId="precios-titulo" title="Precios" /></UISection>`
			 */
			readonly headingId?: string
			/** Clases adicionales de la banda; equivale a `ui.base`. */
			readonly class?: string
		}
	>
