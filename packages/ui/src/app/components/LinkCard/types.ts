import type { UIAnchorAttributes, UIForwardedAttributes, UILinkTargetProps } from '../../types/action'
import type { UIThemeProps } from '../../types/theme'
import type { UICardColor, UICardElevation, UICardRadius, UICardVariant } from '../Card/theme'
import type { UILinkAnchorProps, UILinkRouteProps } from '../Link/types'
import type { linkCardTheme } from './theme'

/**
 * Props de `<UILinkCard>`, una superficie enlazada. Recibe `href` (cualquier URL) o `to` (una ruta
 * de la aplicación con `params` y `search` tipados, que navega con `<MeekoLink>`), como `<UILink>`:
 * los dos a la vez son un error de tipos, y con `to` el `href` pasa por los resolvedores de enlaces
 * de la aplicación, así que con `@meekojs/i18n` apunta al idioma del documento o al de `hreflang`.
 * `title` es el texto principal de la card, no el atributo HTML; los demás atributos llegan al `<a>`.
 * Su aspecto es la receta `linkCardTheme` de `@meekojs/ui/theme`, con los `variant`, `color`, `radius` y
 * `elevation` de `<UICard>` y sus mismos valores por defecto (`surface`, `neutral` y radio `lg`), más los
 * estados del puntero. `ui` añade clases a sus slots: `base`, `title` y `description`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UILinkCard to="/theming" title="Personalización" description="Conecta los tokens con tu marca." />
 * <UILinkCard to="/users/[id]" bind:params="{ id: user.id }" bind:title="user.name" />
 * <UILinkCard href="https://github.com/meekojs/meeko" target="_blank" title="GitHub" />
 * ```
 */
export type UILinkCardProps = (UILinkAnchorProps | UILinkRouteProps) &
	UILinkTargetProps &
	UIAnchorAttributes &
	Omit<UIForwardedAttributes, 'title'> &
	UIThemeProps<
		typeof linkCardTheme,
		{
			/** Tratamiento visual, como en `<UICard>`; `"surface"` por defecto. */
			readonly variant?: UICardVariant
			/** Color semántico, como en `<UICard>`; `"neutral"` por defecto. */
			readonly color?: UICardColor
			/** Radio del contorno, de `none` a `full`; `"lg"` por defecto. */
			readonly radius?: UICardRadius
			/** Sombra, de `none` a `2xl`. */
			readonly elevation?: UICardElevation
			/** Texto principal de la card. */
			readonly title: string
			/** Texto de apoyo, bajo el título. */
			readonly description?: string
			/** Clases adicionales del `<a>`; equivale a `ui.base`. */
			readonly class?: string
		}
	>
