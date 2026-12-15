import type { UIThemeProps } from '../../types/theme'
import type { UIItemIcon } from '../IconButton/types'
import type { UIModalProps } from '../Modal/types'
import type { settingsModalTheme } from './theme'

/**
 * Una sección de `<UISettingsModal>`.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * const section: UISettingsSection = { value: 'security', label: 'Seguridad', description: 'Contraseña y sesiones abiertas.' }
 * ```
 */
export interface UISettingsSection<Value extends string = string> {
	/** Identifica la sección: es el valor del modelo `section` y el nombre de su snippet, `section-<value>`. */
	readonly value: Value
	/** Texto en la navegación y título de la sección. */
	readonly label: string
	/** Texto bajo el título de la sección. */
	readonly description?: string
	/**
	 * Trazo SVG de un icono decorativo, en una rejilla de 16 por 16, o el nombre de un icono del paquete (`globe`). Con el
	 * snippet `icon` es lo que ese snippet entienda, por ejemplo el nombre de un icono de `<UIIcon>` (`lucide:store`).
	 */
	readonly icon?: UIItemIcon | (string & {})
}

/**
 * Un grupo de secciones de `<UISettingsModal>`, con su título en la navegación.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * const group: UISettingsGroup = { title: 'Tu cuenta', sections: [{ value: 'account', label: 'Cuenta' }] }
 * ```
 */
export interface UISettingsGroup<Value extends string = string> {
	/** Título del grupo; en una pantalla estrecha sólo lo lee un lector de pantalla. */
	readonly title?: string
	/** Las secciones, en orden. */
	readonly sections: readonly UISettingsSection<Value>[]
}

/**
 * Snippets de `<UISettingsModal>`: `section-<value>` es el contenido de una sección y `section`, el de las que no tienen
 * el suyo. `icon` pinta el icono de cada sección que lleva `icon`.
 *
 * @since 2.1.0
 * @example
 * ```html
 * <UISettingsModal title="Configuración" model="open" bind:groups="groups">
 * 	<snippet name="icon" params="section"><UIIcon bind:name="iconName(section)" /></snippet>
 * 	<snippet name="section-account"><AccountSettings /></snippet>
 * </UISettingsModal>
 * ```
 */
export interface UISettingsModalSnippets<Value extends string = string> {
	/** El contenido de la sección con ese `value`. */
	[value: `section-${string}`]: []
	/** Contenido de las secciones sin su propio `section-<value>`. */
	section?: [section: UISettingsSection<Value>]
	/** El icono de una sección que lleva `icon`, en lugar del trazo SVG. */
	icon?: [section: UISettingsSection<Value>]
}

/**
 * Props de `<UISettingsModal>`, el modal de configuración de una aplicación: un `<UIModal>` ancho con la navegación de las
 * secciones (`groups`) a un lado y la sección elegida al otro, con su título y su descripción. En una pantalla estrecha la
 * navegación pasa a una fila que se desplaza, encima de la sección. El tamaño no cambia de una sección a otra.
 *
 * El modelo por defecto lo abre y lo cierra, y `model:section` es el `value` de la sección elegida: cámbialo para abrir el
 * modal en una concreta. Sin él, o con uno que no está en `groups` (un enlace viejo, un permiso retirado), se ve la primera.
 * Sólo se monta la sección que se ve, y ninguna hasta que el modal se abre: lo que el usuario escribió sin guardar se
 * pierde al cambiar de sección. `beforeSectionChange` puede preguntar antes y `keepMounted` conserva las visitadas. El evento `close` recibe el motivo, como en `<UIModal>`. `ui` añade clases a sus slots:
 * los de `<UIModal>` (`base`, `heading`, `title`, `description`, `close` y `body`), los de la navegación (`nav`, `group`,
 * `groupTitle`, `list`, `item`, `link`, `icon` y `label`) y los de la sección (`panel`, `panelHeading`, `panelTitle` y
 * `panelDescription`).
 *
 * @since 2.1.0
 * @example
 * ```html
 * <UISettingsModal title="Configuración" model="open" model:section="section" bind:groups="groups">
 * 	<snippet name="section-account"><AccountSettings /></snippet>
 * 	<snippet name="section-security"><SecuritySettings /></snippet>
 * </UISettingsModal>
 * ```
 */
export type UISettingsModalProps<Value extends string = string> = UIThemeProps<
	typeof settingsModalTheme,
	{
		/** Título y nombre accesible del diálogo. */
		readonly title: string
		/** Los grupos de secciones, en orden. Deja fuera las que el usuario no puede abrir. */
		readonly groups: readonly UISettingsGroup<Value>[]
		/** Descripción bajo el título, asociada mediante `aria-describedby`. */
		readonly description?: string
		/** Nombre accesible de la navegación; por defecto, `settingsModal.sections` de los mensajes. */
		readonly navLabel?: string
		/** Permite descartar con Escape; `true` por defecto. */
		readonly closeOnEscape?: boolean
		/** Permite descartar con un clic en el fondo; `true` por defecto. */
		readonly closeOnBackdrop?: boolean
		/** Se consulta antes de descartar el modal, como en `<UIModal>`: con `false`, sigue abierto. Para el cambio de sección está `beforeSectionChange`. */
		readonly beforeDismiss?: UIModalProps['beforeDismiss']
		/**
		 * Se consulta cuando el usuario elige otra sección, con su `value` y el de la actual: con `false`, o una promesa de
		 * `false`, sigue en la que está, por ejemplo porque tiene cambios sin guardar. Escribir tú el modelo `section` no la consulta.
		 *
		 * @since 2.2.0
		 * @example `<UISettingsModal title="Configuración" model="open" bind:groups="groups" bind:beforeSectionChange="() => !dirty.value || confirmDiscard()" />`
		 */
		readonly beforeSectionChange?: (next: Value, current: Value) => boolean | Promise<boolean>
		/**
		 * Conserva montadas las secciones ya visitadas, ocultas, también al cerrar el modal: lo escrito sin guardar sigue ahí al
		 * volver. Cada una se monta la primera vez que se ve.
		 *
		 * @since 2.2.0
		 */
		readonly keepMounted?: boolean
		/** Nombre accesible del botón de cierre; usa los mensajes de UI por defecto. */
		readonly closeLabel?: string
		/** Clases adicionales del `<dialog>`; equivale a `ui.base`. */
		readonly class?: string
	}
>
