// Medición de contraste de la guía /colors. Es una herramienta de demostración, no de los componentes: lee los
// colores calculados del navegador, los resuelve a sRGB con un canvas (así `color-mix()`, `oklab()` y `light-dark()`
// se convierten en canales) y aplica la fórmula de WCAG 2. Un componente nunca debe hacer esto: su contraste lo
// garantizan las escalas y los pares de `tokens.css`.

/** Un color opaco en sRGB, con canales de 0 a 255. */
type Rgb = readonly [number, number, number]

/** El nivel de WCAG que cumple una razón de contraste. */
export type ContrastLevel = 'aaa' | 'aa' | 'ui' | 'fail'

/** La luminancia relativa de WCAG 2 de un color sRGB. */
function luminance([red, green, blue]: Rgb): number {
	const [r, g, b] = [red, green, blue].map((channel) => {
		const value = channel / 255
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
	}) as [number, number, number]
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** La razón de contraste de WCAG 2 entre dos colores opacos, de 1 a 21. */
export function contrastRatio(first: Rgb, second: Rgb): number {
	const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [number, number]
	return (lighter + 0.05) / (darker + 0.05)
}

/** 7:1 es AAA, 4,5:1 es AA para texto, 3:1 es AA para texto grande y componentes de interfaz. */
export function contrastLevel(ratio: number): ContrastLevel {
	return ratio >= 7 ? 'aaa' : ratio >= 4.5 ? 'aa' : ratio >= 3 ? 'ui' : 'fail'
}

/** Pinta un color CSS sobre un fondo opaco en un canvas de un píxel y lee el resultado ya mezclado, en sRGB. */
function createResolver(): (color: string, backdrop: Rgb) => Rgb {
	const canvas = document.createElement('canvas')
	canvas.width = 1
	canvas.height = 1
	const context = canvas.getContext('2d', { willReadFrequently: true })
	return (color, backdrop) => {
		if (!context) return backdrop
		context.globalCompositeOperation = 'source-over'
		context.fillStyle = `rgb(${backdrop.join(' ')})`
		context.fillRect(0, 0, 1, 1)
		// Un valor que el canvas no entiende deja el estilo anterior: el fondo, sin cambio.
		context.fillStyle = color
		context.fillRect(0, 0, 1, 1)
		const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data
		return [red, green, blue]
	}
}

/** El fondo efectivo de un elemento: los fondos de él y de sus ascendientes, mezclados de fuera adentro. */
function effectiveBackground(element: Element, resolve: (color: string, backdrop: Rgb) => Rgb): Rgb {
	const chain: Element[] = []
	for (let node: Element | null = element; node; node = node.parentElement) chain.unshift(node)
	let backdrop: Rgb = [255, 255, 255]
	for (const node of chain) backdrop = resolve(getComputedStyle(node).backgroundColor, backdrop)
	return backdrop
}

/**
 * Mide cada elemento con `data-contrast="<id>"` bajo `root`: el contraste entre su color de texto y su fondo
 * efectivo, ya con las transparencias y las mezclas resueltas. Con `data-contrast-against="<selector>"` el fondo es
 * el de ese ascendiente más cercano en lugar del propio elemento (un icono sobre la superficie que lo contiene).
 * Un elemento con `opacity` menor que 1 (un botón deshabilitado) se mide sin esa opacidad: WCAG exime a lo
 * deshabilitado.
 */
export function measureContrast(root: ParentNode = document): Record<string, number> {
	const resolve = createResolver()
	const ratios: Record<string, number> = {}
	for (const element of root.querySelectorAll<HTMLElement>('[data-contrast]')) {
		const id = element.dataset.contrast
		if (!id) continue
		const target = element.dataset.contrastAgainst
		const surface = target ? (element.closest(target) ?? element) : element
		const background = effectiveBackground(surface, resolve)
		const foreground = resolve(getComputedStyle(element).color, background)
		ratios[id] = contrastRatio(foreground, background)
	}
	return ratios
}

/** Formatea una razón como `7.2:1` (siempre con un decimal, redondeando hacia abajo: 4,49 no es 4,5). */
export function formatRatio(ratio: number): string {
	return `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`
}

/**
 * Llama a `measure` cuando pueda haber cambiado un color: al montar, al cambiar el tema o una clase o un estilo
 * del documento, al terminar una transición y al pasar el puntero o el foco por la página. Espera a que acaben las
 * transiciones de color antes de medir. Devuelve la función que lo desmonta.
 */
export function watchColors(measure: () => void): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined
	const schedule = (delay: number) => {
		if (timer !== undefined) clearTimeout(timer)
		timer = setTimeout(measure, delay)
	}
	const observer = new MutationObserver(() => schedule(60))
	observer.observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ['class', 'style', 'data-theme', 'disabled', 'aria-pressed'] })
	const events = ['transitionend', 'pointerover', 'pointerout', 'focusin', 'focusout', 'input', 'change'] as const
	const onEvent = () => schedule(280)
	for (const name of events) document.addEventListener(name, onEvent, { passive: true })
	const media = matchMedia('(prefers-color-scheme: dark)')
	const onScheme = () => schedule(280)
	media.addEventListener('change', onScheme)
	schedule(0)
	return () => {
		if (timer !== undefined) clearTimeout(timer)
		observer.disconnect()
		for (const name of events) document.removeEventListener(name, onEvent)
		media.removeEventListener('change', onScheme)
	}
}
