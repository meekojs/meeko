import type { UIForwardedAttributes } from '../../types/action'
import type { UIThemeProps } from '../../types/theme'
import type { IconPath, IconReference, icons } from '../../utils/icons'
import type { UIBadgeColor } from '../Badge/theme'
import type { UIButtonAnchorProps, UIButtonNativeProps, UIButtonRouteProps, UIToggleLinkState, UIToggleState } from '../Button/types'
import type { PopoverPlacement } from '../Popover/types'
import type { iconButtonTheme, IconButtonThemeProps } from './theme'

/**
 * Nombre de un icono propio del paquete para `<UIIconButton icon>`: los trazos que pintan sus componentes, en
 * una rejilla de 16 por 16 (`close`, `menu`, `check`, `info`…).
 *
 * @since 1.10.0
 * @example
 * ```ts
 * const icon: UIIconName = 'close'
 * ```
 */
export type UIIconName = keyof typeof icons

/**
 * El icono de un ítem de `<UIMenu>` o `<UISidebar>`: el nombre de un icono del paquete ({@link UIIconName}), un trazo `d`
 * de un `<path>` en una rejilla de 16 por 16 (empieza por `M` o `m`) o, para pintarlo en el snippet `icon`, el nombre de
 * un icono de una colección de `@meekojs/icon` (`lucide:pencil`). Cualquier otra cadena, como `pencil`, no compila. Las props `icon` de
 * esos componentes siguen admitiendo cualquier cadena; este tipo sirve para tipar los datos de la aplicación.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const icons: UIItemIcon[] = ['close', 'M8 3v10M3 8h10', 'lucide:pencil']
 * ```
 */
export type UIItemIcon = UIIconName | IconPath | IconReference

/**
 * Props de `<UIIconButton>`, una acción de sólo icono con las tres formas de `<UIButton>`: con `to` navega a
 * una ruta de la aplicación, con `href` es un `<a>` y sin ninguno es un `<button>` (`type`, `disabled` y, para
 * un conmutador, `pressed`). `label` es obligatorio: es su nombre accesible (`aria-label`) y el texto de su
 * tooltip, que no se anuncia como descripción para no leerlo dos veces; `tooltip="false"` lo quita cuando el
 * contexto ya explica la acción. `badge` pone una insignia (un número o un punto) sobre su esquina. El icono es `icon`, el nombre de un icono del paquete ({@link UIIconName}) o el
 * trazo `d` de un `<path>` en una rejilla de 16 por 16, o el snippet `default`, con un `<svg aria-hidden="true">`
 * propio. Tiene los `variant`, `color`, `size`, `radius` y `elevation` de `<UIButton>` (receta `iconButtonTheme`) y,
 * sin ellos, es `ghost` y `neutral`. Es contenido de frase: vale dentro de un párrafo o de un encabezado. `ui`
 * añade clases a sus slots: `base` (el botón o el enlace; equivale a `class`), `icon`, `tooltip`, `badge`, `badgeCount` y `badgeDot`.
 *
 * @since 1.10.0
 * @example
 * ```html
 * <UIIconButton label="Cerrar" icon="close" on:click="close" />
 * <UIIconButton label="Fijar" bind:pressed="pinned.value" on:click="() => (pinned.value = !pinned.value)">
 *   <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12" /></svg>
 * </UIIconButton>
 * <UIIconButton label="Ajustes" to="/settings" variant="outline" size="sm" />
 * <UIIconButton label="Eliminar" color="danger" bind:loading="removing.value" icon="close" />
 * <UIIconButton label="Avisos" icon="info" bind:badge="unread.value" />
 * ```
 */
/**
 * El aspecto de `<UIIconButton>`, que `<UICopyButton>` comparte: los valores de su receta (`iconButtonTheme`),
 * declarados para que el editor y la documentación los describan.
 *
 * @since 1.15.0
 */
export interface UIIconButtonAppearance {
	/** Tratamiento visual: `solid`, `soft`, `surface`, `outline`, `subtle` o `ghost`; `"ghost"` por defecto. */
	readonly variant?: IconButtonThemeProps['variant']
	/**
	 * Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la
	 * superficie en la que está, como en `<UIButton>`; `"neutral"` por defecto.
	 */
	readonly color?: IconButtonThemeProps['color']
	/** Tamaño del control, de `xs` a `xl`; `"md"` por defecto. */
	readonly size?: IconButtonThemeProps['size']
	/** Radio del contorno, de `none` a `full`; `"md"` por defecto. */
	readonly radius?: IconButtonThemeProps['radius']
}

export type UIIconButtonProps = ((UIButtonAnchorProps & UIToggleLinkState) | (UIButtonNativeProps & UIToggleState) | (UIButtonRouteProps & UIToggleLinkState)) &
	Omit<UIForwardedAttributes, 'aria-label' | 'title'> &
	UIIconButtonAppearance & {
		/** Sombra, de `none` a `2xl`. */
		readonly elevation?: IconButtonThemeProps['elevation']
	} & UIThemeProps<
		typeof iconButtonTheme,
		{
			/** Nombre accesible del botón y texto de su tooltip. Obligatorio: el icono no se lee. */
			readonly label: string
			/** El nombre accesible es `label`. */
			readonly 'aria-label'?: never
			/** Nombre de un icono del paquete o trazo `d` de un `<path>` de 16 por 16; sin ella, el snippet `default`. */
			readonly icon?: UIIconName | (string & {})
			/** Con `false`, sin tooltip: el nombre accesible sigue siendo `label`. `true` por defecto. */
			readonly tooltip?: boolean
			/** Dónde se abre el tooltip; `"top"` por defecto. */
			readonly placement?: PopoverPlacement
			/** Ocupado: cambia el icono por el spinner, anuncia `aria-busy` y bloquea la activación sin quitarle el foco. */
			readonly loading?: boolean
			/**
			 * Insignia sobre la esquina del botón: un número (artículos del carrito, avisos sin leer) o `true` para un punto
			 * sin cifra. Con `0`, un número negativo, `false` o sin ella, no se pinta. Es decorativa (`aria-hidden`): el
			 * número llega a los lectores de pantalla en el nombre accesible, `"<label>, <número>"`, y no en el tooltip. El
			 * punto no dice nada por sí solo: nómbralo con `badgeLabel`. Se oculta mientras `loading`.
			 *
			 * @since 2.4.0
			 */
			readonly badge?: number | boolean
			/**
			 * Tope visual del número de `badge`: por encima se pinta `"<tope>+"` (`99+`); el nombre accesible conserva la
			 * cifra real. `99` por defecto.
			 *
			 * @since 2.4.0
			 */
			readonly badgeMax?: number
			/**
			 * Texto de la insignia para los lectores de pantalla, que se añade al nombre accesible tras `label`
			 * (`"Avisos, 3 sin leer"`) y sustituye al número. Obligatorio en la práctica con el punto (`badge` en `true`).
			 *
			 * @since 2.4.0
			 */
			readonly badgeLabel?: string
			/**
			 * Color de la insignia: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`;
			 * `"danger"` por defecto.
			 *
			 * @since 2.4.0
			 */
			readonly badgeColor?: UIBadgeColor
			/** Clases adicionales del botón o del enlace; equivale a `ui.base`. */
			readonly class?: string
		}
	>
