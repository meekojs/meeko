import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../../Container/types'
import type { layoutBlogTheme } from './theme'

/** Lado de la columna lateral de `<UILayoutBlog>`. */
export type UILayoutBlogAsideSide = 'start' | 'end'

/** Ancho del encabezado de `<UILayoutBlog>`: el de la columna de lectura o el del conjunto con la lateral. */
export type UILayoutBlogHeadingSpan = 'content' | 'full'

/**
 * Props de `<UILayoutBlog>`, el armazón de las páginas de un blog o de cualquier contenido editorial: un artículo y
 * también el listado de entradas. Es un `<UILayoutLanding>` sin `overlay` (la zona `header`, el contenido, con un
 * enlace para saltar a él, y la zona `footer`, que queda abajo aunque la página sea corta) cuyo contenido lleva una columna de lectura centrada y, si hay snippet `aside`, una columna lateral.
 *
 * Los snippets son `header` y `footer` (las zonas del sitio, `<div>` sin landmark propio: el landmark lo pone lo que
 * llevan dentro, como `<UIHeader>` y `<UIFooter>`), `heading` (una franja común a todas las
 * páginas sobre la columna; el título de cada una va en su `<UIPage>`), el snippet por defecto (la `<UIPage>` de cada
 * página, que pinta el único `<main>`: un `<article>` o la lista de entradas), `aside` (la
 * columna lateral: un `<UITableOfContents>`, el autor, compartir) y `after` (lo que va tras el contenido:
 * anterior y siguiente, relacionados, comentarios). El orden del documento es cabecera, encabezado,
 * cuerpo, lateral, `after` y pie, sea cual sea `asideSide`.
 *
 * `width` y `gutter` son los de `<UIContainer>` y dan el ancho de la columna de lectura (`md`, 48rem, por
 * defecto) y su margen lateral. Desde el punto de ruptura `desktop`, `aside` va en una columna de
 * `--ui-page-aside-width` (la de `<UILayoutDocs>`) junto a la de lectura, a su `asideSide` (`end` por defecto), pegada bajo la
 * cabecera con scroll propio si no cabe, y el conjunto queda centrado; por debajo de `desktop` se oculta: para
 * enseñar ahí el índice, un `<UITableOfContents layout="collapsible">` dentro de la página. Con
 * `headingSpan="full"` el encabezado ocupa todo el ancho del conjunto (para una portada ancha), y por defecto sólo el
 * de la columna de lectura.
 *
 * `sticky`, `mainId` y `skipLabel` son los de `<UILayoutLanding>`. Los demás atributos, como `lang` y
 * `dir`, llegan a la raíz. `ui` añade clases a sus slots: `body` (la rejilla), `article`, `heading`, `content`, `aside`
 * y `after`, y los de `<UILayoutLanding>`: `base`, `skip`, `header`, `main` y `footer`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UILayoutBlog>
 * 	<snippet name="header"><UIHeader bind:brand="brand" bind:items="items" /></snippet>
 * 	<UIPage>
 * 		<article>
 * 			<UIPageHeader title="Una entrada" description="Lo que cuenta." />
 * 			<UIProse>…</UIProse>
 * 		</article>
 * 	</UIPage>
 * 	<snippet name="aside"><UITableOfContents bind:items="toc" /></snippet>
 * 	<snippet name="after"><UIPageNavigation bind:previous="previous" bind:next="next" /></snippet>
 * 	<snippet name="footer"><UIFooter bind:groups="groups" /></snippet>
 * </UILayoutBlog>
 * ```
 */
export type UILayoutBlogProps = Omit<ElementAttributes<'div'>, 'class'> &
	Omit<
		UIThemeProps<
			typeof layoutBlogTheme,
			{
				/** La zona `header` se queda arriba al desplazarse; `true` por defecto. */
				readonly sticky?: boolean
				/** Ancho de la columna de lectura, el de `<UIContainer>`; `"md"` (48rem) por defecto. */
				readonly width?: UIContainerSize
				/** Margen lateral mínimo, el de `<UIContainer>`; `"md"` por defecto. */
				readonly gutter?: UIContainerGutter
				/** Lado de la columna lateral (snippet `aside`): `start` o `end`; `"end"` por defecto. Por debajo del punto de ruptura `desktop` se oculta. */
				readonly asideSide?: UILayoutBlogAsideSide
				/** Ancho del encabezado: `content` (la columna de lectura) o `full` (también sobre la lateral); `"content"` por defecto. */
				readonly headingSpan?: UILayoutBlogHeadingSpan
				/** `id` de la `<UIPage>` de cada página, destino del enlace para saltar; `"contenido"` por defecto. */
				readonly mainId?: string
				/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
				readonly skipLabel?: string
				/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
				readonly class?: string
			}
		>,
		'aside'
	>
