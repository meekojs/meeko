import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../../Container/types'
import type { layoutDashboardTheme } from './theme'

/**
 * Qué se desplaza en un `<UILayoutDashboard>`: `page` (por defecto) es el documento, con las dos barras fijas, y `main`
 * es sólo el `<main>`, con el armazón del alto exacto de la ventana.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * const scroll: UILayoutDashboardScroll = 'main'
 * ```
 */
export type UILayoutDashboardScroll = 'page' | 'main'

/**
 * Props de `<UILayoutDashboard>`, el armazón estándar de un panel de administración: la zona `sidebar` (una
 * `<UISidebar>`) a toda la altura de la ventana, la barra superior (`header`) sobre la columna de contenido y un
 * único `<main>` enfocable (`#contenido` por defecto) con su enlace para saltar. La barra superior es un
 * `<header>` que pinta el propio layout, con el contenido del snippet `header`; la zona `sidebar` se pinta tal cual,
 * para que la `<UISidebar>` sea hija directa de la fila.
 *
 * `scroll` decide qué se desplaza. Con `"page"` (por defecto) es el documento: la barra superior se queda fija
 * (`position: sticky`) y la lateral ya lo es por sí misma, y se conserva la restauración del scroll del router, los
 * anclajes y el comportamiento del navegador móvil. Con `"main"` el armazón mide exactamente la ventana y sólo se
 * desplaza `<main>`, para las pantallas que llenan la altura (tablas, chat); el router no devuelve entonces el scroll
 * arriba al navegar, porque no es la ventana la que se desplaza.
 *
 * `width` y `gutter` dan al contenido el ancho y los márgenes de `<UIContainer>` (todo el ancho, por defecto); con
 * `flush` no hay margen lateral ni relleno vertical y el contenido ocupa toda la altura, para tablas o paneles a sangre.
 * El snippet `subheader` (desde 1.16.0) pinta una segunda fila a todo el ancho bajo el título, dentro de la misma barra fija, para pestañas o una subnavegación; el botón del panel lateral se queda en la primera fila y, sin el snippet `header`, la barra existe igualmente. Con `sidebarId`, el `id` de la `<UISidebar id="…" bind:bar="false">` de la zona `sidebar`, la barra superior pinta,
 * sólo en una pantalla estrecha, el botón que abre su panel; sin el snippet `header`, la barra existe sólo entonces.
 * Los demás atributos, como `lang` y `dir`, llegan a la raíz. `ui` añade clases a sus slots: `base`, `skip`, `column`
 * (la columna de la barra superior y `<main>`), `header`, `subheader`, `menu`, `main` y `content`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UILayoutDashboard sidebarId="menu">
 * 	<snippet name="sidebar"><UISidebar id="menu" bind:bar="false" bind:groups="groups" /></snippet>
 * 	<snippet name="header"><strong>Panel</strong></snippet>
 * 	<MeekoOutlet />
 * </UILayoutDashboard>
 * ```
 */
export type UILayoutDashboardProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof layoutDashboardTheme,
		{
			/** Qué se desplaza: `"page"` (por defecto) o `"main"` (sólo se desplaza `<main>`). */
			readonly scroll?: UILayoutDashboardScroll
			/** Ancho máximo del contenido, el de `<UIContainer>`; `"full"` por defecto. */
			readonly width?: UIContainerSize
			/** Margen lateral del contenido, el de `<UIContainer>`; `"md"` por defecto. */
			readonly gutter?: UIContainerGutter
			/** Sin margen lateral ni relleno vertical, y con el contenido a toda la altura disponible; `false` por defecto. */
			readonly flush?: boolean
			/** `id` de la `<UISidebar>` de la zona `sidebar`: la barra superior pinta, en una pantalla estrecha, el botón que abre su panel. */
			readonly sidebarId?: string
			/** Nombre accesible del botón de `sidebarId`; por defecto, `sidebar.open` de los mensajes. */
			readonly menuLabel?: string
			/** `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto. */
			readonly mainId?: string
			/**
			 * Etiqueta del contenido: `"main"` (por defecto) o `"div"`, para cuando el armazón se muestra dentro de otra página
			 * que ya tiene su `<main>` (una demostración o una vista previa) y no debe haber dos landmarks.
			 *
			 * @since 1.16.0
			 */
			readonly mainAs?: 'div' | 'main'
			/** Idioma del contenido de `<main>`, cuando no es el del documento. */
			readonly mainLang?: string
			/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
			readonly skipLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
