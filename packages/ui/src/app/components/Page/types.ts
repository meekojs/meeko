import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { pageTheme } from './theme'

/**
 * Disposición de `<UIPage>` y `<UIPageHeader>`: `docs` tiene navegación, artículo e índice; `dashboard`,
 * navegación opcional y un área ancha; `landing` deja el ancho a cada sección. Desde 1.18.0, `UIPage` es la estructura
 * interior de una página de documentación (`docs`): `dashboard` y `landing` están en desuso a favor de
 * `UILayoutDashboard` y `UILayoutLanding`, y siguen funcionando igual.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const layout: UIPageLayout = 'dashboard'
 * ```
 */
export type UIPageLayout =
	| 'docs'
	/** @deprecated Usa `UILayoutDashboard`: el armazón de un panel con cabecera, barra lateral y zona de contenido. */
	| 'dashboard'
	/** @deprecated Usa `UILayoutLanding`: el armazón de una página de marketing con cabecera, secciones y pie. */
	| 'landing'

/**
 * Props de `<UIPage>`, la estructura de una página: enlace para saltar al contenido, un único `<main>`
 * enfocable (`#contenido` por defecto) y las zonas `header`, `notices`, `bar`, `sidebar`, `aside` y
 * `footer` como snippets. `sidebar` y `aside` se ocultan en pantallas estrechas: `bar` es la barra que
 * entonces lleva el `<UIDrawer>`. Los demás atributos, como `lang` y `dir`, llegan a la raíz. `ui` añade clases
 * a sus slots: `base`, `skip`, `notices`, `bar`, `body`, `sidebar`, `main` y `aside`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIPage layout="docs">
 * 	<snippet name="header"><UIHeader bind:brand="brand" /></snippet>
 * 	<snippet name="sidebar"><UINavigationTree bind:groups="groups" /></snippet>
 * 	<article>…</article>
 * </UIPage>
 * ```
 */
export type UIPageProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof pageTheme,
		{
			/** Reparto de las columnas: `docs`, o `dashboard` y `landing`, que están en desuso a favor de `UILayoutDashboard` y `UILayoutLanding`. */
			readonly layout?: UIPageLayout
			/** `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto. */
			readonly mainId?: string
			/** Idioma del contenido de `<main>`, cuando no es el del documento. */
			readonly mainLang?: string
			/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
			readonly skipLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
