import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../../Container/types'
import type { layoutBlogTheme } from './theme'

/** Lado de la columna lateral de `<UILayoutBlog>`. */
export type UILayoutBlogAsideSide = 'start' | 'end'

/**
 * Props de `<UILayoutBlog>`, el armazón de las páginas de un blog o de cualquier contenido editorial: un artículo y
 * también el listado de entradas. Es un `<UILayoutDefault>` (la zona `header`, el contenido, con un
 * enlace para saltar a él, y la zona `footer`, que queda abajo aunque la página sea corta) cuyo contenido lleva una
 * columna de lectura centrada y, si hay snippet `aside`, una columna lateral.
 *
 * Los snippets son `header` y `footer` (las zonas del sitio, `<div>` sin landmark propio: el landmark lo pone lo que
 * llevan dentro, como `<UIHeader>` y `<UIFooter>`), el snippet por defecto (la `<UIPage>` de
 * cada página, que pinta el único `<main>`: un `<UIBlogArticle>` o la lista de entradas, `<UIBlogPosts>`), `aside` (la
 * columna lateral: un `<UITableOfContents>`, el autor, compartir) y `after` (lo que va tras el contenido:
 * anterior y siguiente, relacionados, comentarios). El orden del documento es cabecera, cuerpo,
 * lateral, `after` y pie, sea cual sea `asideSide`.
 *
 * `width` y `gutter` son los de `<UIContainer>` y dan el ancho de la columna de lectura (`md`, 48rem, por
 * defecto) y su margen lateral. Desde el punto de ruptura `desktop`, `aside` va en una columna de
 * `--ui-page-aside-width` (la de `<UILayoutDocs>`) junto a la de lectura, a su `asideSide` (`end` por defecto), pegada bajo la
 * cabecera con scroll propio si no cabe, y el conjunto queda centrado; por debajo de `desktop` se oculta: para
 * enseñar ahí el índice, un `<UITableOfContents layout="collapsible">` dentro de la página.
 *
 * `sticky`, `mainId` y `skipLabel` son los de `<UILayoutDefault>`. Los demás atributos, como `lang` y
 * `dir`, llegan a la raíz. `ui` añade clases a sus slots: `body` (la rejilla), `content`, `aside`, `after` y `collapsible` (el plegable de `asideLabel`), y los
 * de `<UILayoutDefault>`: `base`, `skip`, `header`, `main` y `footer`.
 *
 * @since 1.16.0
 * @since 2.0.0 sin el snippet `heading` ni `headingSpan`: el título va en la página, con `<UIBlogArticle>` o `<UIPageHeader>`.
 * @example
 * ```html
 * <UILayoutBlog>
 * 	<snippet name="header"><UIHeader bind:brand="brand" bind:items="items" /></snippet>
 * 	<UIPage>
 * 		<UIBlogArticle title="Una entrada" description="Lo que cuenta." date="2026-12-12">
 * 			<UIProse>…</UIProse>
 * 		</UIBlogArticle>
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
				/**
				 * Texto del resumen de un plegable con el snippet `aside` que aparece sobre la columna de lectura por debajo de
				 * `desktop`, donde la columna lateral se oculta (por ejemplo «En esta página»). Sin él, el `aside` se oculta
				 * sin más. El snippet se pinta dos veces (columna y plegable), solo uno visible.
				 *
				 * @since 2.0.0
				 * @example `<UILayoutBlog asideLabel="En esta página"><snippet name="aside"><UITableOfContents bind:items="toc" /></snippet>…</UILayoutBlog>`
				 */
				readonly asideLabel?: string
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
