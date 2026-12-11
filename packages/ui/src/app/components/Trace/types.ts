import type { ElementAttributes } from '@meekojs/meeko'

import type { UILinkTargetProps } from '../../types/action'
import type { UIThemeProps } from '../../types/theme'
import type { UIIconName } from '../IconButton/types'
import type { UILinkAnchorProps, UILinkOptionalRouteProps, UILinkRouteProps } from '../Link/types'
import type { traceTheme, UITraceStatus } from './theme'

export type { UITraceStatus }

/** Un paso de `<UITrace>` sin destino: su título no es un enlace. */
interface UITraceStaticProps {
	readonly href?: undefined
	readonly to?: undefined
	readonly params?: undefined
	readonly search?: undefined
	readonly resolve?: undefined
}

/**
 * Lo que tiene cualquier paso de un `<UITrace>`: su `id` (la clave de la lista), el título, la descripción, el estado y el
 * icono. El destino (`href` o `to`) está en {@link UITraceItem}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const step: UITraceItemBase = { id: 'search', title: 'Buscar en la web', description: '3 fuentes', status: 'done' }
 * ```
 */
export interface UITraceItemBase {
	/** Identificador único del paso: la clave de la lista, y el que recibe el evento. */
	readonly id: string
	/** Título del paso. */
	readonly title: string
	/** Texto de apoyo, bajo el título. */
	readonly description?: string
	/**
	 * Estado: `pending` (espera), `running` (en curso), `done` (completado) o `error`. Sin él, el paso es neutro, sin
	 * estado ni texto accesible, como una fuente consultada.
	 */
	readonly status?: UITraceStatus
	/** Icono del marcador: el nombre de un icono del paquete o el trazo `d` de un `<path>` en una rejilla de 16 por 16. Sin él, el del estado. */
	readonly icon?: UIIconName | (string & {})
	/**
	 * El paso se pliega y tiene detalle: el texto, o `true` para pintar el snippet `detail` con el paso. Con un detalle,
	 * el título es el resumen de un `<details>` nativo; el destino (`href`, `to` o `openable`) pasa a un botón a su lado.
	 */
	readonly detail?: string | true
	/** El detalle empieza abierto. El estado no se controla: lo lleva el `<details>` nativo y el evento `toggle` lo cuenta. */
	readonly open?: boolean
	/** El título es un botón que emite `open` con el paso. Con `href` o `to`, el título es un enlace. */
	readonly openable?: boolean
}

/**
 * Un paso de `<UITrace>`: un `id`, un título y, opcionalmente, descripción, estado, icono, detalle plegable y destino.
 * Con `href` (cualquier URL) o `to` (una ruta de la aplicación con `params` y `search` tipados) el título es un enlace.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const steps: readonly UITraceItem[] = [
 * 	{ id: 'plan', title: 'Planificar', status: 'done', detail: 'Tres pasos: buscar, leer y resumir.' },
 * 	{ id: 'read', title: 'Leer la documentación', status: 'running', href: 'https://example.com/docs', target: '_blank' },
 * ]
 * ```
 */
export type UITraceItem = UITraceItemBase & Omit<UILinkTargetProps, 'download'> & (UILinkAnchorProps | UILinkRouteProps | UILinkOptionalRouteProps | UITraceStaticProps)

/**
 * Snippets de `<UITrace>`: `detail` pinta el contenido plegable de un paso con `detail: true`, con el paso como argumento.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UITrace bind:items="steps">
 * 	<snippet name="detail" params="step"><pre>{calls[step.id]}</pre></snippet>
 * </UITrace>
 * ```
 */
export interface TraceSnippets {
	/** El detalle de un paso con `detail: true`, dentro de su `<details>`: una llamada, una respuesta, un texto largo. */
	detail?: [item: UITraceItem]
}

/**
 * Props de `<UITrace>`, la lista de pasos de un proceso en forma de línea de tiempo: el razonamiento de un asistente, las
 * llamadas a herramientas, las fuentes consultadas o las etapas de un despliegue. Es un `<ol>`, porque el orden importa, y
 * cada paso tiene su marcador (un icono según su `status` o el suyo propio, `icon`), su título, su descripción, y una línea
 * que lo une con el siguiente. El estado es también texto accesible: cada título lleva «Completado» o «Error» oculto, no
 * sólo un color o un icono, y el paso en curso tiene `aria-current="step"`. Una región `role="status"` oculta resume el
 * proceso cuando cambia (el paso en curso, el que falla o que ha terminado), no cada línea. Con `prefers-reduced-motion`
 * el paso en curso no gira.
 *
 * Un paso con `detail` se pliega: es un `<details>` nativo, que se abre con el teclado y sin JavaScript, con el texto del
 * detalle o, con `detail: true`, el snippet `detail`. Un paso con `href` o `to` tiene un enlace en el título, y con
 * `openable`, un botón que emite `open`; si además tiene detalle, el título es el resumen y el destino pasa a un botón de
 * icono a su lado. Su aspecto es la receta `traceTheme` de `@meekojs/ui/theme`; `ui` añade clases a sus slots: `base`,
 * `list`, `item`, `rail`, `marker`, `line`, `body`, `row`, `title`, `link`, `description`, `summary`, `chevron`, `detail`,
 * `action` y `live`. Los demás atributos, como `id`, llegan a la raíz.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UITrace bind:items="steps" label="Razonamiento">
 * 	<snippet name="detail" params="step"><pre>{calls[step.id]}</pre></snippet>
 * </UITrace>
 * ```
 */
export type UITraceProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof traceTheme,
		{
			/** Los pasos, en orden. Cada uno lleva `id`, `title` y, opcionalmente, `description`, `status`, `icon`, `detail`, `open`, `openable` y un destino (`href` o `to`). */
			readonly items: readonly UITraceItem[]
			/** Nombre accesible de la lista de pasos (`aria-label`); por defecto, el mensaje `trace.label`. */
			readonly label?: string
			/** `aria-labelledby` de la lista, si un título visible ya la nombra; sustituye a `label`. */
			readonly labelledBy?: string
			/** Anuncia el resumen del proceso en una región de estado oculta; `true` por defecto. */
			readonly announce?: boolean
			/** Clases adicionales de la raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
