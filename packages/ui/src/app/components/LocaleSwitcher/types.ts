import type { UILinkTarget } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { localeSwitcherTheme } from './theme'

/**
 * Un idioma de `<UILocaleSwitcher>` y `<UILocaleSuggestion>`. Es sólo presentación: la aplicación
 * calcula `href` (o `to`) y guarda la elección.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const items: UILocaleItem[] = [
 * 	{ code: 'es', label: 'Español', href: '/guia', current: true },
 * 	{ code: 'en', label: 'English', href: '/en/guide' },
 * ]
 * ```
 */
export type UILocaleItem = UILinkTarget & {
	/** Código del idioma: va en `hreflang` y `lang`, y es el texto visible del selector. */
	readonly code: string
	/** Nombre del idioma, en ese idioma. */
	readonly label: string
	/** Es el idioma de la página. */
	readonly current?: boolean
}

/**
 * Props de `<UILocaleSwitcher>`: enlaces reales a esta página en cada idioma, sin enrutado ni cookie.
 * Con menos de dos idiomas no pinta nada. `ui` añade clases a sus slots: `base` y `link`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UILocaleSwitcher bind:items="i18n.pageLocales().map(toItem)" />
 * ```
 */
export type UILocaleSwitcherProps = UIThemeProps<
	typeof localeSwitcherTheme,
	{
		/** Idiomas. */
		readonly items: readonly UILocaleItem[]
		/** `aria-label` de la navegación. */
		readonly label?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
