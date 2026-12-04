import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { messageTheme, UIMessageAlign, UIMessageStatus, UIMessageTimeFormat } from './theme'

export type { UIMessageAlign, UIMessageStatus, UIMessageTimeFormat }

/**
 * Snippets de `<UIMessage>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIMessage author="Ana" time="2026-12-04T14:03:00Z">
 * 	<UIBubble>Hola</UIBubble>
 * 	<snippet name="actions"><UICopyButton iconOnly value="Hola" /></snippet>
 * </UIMessage>
 * ```
 */
export interface MessageSnippets {
	/** El contenido: normalmente una o varias `<UIBubble>` (o un `<UIBubbleGroup>`). */
	default?: []
	/** El avatar, en lugar del `<UIAvatar>` de `author` y `avatar`. */
	avatar?: []
	/** Más contenido en la cabecera, tras el nombre y la hora: una insignia, un rol. */
	header?: []
	/** Contenido libre en el pie, tras el estado. */
	footer?: []
	/** Las acciones del pie (`<UICopyButton iconOnly>`, `<UIIconButton>`): aparecen al señalar o enfocar el mensaje y, en una pantalla táctil, siempre. */
	actions?: []
}

/**
 * Props de `<UIMessage>`, el diseño de un mensaje de una conversación: un avatar, una cabecera con el nombre y la hora, el
 * contenido (normalmente una o varias `<UIBubble>`) y un pie con el estado de entrega y las acciones. `align` lo pone en el
 * lado de su autor: `start` para los demás y `end` para el propio mensaje.
 *
 * Semántica: es un `<article>`, la unidad autocontenida que pide el patrón _feed_ de WAI-ARIA, nombrado por su autor
 * (`aria-labelledby`) o por `label` si no hay nombre. No añade `role="list"` ni `role="log"`: el historial es un único
 * `role="log"` (una región viva educada que anuncia lo que se añade al final), que va en el contenedor
 * —`<UIMessageScroller>`—, no en cada mensaje. Con `continued` el mensaje sigue a otro del mismo autor: no repite el avatar y
 * deja la cabecera sólo para los lectores de pantalla. La hora es un `<time datetime>` formateado con `Intl` en el idioma del
 * documento (`timeFormat`: `time`, `date`, `datetime` o `relative`); el servidor la escribe en UTC (o en `timeZone`) y el
 * navegador la corrige al hidratar, así que pasa `timeZone` si importa verla bien antes. Las acciones esperan invisibles
 * pero alcanzables hasta que el puntero o el foco entran en el mensaje. Los demás atributos, como `id` o `aria-posinset`,
 * llegan al `<article>`. `ui` añade clases a sus slots: `base`, `avatar`, `body`, `header`, `author`, `time`, `content`,
 * `footer`, `status` y `actions`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIMessage author="Ana Pérez" time="2026-12-04T14:03:00Z" status="read" align="end">
 * 	<UIBubble variant="primary" align="end">¿Nos vemos a las cinco?</UIBubble>
 * 	<snippet name="actions"><UICopyButton iconOnly value="¿Nos vemos a las cinco?" /></snippet>
 * </UIMessage>
 * ```
 */
export type UIMessageProps = Omit<ElementAttributes<'article'>, 'class'> &
	UIThemeProps<
		typeof messageTheme,
		{
			/** Lado del autor: `start` o `end`; `"start"` por defecto. */
			readonly align?: UIMessageAlign
			/** Nombre del autor: se ve en la cabecera, da las iniciales del avatar y nombra el artículo. */
			readonly author?: string
			/** URL de la foto del avatar; sin ella, las iniciales de `author`. */
			readonly avatar?: string
			/** Fecha y hora del mensaje, en ISO 8601 (`2026-12-04T14:03:00Z`) o un `Date`. */
			readonly time?: string | Date
			/** Cómo se escribe `time`: `time` (por defecto), `date`, `datetime` o `relative` («hace 5 minutos»; se calcula al hidratar). */
			readonly timeFormat?: UIMessageTimeFormat
			/** Zona horaria IANA con la que se escribe `time` (`Europe/Madrid`); sin ella, UTC en el servidor y la del navegador al hidratar. */
			readonly timeZone?: string
			/** Estado de entrega, para el propio mensaje: `sending`, `sent`, `delivered`, `read` o `failed`. Se escribe en el pie. */
			readonly status?: UIMessageStatus
			/** Mensaje que sigue a otro del mismo autor: sin avatar (deja su hueco) y con la cabecera sólo para los lectores de pantalla. */
			readonly continued?: boolean
			/** Nombre accesible del artículo cuando no hay `author`. */
			readonly label?: string
			/** Clases adicionales del `<article>`; equivale a `ui.base`. */
			readonly class?: string
		}
	>
