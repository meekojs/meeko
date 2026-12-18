import type { TrustedHtml } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { codeBlockTheme } from './theme'

/**
 * Veredicto de un `<UICodeBlock>`: la forma correcta o el error que corrige.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const verdict: UICodeBlockVerdict = 'good'
 * ```
 */
export type UICodeBlockVerdict = 'bad' | 'good'

/**
 * Props de `<UICodeBlock>`: código con etiqueta, lenguaje, veredicto y botón de copiar. `html` recibe
 * un `<pre>` ya resaltado (Shiki, por ejemplo) y el snippet `default`, marcado propio; `code` es lo que
 * se copia. `mode="log"` es una salida de texto: `role="log"`, líneas partidas y sin botón por defecto.
 * Desde `2.4`, al copiar emite `copy` (el texto copiado) o `copyError` (el error), como `<UICopyButton>`.
 * `ui` añade clases a sus slots: `base`, `head` (la cabecera), `verdict`, `label`, `lang`, `copy`, `code`
 * (el `<pre>` que pinta desde `code`) y `content` (el que envuelve `html` o el snippet).
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UICodeBlock code="pnpm add @meekojs/ui" lang="sh" label="Instalación" />
 * <UICodeBlock bind:code="source" bind:html="highlighted" lang="ts" verdict="good" />
 * <UICodeBlock code="pnpm add @meekojs/ui" on:copy="() => track('copy_code')" />
 * ```
 */
export type UICodeBlockProps = UIThemeProps<
	typeof codeBlockTheme,
	{
		/** Texto del bloque y lo que se copia. Sin él, se copia el texto pintado. */
		readonly code?: string
		/** Un `<pre>` ya resaltado, en lugar de pintar `code`. */
		readonly html?: TrustedHtml
		/** Título del bloque. */
		readonly label?: string
		/** Lenguaje, junto al título. */
		readonly lang?: string
		/** Veredicto del ejemplo. */
		readonly verdict?: UICodeBlockVerdict
		/** Texto del veredicto. */
		readonly verdictLabel?: string
		/** Presentación; `"code"` por defecto. */
		readonly mode?: 'code' | 'log'
		/**
		 * Parte las líneas largas en lugar de desplazarlas en horizontal. Es independiente de `mode`: no cambia el
		 * rol ni el botón de copiar.
		 *
		 * @since 1.18.0
		 */
		readonly wrap?: boolean
		/** Muestra el botón de copiar; por defecto, salvo en `mode="log"`. */
		readonly copy?: boolean
		/** Texto del botón de copiar. */
		readonly copyLabel?: string
		/** Nombre accesible del botón de copiar, si el texto visible no basta. */
		readonly copyAriaLabel?: string
		/** Texto tras copiar. */
		readonly copiedLabel?: string
		/** Texto si la copia falla. */
		readonly copyFailedLabel?: string
		/** Idioma del botón de copiar y de su aviso, si no es el del documento. */
		readonly uiLang?: string
		/** Idioma del título, si no es el del documento. */
		readonly labelLang?: string
		/** Idioma del texto de `code`, si es lenguaje natural, como un log o un Markdown. */
		readonly textLang?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
