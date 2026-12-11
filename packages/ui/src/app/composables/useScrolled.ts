import type { ReadonlySignal } from '@meekojs/meeko'

import { effect, onMounted, signal } from '@meekojs/meeko'

/** Opciones de {@link useScrolled}. */
export interface UseScrolledOptions {
	/** Mientras devuelva `false` no observa nada y la señal vale `false`. Se lee dentro de un efecto: puede depender de señales. */
	enabled?: () => boolean | undefined
	/** Sin `target`: píxeles de desplazamiento de la página a partir de los cuales vale `true`. `0` por defecto. */
	threshold?: number
}

/**
 * Dice si la página se ha desplazado. Con `target` (un centinela al inicio de lo que se desplaza, como el que
 * devuelve `useElementRef`) lo vigila con un `IntersectionObserver` y vale `true` cuando deja de verse. Sin `target`
 * escucha el desplazamiento de la ventana y vale `true` por encima de `options.threshold`. Empieza al montarse y se
 * libera al destruirse el componente; en el servidor y sin JavaScript vale `false`, lo correcto en lo alto de la
 * página. Llámalo durante el setup.
 * @since 1.18.0
 * @param target Función que da el centinela de lo que se desplaza, o `undefined` para escuchar la ventana.
 * @param options Condición y umbral.
 * @returns Una señal que vale `true` mientras la página (o el contenedor) está desplazada.
 * @example
 * ```ts
 * import { useScrolled } from '@meekojs/ui/runtime'
 *
 * const top = useElementRef('top')
 * const scrolled = useScrolled(() => top.value)
 * ```
 */
export function useScrolled(target?: () => Element | null | undefined, options: UseScrolledOptions = {}): ReadonlySignal<boolean> {
	const scrolled = signal(false)
	onMounted(() => {
		let stop: (() => void) | undefined
		const stopEffect = effect(() => {
			stop?.()
			stop = undefined
			const element = target?.()
			if (options.enabled?.() === false || (target && !element)) {
				scrolled.value = false
				return
			}
			if (element) {
				const observer = new IntersectionObserver((changes) => {
					const last = changes.at(-1)
					if (last) scrolled.value = !last.isIntersecting
				})
				observer.observe(element)
				stop = () => observer.disconnect()
				return
			}
			const threshold = options.threshold ?? 0
			const update = (): void => {
				scrolled.value = window.scrollY > threshold
			}
			update()
			window.addEventListener('scroll', update, { passive: true })
			stop = () => window.removeEventListener('scroll', update)
		})
		return () => {
			stop?.()
			stopEffect()
		}
	})
	return scrolled
}
