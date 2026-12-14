import type { UIThemeProps } from '../../types/theme'
import type { ModalDismissReason } from '../Modal/types'
import type { drawerTheme } from './theme'

/**
 * Cómo se cierra un `<UIDrawer>`: `any` con Escape o al pulsar fuera, `closerequest` sólo con Escape
 * y `none` sólo desde el propio panel. Es el atributo nativo `closedby` de `<dialog>`.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const closedBy: UIDrawerClosedBy = 'closerequest'
 * ```
 */
export type UIDrawerClosedBy = 'any' | 'closerequest' | 'none'

/**
 * Lado de un `<UIDrawer>`, en orden lógico: `start` es la izquierda en un documento LTR y la derecha
 * en uno RTL.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const side: UIDrawerSide = 'end'
 * ```
 */
export type UIDrawerSide = 'start' | 'end'

/**
 * Props de `<UIDrawer>`, un panel lateral sobre un `<dialog>` modal nativo: abre con `command`
 * (también sin JavaScript en los navegadores que lo admiten), atrapa el foco y lo devuelve al cerrar.
 * Su modelo es `open`, y sus snippets son `default` y `footer`, que reciben `ready` (`false` mientras el contenido
 * carga), `loading`, `error` y `trigger`, que recibe el `id` del panel para usar `commandfor`. Sin
 * `triggerLabel` ni `trigger`, no pinta botón: ábrelo con el modelo. `ui` añade clases a sus slots:
 * `base` (el `<dialog>`), `trigger`, `panel`, `heading`, `title`, `close`, `body` y `footer`.
 *
 * Como raíz de un componente `Modal…` abierto con `useModal().open()`, se abre solo y `useModalInstance()` lo cierra.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIDrawer title="Contenidos" triggerLabel="Contenidos" model="menuOpen">
 * 	<UINavigationTree bind:groups="groups" />
 * </UIDrawer>
 * ```
 */
export type UIDrawerProps = UIThemeProps<
	typeof drawerTheme,
	{
		/** Título visible y nombre accesible del panel. */
		readonly title: string
		/** `id` del `<dialog>`; por defecto, uno generado. */
		readonly id?: string
		/** Lado por el que entra; `"start"` por defecto. */
		readonly side?: UIDrawerSide
		/** Texto del botón que abre el panel. */
		readonly triggerLabel?: string
		/** `aria-label` del botón de cierre. */
		readonly closeLabel?: string
		/** Cómo se cierra el panel; `"any"` por defecto. */
		readonly closedBy?: UIDrawerClosedBy
		/**
		 * Se consulta antes de cerrar el panel con Escape, un clic fuera o el botón de cierre; si devuelve `false` (o una
		 * promesa que resuelve `false`) el panel sigue abierto. Recibe el motivo (`escape`, `backdrop` o `button`; nunca
		 * `native`). Cambiar `model` desde fuera, seguir un enlace con `closeOnNavigate` o un cierre nativo no pasan por aquí.
		 *
		 * @since 1.16.0
		 * @example `<UIDrawer model="open" title="Filtros" bind:beforeDismiss="() => !dirty.value">…</UIDrawer>`
		 */
		readonly beforeDismiss?: (reason: ModalDismissReason) => boolean | Promise<boolean>
		/** Seguir un enlace del panel lo cierra; `true` por defecto. */
		readonly closeOnNavigate?: boolean
		/**
		 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el panel es un
		 * sólido de ese color, con el texto que más contraste le da, y lo que lleva dentro toma colores derivados de
		 * él, en lugar de los de la superficie elevada. Va en `--ui-surface-source`, con la clase `ui-surface`.
		 *
		 * @since 1.15.0
		 * @example `<UIDrawer title="Menú" surface="#7c3aed">…</UIDrawer>`
		 */
		readonly surface?: string
		/**
		 * Monta el contenido la primera vez que se abre, en lugar de con la página, y lo conserva al cerrar. Lo que
		 * carga (`await useApi(…)` en un componente del contenido) se pide entonces, con el snippet `loading` mientras
		 * llega. Sin ella, el contenido va en el HTML del servidor.
		 *
		 * @since 2.1.0
		 * @example `<UIDrawer model="open" title="Editar" lazy><EditForm bind:id="id" /></UIDrawer>`
		 */
		readonly lazy?: boolean
		/**
		 * Milisegundos que espera antes de pintar `loading`, para que una carga rápida no parpadee; 0 por defecto.
		 *
		 * @since 2.1.0
		 */
		readonly loadingDelay?: number
		/** Clases adicionales del `<dialog>`; equivale a `ui.base`. */
		readonly class?: string
	}
>
