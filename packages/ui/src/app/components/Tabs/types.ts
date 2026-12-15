import type { UIThemeProps } from '../../types/theme'
import type { tabsTheme } from './theme'

/**
 * Una pestaña de `<UITabs>`.
 * @since 1.8.0
 * @example
 * ```ts
 * const items: UITabsItem<'account' | 'team'>[] = [{ value: 'account', label: 'Cuenta' }, { value: 'team', label: 'Equipo', disabled: true }]
 * ```
 */
export interface UITabsItem<Value extends string = string> {
	/** Identifica la pestaña: es el valor del modelo y el nombre de su snippet, `panel-<value>`. */
	readonly value: Value
	/** Texto de la pestaña, salvo que el snippet `tab` pinte otra cosa. */
	readonly label: string
	/** No se puede elegir, y las flechas la saltan. */
	readonly disabled?: boolean
}

/**
 * Snippets de `<UITabs>`: `panel-<value>` es el contenido de una pestaña y `panel`, el de las que no
 * tienen el suyo. `tab` sustituye el texto de cada pestaña.
 * @since 1.8.0
 * @example
 * ```html
 * <UITabs bind:items="items"><snippet name="panel-account">Tu cuenta</snippet></UITabs>
 * ```
 */
export interface TabsSnippets<Value extends string = string> {
	/** El contenido de la pestaña con ese `value`. */
	[value: `panel-${string}`]: []
	/** Contenido de las pestañas sin su propio `panel-<value>`. */
	panel?: [item: UITabsItem<Value>]
	/** Contenido de cada pestaña; sin él, su `label`. */
	tab?: [item: UITabsItem<Value>]
	/**
	 * Lo que se pinta en un panel mientras su contenido carga (un componente de dentro con `await useApi(…)`), en lugar
	 * de un esqueleto. Cada panel espera por separado.
	 *
	 * @since 2.2.0
	 */
	loading?: []
	/**
	 * Lo que se pinta en un panel cuando su contenido no se pudo cargar, con el error y `retry`, que vuelve a cargarlo; sin
	 * él, un aviso con «Reintentar».
	 *
	 * @since 2.2.0
	 */
	error?: [error: Error, retry: () => void]
}

/**
 * Props de `<UITabs>`, pestañas que cambian un panel de la misma página: `tablist`, `tab` y `tabpanel`,
 * con flechas, `Inicio` y `Fin`. El modelo por defecto es el `value` elegido; sin él, la primera pestaña
 * habilitada. Para pestañas que cambian de ruta, usa `<UINavigationTabs>`, que son enlaces. `on:change(value)` avisa
 * de la pestaña que elige el lector y `on:shown(value)`, cuando el panel nuevo ya es visible (sin `hidden`, y puede
 * recibir el foco), también si el modelo cambió desde código: en un formulario por pasos, ahí se enfoca el campo con
 * error. Si el modelo cambia varias veces seguidas, sólo avisa de la pestaña que queda visible, y no lo hace con la
 * del primer render. Un panel con contenido que carga espera por separado, con los snippets `loading` y `error`, y con
 * `lazy` no lo monta hasta que se visita.
 * @since 1.8.0
 * @example
 * ```html
 * <UITabs model="tab" label="Ajustes" bind:items="[{ value: 'account', label: 'Cuenta' }, { value: 'team', label: 'Equipo' }]">
 *   <snippet name="panel-account">Tu cuenta</snippet>
 *   <snippet name="panel-team">Tu equipo</snippet>
 * </UITabs>
 * ```
 */
export type UITabsProps<Value extends string = string> = UIThemeProps<
	typeof tabsTheme,
	{
		/** Las pestañas, en orden. */
		readonly items: readonly UITabsItem<Value>[]
		/** `aria-label` de la lista de pestañas. */
		readonly label?: string
		/** `aria-labelledby` de la lista de pestañas, si un título visible ya la nombra. */
		readonly labelledBy?: string
		/** Clases del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
		/** `id` del elemento raíz. */
		readonly id?: string
		/**
		 * Monta el contenido de cada panel la primera vez que se visita, en lugar de con la página, y lo conserva al cambiar
		 * de pestaña. Lo que carga (`await useApi(…)` en un componente del panel) se pide entonces, con el snippet `loading`
		 * mientras llega. Sin ella, todos los paneles van en el HTML del servidor.
		 *
		 * @since 2.2.0
		 * @example `<UITabs model="tab" lazy bind:items="items"><snippet name="panel-team"><TeamMembers /></snippet></UITabs>`
		 */
		readonly lazy?: boolean
		/**
		 * Milisegundos que espera antes de pintar `loading`, para que una carga rápida no parpadee; 0 por defecto.
		 *
		 * @since 2.2.0
		 */
		readonly loadingDelay?: number
	}
>
