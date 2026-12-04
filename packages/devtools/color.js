// @ts-check

// Contraste del elemento seleccionado en el panel Elements. Dos mitades:
//  - `collectColorData` se serializa y corre en la página inspeccionada: sólo lee estilos calculados y propiedades
//    personalizadas del elemento y de sus ascendientes (no modifica el DOM ni observa nada);
//  - `analyzeColors` es lógica pura que corre en la extensión: resuelve los colores a sRGB mediante un resolutor
//    inyectado (un canvas en el panel, un doble en las pruebas), compone los fondos transparentes y mide con WCAG 2.

/** @typedef {readonly [number, number, number]} Rgb */
/** @typedef {readonly [number, number, number, number]} Rgba */
/** Convierte un color CSS ya calculado a sRGB con alfa (canales 0-255, alfa 0-1), o `null` si no lo entiende. @typedef {(css: string) => Rgba | null} ColorResolver */

/** @typedef {{ description: string, classes: string[], background: string, image: boolean }} ColorChainNode */
/**
 * Lo que `collectColorData` devuelve de la página; la extensión lo trata como no fiable.
 * @typedef {{
 *   dark: boolean,
 *   element: string,
 *   hasUi: boolean,
 *   fontSize: number,
 *   fontWeight: number,
 *   color: string,
 *   outline: { style: string, width: number, color: string },
 *   chain: ColorChainNode[],
 *   surfaceIndex: number,
 *   toneIndex: number,
 *   tokens: Record<string, string>,
 *   surfaceToken: string,
 * }} ColorData
 */

/** Propiedades personalizadas que lee la página: el contexto de @meekojs/ui y el tono del elemento. */
export const COLOR_TOKENS = Object.freeze(['--ui-surface', '--ui-foreground', '--ui-foreground-muted', '--ui-border-strong', '--ui-accent-9', '--ui-accent-11', '--ui-focus', '--ui-tone-9', '--ui-tone-11', '--ui-tone-contrast'])

/** Razón mínima WCAG de cada token del contexto sobre la superficie y su explicación. */
const contextRules = [
	{ name: '--ui-foreground', label: 'Texto', min: 4.5 },
	{ name: '--ui-foreground-muted', label: 'Texto secundario', min: 4.5 },
	{ name: '--ui-border-strong', label: 'Borde de controles', min: 3 },
	{ name: '--ui-accent-9', label: 'Acento (relleno)', min: 3 },
	{ name: '--ui-accent-11', label: 'Acento (texto)', min: 4.5 },
]

/** Las clases que hacen de un elemento la superficie del contexto (como en `collectColorData`, que no puede leerla). */
const surfaceClassName = /^ui-(?:surface(?:-(?:solid|soft|subtle|neutral|raised))?|(?:paint|context)-(?:solid|soft|subtle))$/

const maxText = 500
const maxChain = 64

/**
 * Recoge, para `$0`, los datos de color de la página. Se serializa con `toString()`: no puede usar nada de fuera.
 * @param {unknown} selected
 * @returns {object | null}
 */
export function collectColorData(selected) {
	const limit = 64
	// A surface declares the context for what is inside it; a component that is a tone and a surface (Card, Alert…)
	// paints its root (ui-paint-*) and declares the context on its children (ui-context-*).
	const surfaceClass = /^ui-(?:surface(?:-(?:solid|soft|subtle|neutral|raised))?|(?:paint|context)-(?:solid|soft|subtle))$/
	const paintClass = /^ui-paint-/
	const toneClass = /^tone-[a-z]+$/
	const tokenNames = ['--ui-surface', '--ui-foreground', '--ui-foreground-muted', '--ui-border-strong', '--ui-accent-9', '--ui-accent-11', '--ui-focus', '--ui-tone-9', '--ui-tone-11', '--ui-tone-contrast']
	let element = /** @type {any} */ (selected)
	while (element && element.nodeType !== 1) element = element.parentElement ?? element.parentNode
	if (!element) return null
	/** @param {any} node */
	const describe = (node) => {
		const classes = Array.from(node.classList ?? []).slice(0, 4)
		const text = `${String(node.localName ?? node.nodeName).toLowerCase()}${node.id ? `#${node.id}` : ''}${classes.map((name) => `.${name}`).join('')}`
		return text.length > 80 ? `${text.slice(0, 79)}…` : text
	}
	/** @param {any} node */
	const parentOf = (node) => node.parentElement ?? (node.getRootNode && node.getRootNode().host) ?? null
	const nodes = []
	for (let node = element; node && nodes.length < limit; node = parentOf(node)) nodes.unshift(node)
	const chain = nodes.map((node) => {
		const style = getComputedStyle(node)
		const image = style.backgroundImage
		return { description: describe(node), classes: Array.from(node.classList ?? []).map(String), background: style.backgroundColor, image: Boolean(image) && image !== 'none' }
	})
	let surfaceIndex = -1
	let toneIndex = -1
	for (let index = chain.length - 1; index >= 0; index--) {
		const entry = chain[index]
		if (!entry) continue
		if (surfaceIndex < 0 && entry.classes.some((name) => surfaceClass.test(name))) surfaceIndex = index
		if (toneIndex < 0 && entry.classes.some((name) => toneClass.test(name))) toneIndex = index
	}
	const style = getComputedStyle(element)
	/** @type {Record<string, string>} */
	const tokens = {}
	for (const name of tokenNames) tokens[name] = style.getPropertyValue(name).trim()
	const scheme = String(style.colorScheme ?? '')
	const dark = scheme.includes('dark') && (!scheme.includes('light') || (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches))
	const surfaceNode = surfaceIndex >= 0 ? nodes[surfaceIndex] : null
	return {
		dark,
		element: describe(element),
		hasUi: tokens['--ui-surface'] !== '',
		fontSize: Number.parseFloat(style.fontSize) || 16,
		fontWeight: Number.parseInt(style.fontWeight, 10) || 400,
		color: style.color,
		outline: { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) || 0, color: style.outlineColor },
		chain,
		surfaceIndex,
		toneIndex,
		tokens,
		// A painted root does not declare --ui-surface (its own is the one around it): its surface is what it paints.
		surfaceToken: surfaceNode ? (Array.from(surfaceNode.classList ?? []).some((name) => paintClass.test(String(name))) ? getComputedStyle(surfaceNode).backgroundColor : getComputedStyle(surfaceNode).getPropertyValue('--ui-surface').trim()) : '',
	}
}

/** Expresión para `inspectedWindow.eval`: mide el elemento seleccionado en Elements (`$0`). */
export function colorExpression() {
	return `(${collectColorData.toString()})(typeof $0 === 'undefined' ? null : $0)`
}

/** @param {unknown} value @param {number} [limit] */
function text(value, limit = maxText) {
	return typeof value === 'string' ? value.slice(0, limit) : ''
}

/** @param {unknown} value */
function finite(value, fallback = 0) {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/**
 * Acepta sólo la forma de `ColorData`; `null` si la página no devolvió un elemento.
 * @param {unknown} value
 * @returns {ColorData | null}
 */
export function normalizeColorData(value) {
	if (!value || typeof value !== 'object') return null
	const raw = /** @type {Record<string, unknown>} */ (value)
	if (!Array.isArray(raw.chain) || raw.chain.length === 0) return null
	/** @type {ColorChainNode[]} */
	const chain = []
	for (const entry of raw.chain.slice(0, maxChain)) {
		if (!entry || typeof entry !== 'object') return null
		const node = /** @type {Record<string, unknown>} */ (entry)
		chain.push({
			description: text(node.description, 100),
			classes: Array.isArray(node.classes)
				? node.classes
						.filter((name) => typeof name === 'string')
						.slice(0, 64)
						.map((name) => name.slice(0, 100))
				: [],
			background: text(node.background),
			image: node.image === true,
		})
	}
	/** @type {Record<string, string>} */
	const tokens = Object.create(null)
	const rawTokens = raw.tokens && typeof raw.tokens === 'object' ? /** @type {Record<string, unknown>} */ (raw.tokens) : {}
	for (const name of COLOR_TOKENS) tokens[name] = text(rawTokens[name])
	const outline = raw.outline && typeof raw.outline === 'object' ? /** @type {Record<string, unknown>} */ (raw.outline) : {}
	/** @param {unknown} index */
	const position = (index) => (typeof index === 'number' && Number.isInteger(index) && index >= -1 && index < chain.length ? index : -1)
	return {
		dark: raw.dark === true,
		element: text(raw.element, 100),
		hasUi: raw.hasUi === true,
		fontSize: finite(raw.fontSize, 16),
		fontWeight: finite(raw.fontWeight, 400),
		color: text(raw.color),
		outline: { style: text(outline.style, 20), width: finite(outline.width), color: text(outline.color) },
		chain,
		surfaceIndex: position(raw.surfaceIndex),
		toneIndex: position(raw.toneIndex),
		tokens,
		surfaceToken: text(raw.surfaceToken),
	}
}

/** Luminancia relativa de WCAG 2. @param {Rgb} color */
export function luminance([red, green, blue]) {
	const [r = 0, g = 0, b = 0] = [red, green, blue].map((channel) => {
		const value = channel / 255
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
	})
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Razón de contraste de WCAG 2 entre dos colores opacos, de 1 a 21. @param {Rgb} first @param {Rgb} second */
export function contrastRatio(first, second) {
	const a = luminance(first)
	const b = luminance(second)
	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** Formatea una razón con un decimal, redondeando hacia abajo (4,49 no es 4,5): `7,2:1`. @param {number} ratio */
export function formatRatio(ratio) {
	return `${(Math.floor(ratio * 10) / 10).toFixed(1).replace('.', ',')}:1`
}

/** Un color RGBA sobre un fondo opaco. @param {Rgba} top @param {Rgb} bottom @returns {Rgb} */
export function composite([red, green, blue, alpha], bottom) {
	return [Math.round(red * alpha + bottom[0] * (1 - alpha)), Math.round(green * alpha + bottom[1] * (1 - alpha)), Math.round(blue * alpha + bottom[2] * (1 - alpha))]
}

/** `#rrggbb` de un color opaco. @param {Rgb} color */
export function hex(color) {
	return `#${color.map((channel) => Math.max(0, Math.min(255, channel)).toString(16).padStart(2, '0')).join('')}`
}

/**
 * Sustituye cada `light-dark(claro, oscuro)` por la rama del esquema en uso: un token personalizado conserva la
 * función sin resolver en su valor calculado.
 * @param {string} css
 * @param {boolean} dark
 * @returns {string}
 */
export function pickLightDark(css, dark) {
	const marker = 'light-dark('
	for (let guard = 0; guard < 16; guard++) {
		const start = css.indexOf(marker)
		if (start < 0) return css
		let depth = 1
		let split = -1
		let end = -1
		for (let index = start + marker.length; index < css.length; index++) {
			const char = css[index]
			if (char === '(') depth++
			else if (char === ')') {
				depth--
				if (depth === 0) {
					end = index
					break
				}
			} else if (char === ',' && depth === 1 && split < 0) split = index
		}
		if (split < 0 || end < 0) return css
		const branch = dark ? css.slice(split + 1, end) : css.slice(start + marker.length, split)
		css = `${css.slice(0, start)}${branch.trim()}${css.slice(end + 1)}`
	}
	return css
}

/** El texto es grande para WCAG si mide al menos 24 px, o 18,66 px en negrita. @param {number} fontSize @param {number} fontWeight */
export function isLargeText(fontSize, fontWeight) {
	return fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700)
}

/**
 * @typedef {{ css: string, rgb: Rgb, hex: string }} Swatch
 * @typedef {{ id: 'aa-text' | 'aa-large' | 'aaa-text', label: string, min: number, pass: boolean, applies: boolean }} ContrastCheck
 * @typedef {{ name: string, label: string, raw: string, swatch: Swatch | null, against: string, ratio: number | null, ratioText: string, min: number, pass: boolean | null }} ColorMeasure
 * @typedef {{
 *   element: string,
 *   hasUi: boolean,
 *   dark: boolean,
 *   text: { foreground: Swatch, background: Swatch, ratio: number, ratioText: string, large: boolean, fontSize: number, uncertain: boolean, checks: ContrastCheck[] },
 *   surface: { kind: 'class' | 'root', className: string, description: string, distance: number, token: Swatch | null, raw: string } | null,
 *   tone: { className: string, description: string, own: boolean, items: ColorMeasure[] } | null,
 *   context: ColorMeasure[],
 *   focus: ColorMeasure | null,
 *   outline: ColorMeasure | null,
 * }} ColorReport
 */

/**
 * Mide el contraste de un elemento a partir de los datos de la página.
 * @param {ColorData} data
 * @param {ColorResolver} resolveColor
 * @returns {ColorReport}
 */
export function analyzeColors(data, resolveColor) {
	/** @param {string} css */
	const resolve = (css) => {
		const value = pickLightDark(css.trim(), data.dark)
		return value ? resolveColor(value) : null
	}
	/** @type {Rgb} */
	const canvas = data.dark ? [18, 18, 18] : [255, 255, 255]
	/** Fondo efectivo de los primeros `count` nodos de la cadena y si hay una imagen sin resolver encima del último fondo opaco. @param {number} count */
	const backgroundOf = (count) => {
		let backdrop = canvas
		let uncertain = false
		for (const node of data.chain.slice(0, count)) {
			const layer = resolve(node.background)
			if (layer && layer[3] > 0) {
				backdrop = composite(layer, backdrop)
				if (layer[3] >= 1) uncertain = false
			}
			if (node.image) uncertain = true
		}
		return { backdrop, uncertain }
	}
	/** @param {Rgb} rgb @param {string} css @returns {Swatch} */
	const swatch = (rgb, css) => ({ css, rgb, hex: hex(rgb) })
	const { backdrop: background, uncertain } = backgroundOf(data.chain.length)
	const foregroundLayer = resolve(data.color) ?? [0, 0, 0, 1]
	const foregroundRgb = composite(foregroundLayer, background)
	const ratio = contrastRatio(foregroundRgb, background)
	const large = isLargeText(data.fontSize, data.fontWeight)
	/** @type {ContrastCheck[]} */
	const checks = [
		{ id: 'aa-text', label: 'AA texto normal', min: 4.5, pass: ratio >= 4.5, applies: !large },
		{ id: 'aa-large', label: 'AA texto grande y componentes', min: 3, pass: ratio >= 3, applies: large },
		{ id: 'aaa-text', label: 'AAA texto normal', min: 7, pass: ratio >= 7, applies: false },
	]

	const surfaceNode = data.surfaceIndex >= 0 ? data.chain[data.surfaceIndex] : undefined
	// El contexto se mide contra la superficie: su token si se resuelve, el fondo efectivo de su elemento si no.
	const surfaceLayer = data.surfaceToken ? resolve(data.surfaceToken) : data.tokens['--ui-surface'] ? resolve(data.tokens['--ui-surface'] ?? '') : null
	const surfaceBase = data.surfaceIndex >= 0 ? backgroundOf(data.surfaceIndex + 1).backdrop : background
	const reference = surfaceLayer ? composite(surfaceLayer, data.surfaceIndex >= 0 ? backgroundOf(data.surfaceIndex).backdrop : canvas) : surfaceBase

	/** @type {ColorReport['surface']} */
	let surface = null
	if (surfaceNode) {
		surface = {
			kind: 'class',
			className: surfaceNode.classes.find((name) => surfaceClassName.test(name)) ?? '',
			description: surfaceNode.description,
			distance: data.chain.length - 1 - data.surfaceIndex,
			token: surfaceLayer ? swatch(reference, data.surfaceToken || (data.tokens['--ui-surface'] ?? '')) : null,
			raw: data.surfaceToken || (data.tokens['--ui-surface'] ?? ''),
		}
	} else if (data.hasUi) {
		const raw = data.tokens['--ui-surface'] ?? ''
		surface = { kind: 'root', className: '', description: 'Página (contexto raíz)', distance: data.chain.length - 1, token: surfaceLayer ? swatch(reference, raw) : null, raw }
	}

	/**
	 * @param {string} name
	 * @param {string} label
	 * @param {string} against
	 * @param {Rgb} backdrop
	 * @param {number} min
	 * @returns {ColorMeasure}
	 */
	const measure = (name, label, against, backdrop, min) => {
		const raw = data.tokens[name] ?? ''
		const layer = raw ? resolve(raw) : null
		if (!layer) return { name, label, raw, swatch: null, against, ratio: null, ratioText: raw ? 'No se pudo resolver' : 'Sin definir', min, pass: null }
		const rgb = composite(layer, backdrop)
		const value = contrastRatio(rgb, backdrop)
		return { name, label, raw, swatch: swatch(rgb, raw), against, ratio: value, ratioText: formatRatio(value), min, pass: value >= min }
	}

	/** @type {ColorMeasure[]} */
	const context = data.hasUi ? contextRules.map((rule) => measure(rule.name, rule.label, 'la superficie', reference, rule.min)) : []
	const focus = data.hasUi ? measure('--ui-focus', 'Anillo de foco', 'la superficie', reference, 3) : null

	/** @type {ColorReport['tone']} */
	let tone = null
	const toneNode = data.toneIndex >= 0 ? data.chain[data.toneIndex] : undefined
	if (toneNode) {
		const nine = measure('--ui-tone-9', 'tone-9 (relleno)', 'la superficie', reference, 3)
		const contrast = measure('--ui-tone-contrast', 'tone-contrast (texto sobre tone-9)', 'tone-9', nine.swatch?.rgb ?? reference, 4.5)
		const eleven = measure('--ui-tone-11', 'tone-11 (texto)', 'la superficie', reference, 4.5)
		tone = {
			className: toneNode.classes.find((name) => /^tone-[a-z]+$/.test(name)) ?? '',
			description: toneNode.description,
			own: data.toneIndex === data.chain.length - 1,
			items: [nine, contrast, eleven],
		}
	}

	/** @type {ColorReport['outline']} */
	let outline = null
	if (data.outline.style !== 'none' && data.outline.style !== '' && data.outline.width > 0) {
		const layer = resolve(data.outline.color)
		if (layer) {
			const rgb = composite(layer, reference)
			const value = contrastRatio(rgb, reference)
			outline = { name: 'outline', label: 'Contorno actual', raw: data.outline.color, swatch: swatch(rgb, data.outline.color), against: 'la superficie', ratio: value, ratioText: formatRatio(value), min: 3, pass: value >= 3 }
		}
	}

	return {
		element: data.element,
		hasUi: data.hasUi,
		dark: data.dark,
		text: { foreground: swatch(foregroundRgb, data.color), background: swatch(background, data.chain[data.chain.length - 1]?.background ?? ''), ratio, ratioText: formatRatio(ratio), large, fontSize: data.fontSize, uncertain, checks },
		surface,
		tone,
		context,
		focus,
		outline,
	}
}
