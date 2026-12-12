import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../../Container/types'
import type { UISidebarItem, UISidebarProps } from '../../Sidebar/types'
import type { layoutChatTheme } from './theme'

/**
 * Snippets de `<UILayoutChat>`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UILayoutChat bind:sidebar="{ groups, user }">
 * 	<snippet name="listHeader"><strong>Chats</strong></snippet>
 * 	<snippet name="list"><UIConversations filterable bind:items="conversations" /></snippet>
 * 	<MeekoOutlet />
 * </UILayoutChat>
 * ```
 */
export interface UILayoutChatSnippets {
	/** Una barra lateral propia, en lugar de la de la prop `sidebar`. */
	sidebar?: []
	/** El icono de cada ítem de la prop `sidebar`, en lugar del trazo SVG: el snippet `icon` de `<UISidebar>`. */
	icon?: [item: UISidebarItem]
	/** El contenido de la barra de la lista: su título y sus acciones. */
	listHeader?: []
	/** La lista de conversaciones, normalmente un `<UIConversations>`. */
	list?: []
	/** El contenido de la barra superior de la conversación: con quién es y sus acciones. */
	header?: []
	/** La zona de mensajes: un `<UIMessageScroller>` o un estado vacío, dentro de la `<UIPage fill>` de la página. */
	default: []
	/** La caja de envío, normalmente un `<UIComposer>`. */
	composer?: []
}

/**
 * Props de `<UILayoutChat>`, el armazón de una pantalla de conversación, a la manera de una aplicación de mensajería: la barra
 * lateral de la aplicación, la lista de conversaciones y la conversación. Ocupa exactamente la altura de la ventana (o la de
 * su padre, con `embedded`) y no se desplaza por sí mismo: se desplazan la lista y los mensajes.
 *
 * - La barra lateral es la de `<UILayoutDashboard>`: con la prop `sidebar` el layout pinta una `<UISidebar>` con esas props
 *   (los grupos, la marca, las cuentas, el usuario) y enlaza su botón del menú, y el modelo `collapsed` la pliega. El snippet
 *   `sidebar` pinta una propia; con `sidebarId`, su `id`, la barra superior pinta el botón que abre su panel.
 * - El snippet `list` es la lista de conversaciones (un `<UIConversations>`), bajo una barra con `listHeader`. Desde `lg` está
 *   junto a la conversación; por debajo sólo se ve una de las dos, la del modelo `detail`: ponlo en `true` al elegir una
 *   conversación. La barra superior lleva entonces el botón que vuelve a la lista, y el foco sigue a lo que aparece.
 * - La conversación es la barra superior (`header`), la zona de mensajes (el snippet por defecto), que llena el resto de la
 *   altura, y el `composer`, anclado abajo con un relleno que respeta `env(safe-area-inset-bottom)`. La zona no tiene scroll
 *   propio: dentro va un `<UIMessageScroller>`, que la llena. Sin una conversación elegida, con `selected` en `false`, no hay
 *   `header` ni `composer`, y la zona es el sitio de un `<UIEmpty>`.
 *
 * Por defecto ocupa la ventana: en la zona de mensajes va una `<UIPage fill>`, que pinta el único `<main>`, y hay un
 * enlace para saltar a ella. Con `embedded` la zona es una `<section>` (con `aria-label` si se da `label`), sin enlace para
 * saltar ni `<UIPage>`: para ponerlo dentro de un `<UILayoutDashboard scroll="main" flush>` o de un panel, que ya tienen el suyo.
 *
 * `width` y `gutter` son los de `<UIContainer>` y dan el ancho de lectura de los mensajes y de la caja de envío (`md`,
 * 48rem, por defecto). No hay un contenedor estrecho alrededor: la barra de desplazamiento queda en el borde de la
 * columna y los dos se alinean con un margen lateral, la variable `--ui-layout-chat-margin`, que la zona de mensajes
 * pasa a la lista de `<UIMessageScroller>` en `--ui-message-scroller-padding-inline`. La lista de conversaciones mide
 * `--ui-layout-chat-list-width` (20rem). Los demás atributos, como `lang` y `dir`, llegan a la raíz. `ui` añade clases a sus
 * slots: `base`, `skip`, `list`, `listHeader`, `column`, `header`, `menu`, `back`, `main` y `composer`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UILayoutChat model:detail="open" bind:sidebar="{ groups, accounts, user }" bind:selected="Boolean(current.value)">
 * 	<snippet name="listHeader"><strong>Chats</strong></snippet>
 * 	<snippet name="list">
 * 		<UIConversations filterable model="current" bind:items="conversations" on:select="() => (open.value = true)" />
 * 	</snippet>
 * 	<snippet name="header"><strong>Ana Pérez</strong></snippet>
 * 	<UIPage fill>
 * 		<UIMessageScroller bind:items="messages" bind:label="'Mensajes'">
 * 			<snippet name="item" params="message">…</snippet>
 * 		</UIMessageScroller>
 * 	</UIPage>
 * 	<snippet name="composer"><UIComposer model="draft" on:submit="send" /></snippet>
 * </UILayoutChat>
 * ```
 */
export type UILayoutChatProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof layoutChatTheme,
		{
			/**
			 * La barra lateral, con las props de `<UISidebar>`: `groups`, `brand`, `accounts`, `user`, `collapsible`, `persist`…
			 * Su botón para pantallas estrechas va en la barra superior, sin `sidebarId`. El snippet `sidebar` la sustituye.
			 *
			 * @since 2.0.0
			 * @example `<UILayoutChat bind:sidebar="{ groups, accounts, user }">…</UILayoutChat>`
			 */
			readonly sidebar?: Omit<UISidebarProps, 'bar'>
			/**
			 * Hay una conversación elegida; con `false` no se pintan `header` ni `composer`, y la zona de mensajes queda para un
			 * estado vacío. `true` por defecto.
			 *
			 * @since 2.0.0
			 */
			readonly selected?: boolean
			/**
			 * Nombre accesible de la zona `list`; por defecto, `conversations.label` de los mensajes.
			 *
			 * @since 2.0.0
			 */
			readonly listLabel?: string
			/**
			 * Nombre accesible del botón que vuelve a la lista; por defecto, `splitView.back` de los mensajes.
			 *
			 * @since 2.0.0
			 */
			readonly backLabel?: string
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
			/** `id` de la `<UIPage>` de cada página, destino del enlace para saltar; `"contenido"` por defecto. Sin efecto con `embedded`. */
			readonly mainId?: string
			/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
			readonly skipLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
