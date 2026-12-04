// The color library of @meekojs/ui, for Node: reading a CSS color, the contrast of WCAG 2 and OKLCH. `ui.tokens`
// (src/options.ts) uses it to check a literal color when the config loads, and the tests to measure what the browser
// paints; the scales themselves are computed in the browser (styles/palette.css). It has no imports, so that a script
// of Node can load this file as it is (Node strips the types).

/** Un color sRGB con cada canal entre 0 y 1, sin gamma lineal (el de CSS). */
export interface Rgb {
	readonly r: number
	readonly g: number
	readonly b: number
}

/** Un color OKLCH: luminosidad de 0 a 1, croma (0 es gris) y tono en grados. */
export interface Oklch {
	readonly l: number
	readonly c: number
	readonly h: number
}

/** Los pasos de una escala: los doce de Radix y el texto sobre el 9 y sobre el 10. */
export type ScaleStep = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | '11' | '12' | 'contrast' | 'contrast-hover'

const clamp = (value: number, min = 0, max = 1): number => Math.min(max, Math.max(min, value))
const toLinear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
const toGamma = (value: number): number => (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055)

/** Un color sRGB en hex de seis dígitos, con cada canal redondeado a 8 bits. */
export function toHex(color: Rgb): string {
	return `#${[color.r, color.g, color.b]
		.map((channel) =>
			Math.round(clamp(channel) * 255)
				.toString(16)
				.padStart(2, '0'),
		)
		.join('')}`
}

const rgbOf = (color: string | Rgb): Rgb => (typeof color === 'string' ? parseColor(color) : color)

/**
 * Luminancia relativa de WCAG 2: la media ponderada de los canales lineales de sRGB.
 *
 * @example
 * ```ts
 * luminance('#ffffff') // 1
 * ```
 */
export function luminance(color: string | Rgb): number {
	const { r, g, b } = rgbOf(color)
	return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

/**
 * Relación de contraste de WCAG 2 entre dos colores opacos, de 1 a 21.
 *
 * @example
 * ```ts
 * contrast('#ffffff', '#000000') // 21
 * ```
 */
export function contrast(first: string | Rgb, second: string | Rgb): number {
	const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [number, number]
	return (high + 0.05) / (low + 0.05)
}

/** Convierte un color sRGB a OKLCH. */
export function toOklch(color: string | Rgb): Oklch {
	const { r, g, b } = rgbOf(color)
	const [red, green, blue] = [toLinear(r), toLinear(g), toLinear(b)]
	const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
	const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
	const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
	const a = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short
	const bb = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short
	const chroma = Math.hypot(a, bb)
	return { l: 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short, c: chroma, h: chroma < 1e-7 ? 0 : ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 }
}

/** OKLCH to sRGB, unclamped: a channel out of 0…1 means a color outside the gamut of sRGB. */
function unclamped({ l, c, h }: Oklch): Rgb {
	const angle = (h * Math.PI) / 180
	const a = c * Math.cos(angle)
	const b = c * Math.sin(angle)
	const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
	const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
	const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
	return {
		r: toGamma(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short),
		g: toGamma(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short),
		b: toGamma(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short),
	}
}

const inGamut = (color: Rgb): boolean => [color.r, color.g, color.b].every((channel) => Number.isFinite(channel) && channel >= -1e-6 && channel <= 1 + 1e-6)

/**
 * Convierte un color OKLCH a sRGB dentro de su gama: conserva la luminosidad y el tono y reduce el croma lo justo
 * (búsqueda binaria), como el mapeo de gama de CSS Color 4 sin su tolerancia perceptual.
 */
export function fromOklch(color: Oklch): Rgb {
	if (color.l >= 1) return { r: 1, g: 1, b: 1 }
	if (color.l <= 0) return { r: 0, g: 0, b: 0 }
	const direct = unclamped(color)
	if (inGamut(direct)) return direct
	let low = 0
	let high = color.c
	for (let step = 0; step < 32; step++) {
		const middle = (low + high) / 2
		if (inGamut(unclamped({ ...color, c: middle }))) low = middle
		else high = middle
	}
	const mapped = unclamped({ ...color, c: low })
	return { r: clamp(mapped.r), g: clamp(mapped.g), b: clamp(mapped.b) }
}

// A whole static color: a hex, or one of the functions it reads with nothing inside to resolve in the browser (no
// nested function such as var() or calc(), no relative color `from …`).
const literal = /^(?:#[0-9a-z]*|(?:rgba?|hsla?|oklch)\((?!\s*from\b)[^()]*\))$/i

/**
 * Si un valor CSS es un color literal que esta biblioteca sabe leer: un color completo y estático en hex,
 * `rgb()`/`rgba()`, `hsl()`/`hsla()` u `oklch()`. Un `var(…)`, un nombre de color, cualquier otra función y uno de
 * esos colores con algo que sólo resuelve el navegador (`hsl(var(--h) 80% 50%)`, `rgb(calc(10 * 2) 0 0)`, el color
 * relativo `oklch(from … l c h)`) no lo son.
 */
export const isColorLiteral = (value: string): boolean => literal.test(value.trim())

function number(token: string, what: string, input: string): number {
	if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token)) throw new TypeError(`${what} must be a number in ${input}`)
	return Number(token)
}

/** A number or a percentage of `full`; `none` is 0. */
function amount(token: string, full: number, what: string, input: string): number {
	if (token === 'none') return 0
	return token.endsWith('%') ? (number(token.slice(0, -1), what, input) / 100) * full : number(token, what, input)
}

function angle(token: string, input: string): number {
	if (token === 'none') return 0
	const unit = /(deg|grad|rad|turn)$/i.exec(token)?.[1]?.toLowerCase()
	const value = number(unit ? token.slice(0, -unit.length) : token, 'the hue', input)
	const degrees = unit === 'grad' ? value * 0.9 : unit === 'rad' ? (value * 180) / Math.PI : unit === 'turn' ? value * 360 : value
	return ((degrees % 360) + 360) % 360
}

function opaque(token: string | undefined, input: string): void {
	if (token === undefined) return
	if (amount(token, 1, 'the alpha', input) !== 1) throw new TypeError(`the color must be opaque: ${input}`)
}

function hsl(h: number, s: number, l: number): Rgb {
	const f = (n: number): number => {
		const k = (n + h / 30) % 12
		return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
	}
	return { r: f(0), g: f(8), b: f(4) }
}

/**
 * Lee un color literal opaco: `#rgb`, `#rrggbb` (y con alfa `ff`), `rgb(…)`, `hsl(…)` (con comas o espacios) u
 * `oklch(…)` (fuera de la gama de sRGB, se lleva a ella reduciendo el croma).
 *
 * @throws TypeError si no es un color literal válido, si algún canal se sale de rango o si es translúcido.
 */
export function parseColor(input: string): Rgb {
	const value = input.trim().toLowerCase()
	const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value)?.[1]
	if (hex) {
		const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join('') : hex
		if (full.length === 8 && full.slice(6) !== 'ff') throw new TypeError(`the color must be opaque: ${input}`)
		return { r: parseInt(full.slice(0, 2), 16) / 255, g: parseInt(full.slice(2, 4), 16) / 255, b: parseInt(full.slice(4, 6), 16) / 255 }
	}
	const call = /^(rgba?|hsla?|oklch)\(\s*([^()]*?)\s*\)$/.exec(value)
	if (!call) throw new TypeError(`not a color: ${input} (use a hex, rgb(), hsl() or oklch())`)
	const [, name, body] = call as unknown as [string, string, string]
	const [channels, alpha] = body.includes('/') ? (body.split('/').map((part) => part.trim()) as [string, string]) : [body, undefined]
	const legacy = channels.includes(',')
	const tokens = legacy ? channels.split(',').map((part) => part.trim()) : channels.split(/\s+/)
	const [first, second, third, legacyAlpha] = tokens
	if (first === undefined || second === undefined || third === undefined || (tokens.length === 4 && alpha !== undefined) || tokens.length > 4) throw new TypeError(`${name}() takes three channels: ${input}`)
	// The legacy syntax, with commas, as the browsers read it: no `/`, no `none`, percentages for the saturation and the
	// lightness of hsl(), and either all numbers or all percentages in rgb(). oklch() has no legacy syntax.
	if (legacy) {
		if (alpha !== undefined || name === 'oklch') throw new TypeError(`${name}() does not take commas here: ${input}`)
		if (tokens.includes('none')) throw new TypeError(`${name}() with commas does not take none: ${input}`)
		if (name.startsWith('hsl') && !(second.endsWith('%') && third.endsWith('%'))) throw new TypeError(`hsl() with commas takes percentages for the saturation and the lightness: ${input}`)
		if (name.startsWith('rgb') && new Set([first, second, third].map((token) => token.endsWith('%'))).size > 1) throw new TypeError(`rgb() with commas takes all numbers or all percentages: ${input}`)
	}
	opaque(alpha ?? legacyAlpha, input)
	if (name.startsWith('rgb')) {
		const color = { r: amount(first, 255, 'red', input) / 255, g: amount(second, 255, 'green', input) / 255, b: amount(third, 255, 'blue', input) / 255 }
		if (![color.r, color.g, color.b].every((channel) => channel >= 0 && channel <= 1)) throw new TypeError(`rgb() channels go from 0 to 255: ${input}`)
		return color
	}
	if (name.startsWith('hsl')) {
		const saturation = amount(second, 1, 'the saturation', input) / (second.endsWith('%') ? 1 : 100)
		const lightness = amount(third, 1, 'the lightness', input) / (third.endsWith('%') ? 1 : 100)
		if (saturation < 0 || saturation > 1 || lightness < 0 || lightness > 1) throw new TypeError(`hsl() saturation and lightness go from 0% to 100%: ${input}`)
		return hsl(angle(first, input), saturation, lightness)
	}
	const color = { l: amount(first, 1, 'the lightness', input), c: amount(second, 0.4, 'the chroma', input), h: angle(third, input) }
	if (color.l < 0 || color.l > 1 || color.c < 0) throw new TypeError(`oklch() lightness goes from 0 to 1 and chroma is not negative: ${input}`)
	return fromOklch(color)
}

/** Un color literal como hex de seis dígitos (`#2563EB` → `#2563eb`, `rgb(0 0 0)` → `#000000`). */
export const normalizeColor = (input: string): string => toHex(parseColor(input))

/** Los colores semánticos de la paleta, en el orden de `tones.css`. */
export const semanticColors = ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger'] as const

/** Un color semántico. */
export type SemanticColor = (typeof semanticColors)[number]
