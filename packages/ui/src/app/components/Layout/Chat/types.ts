import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../../Container/types'
import type { layoutChatTheme } from './theme'

/**
 * Props de `<UILayoutChat>`, el armazón de una pantalla de conversación: ocupa exactamente la altura de la ventana
 * (o la de su padre, con `embedded`) y no se desplaza por sí mismo. Sus zonas son la `sidebar` opcional (una
 * `<UISidebar>`, la lista de conversaciones, hija directa de la fila), la barra superior (`header`: el layout pinta el
 * `<header>` con el contenido del snippet), la zona de mensajes (el snippet por defecto), que llena el resto de la
 * altura, y el `composer` (la caja de envío, un `<UIComposer>`), anclado abajo con un relleno que respeta `env(safe-area-inset-bottom)`.
 * La zona de mensajes no tiene scroll propio: dentro va un `<UIMessageScroller>` (que con su `maxHeight` por defecto
 * llena la zona) o un estado vacío.
 *
 * Por defecto es la página: la zona de mensajes es el único `<main>` enfocable (`#contenido`) y hay un enlace para
 * saltar a él. Con `embedded` el armazón llena a su padre y la zona es una `<section>` (con `aria-label` si se da
 * `label`), sin enlace para saltar ni `<main>`: para ponerlo dentro de un `<UILayoutDashboard scroll="main" flush>` o de
 * un panel, que ya tienen el suyo.
 *
 * `width` y `gutter` son los de `<UIContainer>` y dan el ancho de lectura de los mensajes y de la caja de envío (`md`,
 * 48rem, por defecto). No hay un contenedor estrecho alrededor: la barra de desplazamiento queda en el borde de la
 * columna y los dos se alinean con un margen lateral, la variable `--ui-layout-chat-margin`, que la zona de mensajes
 * pasa a la lista de `<UIMessageScroller>` en `--ui-message-scroller-padding-inline`. Con `sidebarId`, el `id` de la
 * `<UISidebar id="…" bind:bar="false">` de la zona `sidebar`, la barra superior pinta, sólo en una pantalla estrecha, el
 * botón que abre su panel; sin el snippet `header`, la barra existe sólo entonces. Los demás atributos, como `lang` y
 * `dir`, llegan a la raíz. `ui` añade clases a sus slots: `base`, `skip`, `column`, `header`, `menu`, `main` y `composer`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UILayoutChat sidebarId="chats">
 * 	<snippet name="sidebar"><UISidebar id="chats" bind:bar="false" bind:groups="groups" /></snippet>
 * 	<snippet name="header"><strong>Conversación</strong></snippet>
 * 	<UIMessageScroller bind:items="messages" bind:label="'Mensajes'">
 * 		<snippet name="item" params="message">…</snippet>
 * 	</UIMessageScroller>
 * 	<snippet name="composer"><UIComposer model="draft" on:submit="send" /></snippet>
 * </UILayoutChat>
 * ```
 */
export type UILayoutChatProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof layoutChatTheme,
		{
			/** Llena a su padre (`h-full`) en vez de la ventana, con la zona de mensajes como `<section>` y sin enlace para saltar; `false` por defecto. */
			readonly embedded?: boolean
			/** Ancho de lectura de los mensajes y de la caja de envío, el de `<UIContainer>`; `"md"` por defecto. */
			readonly width?: UIContainerSize
			/** Margen lateral mínimo de los mensajes y de la caja de envío, el de `<UIContainer>`; `"md"` por defecto. */
			readonly gutter?: UIContainerGutter
			/** `id` de la `<UISidebar>` de la zona `sidebar`: la barra superior pinta, en una pantalla estrecha, el botón que abre su panel. */
			readonly sidebarId?: string
			/** Nombre accesible del botón de `sidebarId`; por defecto, `sidebar.open` de los mensajes. */
			readonly menuLabel?: string
			/** Nombre accesible de la zona de mensajes con `embedded` (la `<section>`); sin ella no tiene nombre. */
			readonly label?: string
			/** `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto. Sin efecto con `embedded`. */
			readonly mainId?: string
			/** Idioma de la zona de mensajes, cuando no es el del documento. */
			readonly mainLang?: string
			/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
			readonly skipLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
