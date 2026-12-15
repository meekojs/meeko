import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../../Container/types'
import type { UISidebarItem, UISidebarProps } from '../../Sidebar/types'
import type { layoutDashboardTheme } from './theme'

/**
 * Qué se desplaza en un `<UILayoutDashboard>`: `page` (por defecto) es el documento, con las dos barras fijas, y `main`
 * es sólo la zona del contenido, con el armazón del alto exacto de la ventana.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * const scroll: UILayoutDashboardScroll = 'main'
 * ```
 */
export type UILayoutDashboardScroll = 'page' | 'main'

/**
 * Snippets de `<UILayoutDashboard>`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UILayoutDashboard bind:sidebar="{ groups }">
 * 	<snippet name="icon" params="item"><UIIcon bind:name="iconName(item)" /></snippet>
 * 	<MeekoOutlet />
 * </UILayoutDashboard>
 * ```
 */
export interface UILayoutDashboardSnippets {
	/** Una barra lateral propia, en lugar de la de la prop `sidebar`. */
	sidebar?: []
	/** El contenido de la barra superior. */
	header?: []
	/** Una segunda fila de la barra superior. */
	subheader?: []
	/** El icono de cada ítem de la prop `sidebar`, en lugar del trazo SVG: el snippet `icon` de `<UISidebar>`. */
	icon?: [item: UISidebarItem]
	/** El contenido: la `<UIPage>` de cada página. */
	default: []
}

/**
 * Props de `<UILayoutDashboard>`, el armazón estándar de un panel de administración: la zona `sidebar` (una
 * `<UISidebar>`) a toda la altura de la ventana, la barra superior (`header`) sobre la columna de contenido y el
 * contenido (la `<UIPage>` de cada página, que pinta el único `<main>`) con un enlace para saltar a él. La barra superior es un
 * `<header>` que pinta el propio layout, con el contenido del snippet `header`; la zona `sidebar` se pinta tal cual,
 * para que la `<UISidebar>` sea hija directa de la fila.
 *
 * Con la prop `sidebar` (desde 2.0.0) el layout pinta la `<UISidebar>` con esas props (los grupos, la marca, las cuentas,
 * el usuario) y enlaza su botón del menú; el modelo `collapsed` la pliega. El snippet `sidebar` pinta una propia.
 *
 * `scroll` decide qué se desplaza. Con `"page"` (por defecto) es el documento: la barra superior se queda fija
 * (`position: sticky`) y la lateral ya lo es por sí misma, y se conserva la restauración del scroll del router, los
 * anclajes y el comportamiento del navegador móvil. Con `"main"` el armazón mide exactamente la ventana y sólo se
 * desplaza el contenido, para las pantallas que llenan la altura (tablas, chat); esa zona lleva `data-meeko-scroll`, con
 * lo que el router la sube al navegar y le devuelve su posición al volver atrás, como a la ventana.
 *
 * `width` y `gutter` dan al contenido el ancho y los márgenes de `<UIContainer>` (todo el ancho, por defecto); la barra
 * superior ocupa siempre todo el ancho, con el mismo margen de `gutter` (con `"none"`, el de `"md"`). Con
 * `flush` no hay margen lateral ni relleno vertical y el contenido ocupa toda la altura, para tablas o paneles a sangre (con `<UIPage fill>`).
 * El snippet `subheader` (desde 1.18.0) pinta una segunda fila a todo el ancho bajo el título, dentro de la misma barra fija, para pestañas o una subnavegación; el botón del panel lateral se queda en la primera fila y, sin el snippet `header`, la barra existe igualmente. Con `sidebarId`, el `id` de la `<UISidebar id="…" bind:bar="false">` de la zona `sidebar`, la barra superior pinta,
 * sólo en una pantalla estrecha, el botón que abre su panel; sin el snippet `header`, la barra existe sólo entonces.
 * Los demás atributos, como `lang` y `dir`, llegan a la raíz. `ui` añade clases a sus slots: `base`, `skip`, `column`
 * (la columna de la barra superior y el contenido), `header`, `subheader`, `menu`, `main` y `content`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UILayoutDashboard bind:sidebar="{ groups, user, persist: true }">
 * 	<snippet name="header"><strong>Panel</strong></snippet>
 * 	<MeekoOutlet />
 * </UILayoutDashboard>
 * ```
 */
export type UILayoutDashboardProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof layoutDashboardTheme,
		{
			/**
			 * La barra lateral, con las props de `<UISidebar>`: `groups`, `brand`, `accounts`, `user`, `collapsible`, `persist`…
			 * Su botón para pantallas estrechas va en la barra superior, sin `sidebarId`. El snippet `sidebar` la sustituye.
			 *
			 * @since 2.0.0
			 * @example `<UILayoutDashboard bind:sidebar="{ groups, accounts, user }">…</UILayoutDashboard>`
			 */
			readonly sidebar?: Omit<UISidebarProps, 'bar'>
			/** Qué se desplaza: `"page"` (por defecto) o `"main"` (sólo se desplaza el contenido). */
			readonly scroll?: UILayoutDashboardScroll
			/** Ancho máximo del contenido, el de `<UIContainer>`; `"full"` por defecto. */
			readonly width?: UIContainerSize
			/**
			 * Dónde queda un contenido más estrecho que la página (`width`): `"center"` (por defecto) lo centra y `"start"` lo
			 * deja al inicio de la columna, para que el título no se desplace entre páginas de distinto ancho. También en
			 * `ui.defaults.layoutDashboard` y en `layoutProps` de una página.
			 *
			 * @since 2.2.0
			 * @example `<UILayoutDashboard width="lg" align="start">…</UILayoutDashboard>`
			 */
			readonly align?: 'center' | 'start'
			/** Margen lateral del contenido y de la barra superior, el de `<UIContainer>`; `"md"` por defecto. Con `"none"`, la barra conserva el de `"md"`. */
			readonly gutter?: UIContainerGutter
			/** Sin margen lateral ni relleno vertical, y con el contenido a toda la altura disponible; `false` por defecto. */
			readonly flush?: boolean
			/** `id` de la `<UISidebar>` de la zona `sidebar`: la barra superior pinta, en una pantalla estrecha, el botón que abre su panel. */
			readonly sidebarId?: string
			/** Nombre accesible del botón de `sidebarId`; por defecto, `sidebar.open` de los mensajes. */
			readonly menuLabel?: string
			/** `id` de la `<UIPage>` de cada página, destino del enlace para saltar; `"contenido"` por defecto. */
			readonly mainId?: string
			/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
			readonly skipLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
