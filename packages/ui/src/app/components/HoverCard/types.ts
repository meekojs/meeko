import type { UIThemeProps } from '../../types/theme'
import type { PopoverPlacement, PopoverToggleEvent, PopoverTrigger } from '../Popover/types'
import type { hoverCardTheme } from './theme'

/**
 * Snippets de `<UIHoverCard>`: `default` es el contenido de la tarjeta, `trigger` el contenido del botón que pinta
 * Meeko y `anchor` lo sustituye por un disparador propio (un enlace, un avatar), que recibe sus atributos en
 * {@link PopoverTrigger}.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIHoverCard>
 *   <snippet name="anchor" params="trigger"><a href="/ana" bind="trigger">@ana</a></snippet>
 *   <p>Ana Pérez · Diseño</p>
 * </UIHoverCard>
 * ```
 */
export interface HoverCardSnippets {
	/** El contenido de la tarjeta, que puede llevar enlaces y botones. La tarjeta es un `<span>`, como el contenido de `<UIPopover>`: dentro de un `<p>` usa sólo elementos de texto. */
	default?: []
	/** El contenido del `<button>` disparador que pinta Meeko. */
	trigger?: []
	/** Un disparador propio, en lugar del botón: debe poder recibir el foco y funcionar sin la tarjeta. */
	anchor?: [trigger: PopoverTrigger]
	/**
	 * Lo que se pinta en lugar del contenido mientras carga (un componente de dentro con `await useApi(…)`); sin él, un
	 * esqueleto. El estado de carga se activa con `lazy` o con este snippet o `error`.
	 *
	 * @since 2.2.0
	 */
	loading?: []
	/**
	 * Lo que se pinta cuando el contenido no se pudo cargar, con el error y `retry`, que vuelve a cargarlo; sin él, un aviso
	 * con «Reintentar».
	 *
	 * @since 2.2.0
	 */
	error?: [error: Error, retry: () => void]
}

/**
 * Detalle del evento `toggle` de `<UIHoverCard>`, el mismo que el de `<UIPopover>`.
 *
 * @since 1.15.0
 */
export type HoverCardToggleEvent = PopoverToggleEvent

/**
 * Props de `<UIHoverCard>`, una tarjeta con contenido rico (un avatar, un texto, enlaces) que se abre al señalar o
 * enfocar un enlace o un botón, para una vista previa: el perfil de una persona, el destino de un enlace. Es un
 * `<UITooltip>` con contenido interactivo: la capa es la de `<UIPopover mode="hint">`, pero la abre siempre el script
 * y no los *Interest Invokers* del navegador (`interestfor`), que la abrirían con un toque y la cerrarían al salir el
 * puntero aunque el foco del teclado siguiera dentro. Se abre tras `openDelay` milisegundos con
 * el puntero, y al instante con el foco del teclado; se queda abierta mientras el puntero o el foco estén en el
 * disparador o en ella, y se cierra `closeDelay` milisegundos después de que se vayan. `Esc` la cierra y devuelve el
 * foco al disparador. Un toque no la abre: el disparador sigue siendo el enlace o el botón de siempre. Es un
 * complemento: nada esencial puede estar sólo en la tarjeta. `ui` añade clases a sus slots: `base` y `trigger`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIHoverCard placement="bottom-start">
 *   <snippet name="anchor" params="trigger"><a href="/ana" bind="trigger">@ana</a></snippet>
 *   <UIAvatar name="Ana Pérez" />
 *   <p>Ana Pérez, diseñadora de producto.</p>
 * </UIHoverCard>
 * ```
 */
export type UIHoverCardProps = UIThemeProps<
	typeof hoverCardTheme,
	{
		/** Dónde se abre respecto al disparador; `"bottom"` por defecto. */
		placement?: PopoverPlacement
		/** Separación en píxeles entre el disparador y la tarjeta; `8` por defecto. */
		offset?: number
		/** Milisegundos que el puntero espera sobre el disparador antes de abrir. Por defecto, el token `--ui-hover-card-open-delay` (`700ms`). */
		openDelay?: number
		/** Milisegundos antes de cerrar cuando el puntero y el foco se han ido. Por defecto, el token `--ui-hover-card-close-delay` (`300ms`). */
		closeDelay?: number
		/** Nombre accesible de la tarjeta: la pone como un grupo (`role="group"`) con ese `aria-label`. Sin él, no tiene rol. */
		label?: string
		/**
		 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la
		 * superficie elevada de la tarjeta; véase `UIPopover`.
		 */
		surface?: string
		/** Clases del contenido, el elemento con `popover`; equivale a `ui.base`. */
		class?: string
		/**
		 * Nombre anterior de `ui.trigger`: clases del `<button>` disparador que pinta Meeko, que se suman a las de `ui.trigger`.
		 *
		 * @deprecated Usa `ui.trigger`; `triggerClass` desaparece en la 3.0.
		 */
		triggerClass?: string
		/** `id` del disparador; por defecto, uno de `useId`. Con el snippet `anchor`, el `id` que lleva. */
		triggerId?: string
		/**
		 * Monta el contenido la primera vez que se abre, en lugar de con la página, y lo conserva al cerrar: una tarjeta de
		 * perfil no pide sus datos hasta que alguien la mira. Lo que carga (`await useApi(…)` en un componente del
		 * contenido) se pide entonces, con el snippet `loading` mientras llega.
		 *
		 * @since 2.2.0
		 * @example `<UIHoverCard lazy><snippet name="anchor" params="trigger"><a href="/ana" bind="trigger">@ana</a></snippet><ProfileCard /></UIHoverCard>`
		 */
		lazy?: boolean
		/**
		 * Milisegundos que espera antes de pintar `loading`, para que una carga rápida no parpadee; 0 por defecto.
		 *
		 * @since 2.2.0
		 */
		loadingDelay?: number
	}
>
