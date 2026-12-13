import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { PopoverPlacement } from '../Popover/types'
import type { accountSwitcherTheme } from './theme'

/**
 * Una cuenta (empresa, equipo, espacio de trabajo, restaurante) de `<UIAccountSwitcher>`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const account: UIAccount = { value: 'acme', label: 'Acme', description: 'Plan Pro', image: '/acme.png' }
 * ```
 */
export interface UIAccount {
	/** Identificador de la cuenta. */
	readonly value: string
	/** Nombre visible; da las iniciales si no hay `image`. */
	readonly label: string
	/** Segunda línea: el plan, el rol. */
	readonly description?: string
	/** URL de su logotipo; sin ella, sus iniciales. */
	readonly image?: string
	/** Se ve en la lista, pero no se puede elegir. */
	readonly disabled?: boolean
}

/**
 * Props de `<UIAccountSwitcher>`, el selector de la cuenta u organización con la que trabaja la aplicación, para el lateral
 * de un panel. Una fila dice cuál es la cuenta en uso (`current`: foto, nombre y una segunda línea) y abre un panel con las
 * cuentas (`items`), la que está en uso marcada con `aria-current`. Elegir otra emite `choose` con ella y cierra el panel;
 * cambiar de cuenta es cosa de la aplicación, que actualiza `current`. Elegir la que ya está en uso sólo cierra el panel.
 *
 * Con `searchFrom` cuentas o más (8 por defecto) el panel pone un campo de búsqueda, que filtra por nombre y segunda línea sin
 * distinguir mayúsculas ni tildes. La lista puede cargarse al abrir: con `loadOnOpen`, el panel emite `load` al abrirse si aún
 * no hay cuentas o si la carga falló, y la aplicación responde con `loading`, `items` o `error`. `loading` pinta una nota de
 * carga mientras no hay cuentas (con cuentas, la lista se anuncia ocupada), `error` un aviso con un botón que emite `load` de
 * nuevo, y sin cuentas dice que no hay ninguna. Con `createLabel` el panel acaba en una acción, que emite `create`. Las
 * flechas, `Inicio` y `Fin` mueven el foco por la lista, Escape cierra el panel y devuelve el foco a la fila. `ui` añade clases
 * a sus slots: `base`, `trigger`, `text`, `name`, `description`, `icon`, `popover`, `panel`, `search`, `list`, `item`, `option`, `check`,
 * `status` y `action`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIAccountSwitcher
 * 	bind:current="workspace.value"
 * 	bind:items="workspaces.value"
 * 	loadOnOpen
 * 	bind:loading="loading.value"
 * 	createLabel="Crear espacio"
 * 	on:load="loadWorkspaces"
 * 	on:choose="(account) => switchTo(account.value)"
 * 	on:create="() => (creating.value = true)"
 * />
 * ```
 */
export type UIAccountSwitcherProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof accountSwitcherTheme,
		{
			/** La cuenta en uso, la que dice la fila; sin ella, la fila pide elegir una. No hace falta que esté en `items`, que puede cargarse al abrir. */
			readonly current?: UIAccount
			/** Las cuentas, en orden. */
			readonly items?: readonly UIAccount[]
			/** Para qué es el selector: nombre accesible del panel, que sigue al de la fila; por defecto, `accountSwitcher.label` de los mensajes. */
			readonly label?: string
			/** Cuántas cuentas hacen falta para poner el campo de búsqueda; `8` por defecto. Con `0` está siempre y con `Infinity` nunca. */
			readonly searchFrom?: number
			/** Nombre accesible y texto de ayuda del campo de búsqueda; por defecto, `accountSwitcher.search` de los mensajes. */
			readonly searchLabel?: string
			/** Pide la lista al abrir el panel: emite `load` si aún no hay cuentas o si la carga falló; `false` por defecto. */
			readonly loadOnOpen?: boolean
			/** Hay una carga en curso: sin cuentas, el panel dice que carga; con ellas, la lista se anuncia ocupada. */
			readonly loading?: boolean
			/** La carga falló: `true` pinta el texto de `accountSwitcher.error` y una cadena, ese texto. Su botón vuelve a emitir `load`. */
			readonly error?: boolean | string
			/** Texto sin cuentas; por defecto, `accountSwitcher.empty` de los mensajes, o `accountSwitcher.noResults` con una búsqueda. */
			readonly emptyText?: string
			/** Texto de la acción final («Crear espacio»); sin él, el panel no la tiene. Emite `create`. */
			readonly createLabel?: string
			/** Texto de la fila sin `current`; por defecto, `accountSwitcher.placeholder` de los mensajes. */
			readonly placeholder?: string
			/** Dónde se abre el panel respecto a la fila; `"bottom-start"` por defecto. */
			readonly placement?: PopoverPlacement
			/** Deshabilita la fila. */
			readonly disabled?: boolean
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
