import { effect, onMounted } from '@meekojs/meeko'

import { composerFitHeight } from '../utils/composer'

/**
 * Hace que un `<textarea>` crezca con su texto en los navegadores que no conocen `field-sizing: content` (el CSS lo
 * hace solo donde existe: este composable no hace nada allí). Al montarse mide el texto con `scrollHeight` y escribe la
 * altura en línea; la recalcula cuando cambia `value` (una vez que el modelo ha escrito el texto en el área) y cuando
 * cambia el ancho, que cambia las líneas. Mientras `enabled` devuelva `false` quita la altura en línea. Se libera al
 * destruirse el componente; en el servidor no hace nada. Llámalo durante el setup.
 * @since 1.18.0
 * @param area Función que da el `<textarea>`, como `useElementRef`.
 * @param value Función que lee el texto: las señales que lee disparan el recálculo.
 * @param enabled Si la altura sigue al texto; siempre por defecto.
 */
export function useAutoGrow(area: () => HTMLTextAreaElement | null | undefined, value: () => unknown, enabled: () => boolean | undefined = () => true): void {
	onMounted(() => {
		const element = area()
		if (!element || globalThis.CSS?.supports('field-sizing', 'content')) return
		let width = element.clientWidth
		const fit = (): void => {
			element.style.height = 'auto'
			const height = enabled() === false ? 0 : composerFitHeight(element)
			element.style.height = height > 0 ? `${height}px` : ''
		}
		// The text changes, by typing or from outside; the height follows it once the model has written it into the area.
		const stop = effect(() => {
			void value()
			void enabled()
			queueMicrotask(fit)
		})
		// A change of width changes the lines the text breaks into.
		const resize =
			typeof ResizeObserver === 'function'
				? new ResizeObserver(() => {
						if (element.clientWidth === width) return
						width = element.clientWidth
						fit()
					})
				: undefined
		resize?.observe(element)
		fit()
		return () => {
			stop()
			resize?.disconnect()
		}
	})
}
