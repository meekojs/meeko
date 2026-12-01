import type { ElementAttributes, TrustedHtml } from '@meekojs/meeko'

/**
 * Props de `<UIProse>`: estilos de lectura para Markdown renderizado, con títulos, listas, enlaces,
 * código, tablas, avisos y anclas. `html` recibe HTML de confianza, como el de un snapshot, cuyo
 * `.code-block`, `.callout`, `.table-wrap` y `.heading-anchor` también se visten; el snippet `default`
 * recibe marcado propio. La clase pública `meeko-ui-prose` sirve en cualquier elemento.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIProse as="article" bind:html="doc.html" />
 * <UIProse><h2>Instalación</h2><p>Añade el paquete.</p></UIProse>
 * ```
 */
export type UIProseProps = Omit<ElementAttributes<'div' | 'article' | 'section'>, 'class'> & {
	/** Etiqueta raíz; `"div"` por defecto. */
	readonly as?: 'div' | 'article' | 'section'
	/** HTML de confianza; sin él, se pinta el snippet `default`. */
	readonly html?: TrustedHtml
	/** Clases adicionales, tras la del componente. */
	readonly class?: string
}
