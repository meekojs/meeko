import type { PopoverPlacement, PopoverTrigger } from '../Popover/types'

/**
 * Snippets de `<UITooltip>`: `trigger` es el contenido del botón que pinta Meeko, `anchor` lo sustituye
 * por un elemento propio, que debe poder recibir el foco, y `default` es un contenido con formato en
 * lugar de `text`.
 * @since 1.8.0
 * @example
 * ```html
 * <UITooltip text="Guardar los cambios">
 *   <snippet name="anchor" params="trigger"><UIButton bind="trigger">Guardar</UIButton></snippet>
 * </UITooltip>
 * ```
 */
export interface TooltipSnippets {
	/** Contenido con formato, en lugar de `text`. */
	default?: []
	/** Contenido del `<button>` disparador que pinta Meeko. */
	trigger?: []
	/** Un disparador propio: recibe en {@link PopoverTrigger} su `id`, su `aria-describedby` y su `interestfor`. */
	anchor?: [trigger: PopoverTrigger]
}

/**
 * Props de `<UITooltip>`, un texto breve que describe a su disparador: se abre con el puntero y con el
 * foco, `Esc` lo cierra, no roba el foco y se asocia con `aria-describedby`. No pongas en él nada
 * imprescindible ni interactivo: en táctil no es fiable. Según el navegador, aparece al tocar, sólo
 * mientras se mantiene pulsado o no aparece.
 * @since 1.8.0
 * @example
 * ```html
 * <UITooltip text="Se publica al guardar" placement="right"><snippet name="trigger">?</snippet></UITooltip>
 * ```
 */
export interface UITooltipProps {
	/** El texto; o el snippet `default`, para un contenido con formato. */
	readonly text?: string
	/** Dónde se abre respecto al disparador; `"top"` por defecto. */
	readonly placement?: PopoverPlacement
	/** Separación en píxeles entre el disparador y el tooltip; `6` por defecto. */
	readonly offset?: number
	/**
	 * Milisegundos que el puntero espera sobre el disparador antes de abrir; `300` por defecto.
	 *
	 * @since 1.18.0 sustituye a `delay`.
	 * @example `<UITooltip text="Ayuda" bind:openDelay="150">…</UITooltip>`
	 */
	readonly openDelay?: number
	/**
	 * Alias obsoleto de `openDelay`; si se dan los dos, gana `openDelay`.
	 *
	 * @deprecated Usa `openDelay`; `delay` desaparece en la 2.0.
	 */
	readonly delay?: number
	/** Milisegundos antes de cerrar al salir el puntero; `150` por defecto. */
	readonly closeDelay?: number
	/**
	 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la
	 * superficie elevada del tooltip. Va en `--ui-surface-source`; véase `UIPopover`.
	 *
	 * @since 1.15.0
	 * @example `<UITooltip text="Nuevo" surface="#7c3aed">…</UITooltip>`
	 */
	readonly surface?: string
	/** Clases del tooltip. */
	readonly class?: string
	/** Clases del `<button>` disparador que pinta Meeko. */
	readonly triggerClass?: string
	/** `id` del disparador; por defecto, uno de `useId`. */
	readonly triggerId?: string
}
