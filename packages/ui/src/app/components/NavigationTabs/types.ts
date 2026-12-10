import type { UINavigationLink } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { UIBadgeColor } from '../Badge/types'
import type { navigationTabsTheme, UINavigationTabsRadius } from './theme'

/**
 * Una pestaña de `<UINavigationTabs>`: un enlace con un contador opcional junto al texto.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const item: UINavigationTabsItem = { label: 'Traducidas', href: '/translations?status=translated', badge: '12', badgeColor: 'success', badgeDot: true }
 * ```
 */
export type UINavigationTabsItem = UINavigationLink & {
	/** Contador o dato breve, en un `<UIBadge>` junto al texto. */
	readonly badge?: string
	/** Color del contador; `"neutral"` por defecto. */
	readonly badgeColor?: UIBadgeColor
	/** Añade el punto de color al contador. */
	readonly badgeDot?: boolean
}

/**
 * Props de `<UINavigationTabs>`: enlaces entre páginas con aspecto de pestañas, con `aria-current` y un
 * indicador que se desplaza con CSS. Son navegación, no un `tablist`: cada uno lleva a otra URL.
 * `layout="segmented"` da a la fila la forma de un `<UIRadioGroup layout="segmented">`, para filtros en
 * la URL, sin indicador: varias filas conviven en una página sin repetir su View Transition. El evento
 * `select` recibe el clic y la pestaña; `event.preventDefault()` cancela la navegación. `ui` añade
 * clases a sus slots: `base`, `link` e `indicator`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UINavigationTabs bind:items="[{ label: 'Hoy', to: '/metrics' }, { label: 'Mes', to: '/metrics/month' }]" current="/metrics" />
 * <UINavigationTabs layout="segmented" label="Rango" bind:items="[{ label: '7 días', href: '?days=7', current: true }]" />
 * ```
 */
export type UINavigationTabsProps = UIThemeProps<
	typeof navigationTabsTheme,
	{
		/** Enlaces. */
		readonly items: readonly UINavigationTabsItem[]
		/**
		 * Disposición: una fila subrayada (`underline`, por defecto) o un control segmentado (`segmented`).
		 *
		 * @since 1.12.0 sustituye a `variant`, que queda para el tratamiento visual del catálogo.
		 */
		readonly layout?: 'underline' | 'segmented'
		/**
		 * Radio de la pista de `layout="segmented"`, de `none` a `full`, que heredan los enlaces; `"lg"` por defecto.
		 *
		 * @since 1.18.0
		 */
		readonly radius?: UINavigationTabsRadius
		/** Ruta actual, para marcar el enlace con `aria-current="page"`. */
		readonly current?: string
		/** `aria-label` de la navegación. */
		readonly label?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
