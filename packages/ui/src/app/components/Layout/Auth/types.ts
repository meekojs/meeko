import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../../Container/types'
import type { layoutAuthTheme } from './theme'

/** Disposición de `<UILayoutAuth>`: el formulario centrado en la ventana, o en una mitad con un panel en la otra. */
export type UILayoutAuthLayout = 'centered' | 'split'

/** Lado del panel `aside` de `<UILayoutAuth>` con `layout="split"`. */
export type UILayoutAuthAsideSide = 'start' | 'end'

/** Superficie del formulario de `<UILayoutAuth>`: sin marco, o sobre una tarjeta. */
export type UILayoutAuthVariant = 'plain' | 'card'

/** Alineación del texto de la marca, el encabezado y el pie de `<UILayoutAuth>`. */
export type UILayoutAuthAlign = 'start' | 'center'

/**
 * Props de `<UILayoutAuth>`, el armazón de las pantallas de acceso: iniciar sesión, registro, recuperar la contraseña,
 * verificación y un onboarding de un paso. La página mide al menos la altura de la ventana y tiene un único `<main>`
 * enfocable (`#contenido` por defecto, con su enlace para saltar) con el formulario centrado, en vertical y en
 * horizontal, en una columna estrecha; si el formulario es más alto que la ventana, la columna crece y la página se
 * desplaza.
 *
 * Los snippets son `brand` (la marca sobre el formulario), `heading` (el título y la descripción de la pantalla: un
 * `<UISectionHeader>` o un `<h1>` propio), el snippet por defecto (el formulario), `footer` (bajo el formulario: el
 * enlace a registro o a iniciar sesión, los términos), `header` (una franja arriba de la columna, por ejemplo
 * «Volver al sitio» y el selector de idioma o de tema; sin landmark propio) y `aside` (sólo con `layout="split"`). El
 * orden del documento es cabecera, marca, encabezado, formulario, pie y panel, sea cual sea `asideSide`.
 *
 * Con `layout="split"`, desde el punto de ruptura `desktop` la página son dos mitades a toda la altura: el formulario
 * centrado en la suya y, en la otra, el `<aside>` (una imagen, una cita, las ventajas del producto), que queda fijo a la
 * altura de la ventana si el formulario es más alto. Por debajo de `desktop` el panel se oculta y la pantalla es la de
 * `centered`. `asideSide` elige el lado del panel (`end` por defecto) sin cambiar el orden del documento.
 *
 * `variant="card"` pone la marca, el encabezado y el formulario sobre la superficie de una `<UICard>` (su receta,
 * `cardTheme`) y el fondo de la página en la superficie tenue de `<UISection variant="muted">`; el pie queda fuera de la
 * tarjeta, debajo. `width` es el ancho máximo de la columna del formulario, con los pasos de `<UIContainer>` (el menor,
 * `sm`, mide 40rem); sin él es la variable `--ui-layout-auth-width`, de 26rem por defecto, que una aplicación puede
 * declarar. `gutter` es el margen lateral mínimo y `align` la alineación de la marca, el encabezado y el pie.
 *
 * `mainId`, `mainLang` y `skipLabel` son los de `<UILayoutLanding>`. Los demás atributos, como `lang` y `dir`, llegan a
 * la raíz. `ui` añade clases a sus slots: `base`, `skip`, `header`, `main`, `column` (la columna del formulario),
 * `panel` (lo que agrupa marca, encabezado y formulario: la tarjeta con `variant="card"`), `brand`, `heading`,
 * `content`, `footer` y `aside`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UILayoutAuth variant="card">
 * 	<snippet name="brand"><UILink href="/">Meeko</UILink></snippet>
 * 	<snippet name="heading"><h1>Iniciar sesión</h1></snippet>
 * 	<form>…</form>
 * 	<snippet name="footer">¿No tienes cuenta? <UILink href="/registro">Regístrate</UILink></snippet>
 * </UILayoutAuth>
 * ```
 */
export type UILayoutAuthProps = Omit<ElementAttributes<'div'>, 'class'> &
	Omit<
		UIThemeProps<
			typeof layoutAuthTheme,
			{
				/** Disposición: `centered` (el formulario en la ventana) o `split` (dos mitades desde `desktop`, con el snippet `aside`); `"centered"` por defecto. */
				readonly layout?: UILayoutAuthLayout
				/** Lado del panel `aside` con `layout="split"`: `start` o `end`; `"end"` por defecto. Sólo cambia las columnas, no el orden del documento. */
				readonly asideSide?: UILayoutAuthAsideSide
				/** Superficie del formulario: `plain` o `card` (una tarjeta sobre un fondo tenue, con el pie fuera); `"plain"` por defecto. */
				readonly variant?: UILayoutAuthVariant
				/** Ancho máximo de la columna del formulario, el de `<UIContainer>`; sin él, `--ui-layout-auth-width` (26rem). */
				readonly width?: UIContainerSize
				/** Margen lateral mínimo, el de `<UIContainer>`; `"md"` por defecto. */
				readonly gutter?: UIContainerGutter
				/** Alineación del texto de la marca, el encabezado y el pie: `start` o `center`; `"center"` por defecto. */
				readonly align?: UILayoutAuthAlign
				/** `id` del `<main>`, destino del enlace para saltar; `"contenido"` por defecto. */
				readonly mainId?: string
				/** Idioma del contenido de `<main>`, cuando no es el del documento. */
				readonly mainLang?: string
				/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
				readonly skipLabel?: string
				/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
				readonly class?: string
			}
		>,
		'split'
	>
