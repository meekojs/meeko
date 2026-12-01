// The color library of @meekojs/ui, for Node: the contrast of WCAG 2, OKLCH, the adaptation of a color to a background
// and the scales of a brand color. The generator of the adapted colors (scripts/build-adapted.mjs) and `ui.tokens`
// (src/options.ts) use it at build and config time; nothing of it runs in the browser. It has no imports, so that a
// script of Node can load this file as it is (Node strips the types).
//
// Every color it returns is an sRGB hex of six digits: the contrast it promises is the one of the color the browser
// paints, computed after rounding each channel to 8 bits.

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

/** Una escala de doce pasos con sus colores de contraste, en hex. */
export interface Scale {
	readonly steps: readonly string[]
	readonly contrast: string
	readonly contrastHover: string
}

/** Los pasos de una escala en el orden en que se escriben. */
export const scaleSteps: readonly ScaleStep[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'contrast', 'contrast-hover']

/** The value of a step of a scale. */
export const stepOf = (scale: Scale, step: ScaleStep): string => (step === 'contrast' ? scale.contrast : step === 'contrast-hover' ? scale.contrastHover : scale.steps[Number(step) - 1]!)

const WHITE = '#ffffff'
const BLACK = '#000000'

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

/** The hex of an OKLCH color, in gamut. */
const hexOf = (color: Oklch): string => toHex(fromOklch(color))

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

/**
 * The closest lightness from `from` towards `to` (0 or 1) whose color passes `passes`, with the hue and the chroma of
 * `color` (the chroma reduced where the gamut asks). The colors are on one side of the background all along, so
 * passing is monotonic in the lightness and a binary search finds the edge.
 */
function edge(color: Oklch, to: 0 | 1, passes: (hex: string) => boolean): { hex: string; distance: number } | undefined {
	const at = (l: number): string => hexOf({ ...color, l })
	if (!passes(at(to))) return undefined
	let near = color.l
	let far: number = to
	for (let step = 0; step < 40; step++) {
		const middle = (near + far) / 2
		if (passes(at(middle))) far = middle
		else near = middle
	}
	return { hex: at(far), distance: Math.abs(far - color.l) }
}

/**
 * Adapta un color a un fondo: lo devuelve tal cual si ya llega a `minimum` de contraste (WCAG 2) y, si no, el color
 * más cercano que llega, moviendo sólo su luminosidad OKLCH (conserva el tono y el croma, salvo donde la gama de
 * sRGB obliga a reducirlo) hacia el lado, más claro o más oscuro, que pide menos cambio. Es determinista. Devuelve
 * `undefined` si ninguno de los dos lados llega, lo que no ocurre con un mínimo de 4,58 o menos: el blanco o el negro
 * llegan siempre.
 *
 * @example
 * ```ts
 * adapt('#6644d2', '#673cdd', 4.5) // un violeta muy claro: el texto violeta sobre un sólido violeta
 * adapt('#087f4c', '#ffffff', 4.5) // '#087f4c': ya llega
 * ```
 */
export function adapt(color: string, background: string, minimum: number): string | undefined {
	const source = normalizeColor(color)
	if (contrast(source, background) >= minimum) return source
	const base = luminance(background)
	const oklch = toOklch(source)
	const lighter = edge(oklch, 1, (hex) => luminance(hex) > base && contrast(hex, background) >= minimum)
	const darker = edge(oklch, 0, (hex) => luminance(hex) < base && contrast(hex, background) >= minimum)
	if (!lighter || !darker) return (lighter ?? darker)?.hex
	// The side that changes the color least; on a tie, the side of the color, away from the background.
	if (lighter.distance !== darker.distance) return lighter.distance < darker.distance ? lighter.hex : darker.hex
	return luminance(source) >= base ? lighter.hex : darker.hex
}

/**
 * Adapta un color a varios fondos a la vez (`adapt` sobre cada uno, por turnos) hasta que llega a `minimum` sobre
 * todos o deja de poder: fondos parecidos, como los pasos 1 a 3 de una escala, convergen en una o dos vueltas.
 */
export function adaptAll(color: string, backgrounds: readonly string[], minimum: number): string {
	let current = color
	for (let round = 0; round < 4; round++) {
		const failing = backgrounds.find((background) => contrast(current, background) < minimum)
		if (!failing) return current
		current = adapt(current, failing, minimum) ?? current
	}
	return current
}

/** El texto de un sólido: blanco si llega a 4,5:1 y negro si no, la regla de `--ui-color-*-contrast`. */
export const contrastText = (solid: string): string => (contrast(WHITE, solid) >= 4.5 ? WHITE : BLACK)

/** Keeps `text` on `solid` when it reaches 4.5:1; otherwise white or black, whichever reaches more. */
const textOn = (solid: string, text: string): string => (contrast(text, solid) >= 4.5 ? text : contrast(WHITE, solid) >= contrast(BLACK, solid) ? WHITE : BLACK)

/**
 * The curve of a brand scale, after the scales of Radix Colors (blue, violet, indigo, iris, crimson, green and
 * orange measured in OKLCH): the lightness of steps 1 to 8, their chroma as a share of the chroma of step 9, how
 * much the hover (step 10) moves from step 9, and the lightness and the share of chroma of steps 11 and 12.
 */
const curves = {
	light: { lightness: [0.993, 0.982, 0.959, 0.932, 0.9, 0.86, 0.807, 0.733], chroma: [0.02, 0.05, 0.12, 0.2, 0.28, 0.38, 0.48, 0.65], hover: -0.03, text: [0.54, 0.9], high: [0.32, 0.5] },
	dark: { lightness: [0.19, 0.21, 0.268, 0.311, 0.352, 0.398, 0.455, 0.526], chroma: [0.11, 0.14, 0.32, 0.47, 0.52, 0.55, 0.6, 0.7], hover: 0.04, text: [0.78, 0.7], high: [0.91, 0.25] },
} as const

/** Un tema de la paleta. */
export type Theme = keyof typeof curves

/**
 * La escala de 12 pasos de un color de marca para un tema, al estilo de Radix: el paso 9 es exactamente ese color;
 * los pasos 1 a 8, 10, 11 y 12 siguen la curva de luminosidad de las escalas de Radix con su tono y una parte de su
 * croma. Después se corrigen (con `adapt`) hasta cumplir los mínimos documentados: el 11 y el 12 a 4,5:1 sobre los
 * pasos 2 a 5, y el 7 y el 8 a 3:1 sobre el 2 (el 8 sigue más allá del 7). El texto del 9 y el del 10 son blanco si
 * llegan a 4,5:1 y negro si no, como en la paleta; uno de los dos llega siempre.
 *
 * @example
 * ```ts
 * brandScale('#2563eb', 'light').steps[8] // '#2563eb'
 * ```
 */
export function brandScale(color: string, theme: Theme): Scale {
	const curve = curves[theme]
	const solid = normalizeColor(color)
	const { l, c, h } = toOklch(solid)
	const steps = curve.lightness.map((lightness, index) => hexOf({ l: lightness, c: c * curve.chroma[index]!, h }))
	const hover = hexOf({ l: clamp(l + curve.hover), c, h })
	const fills = steps.slice(1, 5)
	// The text of the scale: never on the side of the solid that is towards the fills, and 12 beyond 11.
	const towardsText = theme === 'light' ? -1 : 1
	const textLightness = theme === 'light' ? Math.min(curve.text[0], l - 0.03) : Math.max(curve.text[0], l + 0.03)
	const text = adaptAll(hexOf({ l: clamp(textLightness), c: c * curve.text[1], h }), fills, 4.5)
	const highLightness = towardsText < 0 ? Math.min(curve.high[0], toOklch(text).l - 0.1) : Math.max(curve.high[0], toOklch(text).l + 0.08)
	const high = adaptAll(hexOf({ l: clamp(highLightness), c: c * curve.high[1], h }), fills, 4.5)
	const seven = adaptAll(steps[6]!, [steps[1]!], 3)
	let eight = adaptAll(steps[7]!, [steps[1]!], 3)
	const sevenLightness = toOklch(seven).l
	if ((toOklch(eight).l - sevenLightness) * towardsText <= 0.02) eight = adaptAll(hexOf({ ...toOklch(steps[7]!), l: clamp(sevenLightness + 0.04 * towardsText) }), [steps[1]!], 3)
	const all = [...steps.slice(0, 6), seven, eight, solid, hover, text, high]
	return { steps: all, contrast: contrastText(solid), contrastHover: contrastText(hover) }
}

/** Los mínimos que un color explícito cumple sobre una superficie: texto, bordes e indicadores, y sólidos. */
export const minimums = { text: 4.5, border: 3, solid: 3, decoration: 1.5 } as const

/**
 * Los pasos de una escala adaptados a una superficie: sólo los que cambian, para que un color que ya cumple quede
 * intacto. Es lo que pintan los tratamientos de un color explícito (`color="danger" variant="outline"`) sobre esa
 * superficie:
 *
 * - el texto, 11 (en reposo) y 12 (bajo el puntero de `link`), a 4,5:1 sobre la superficie;
 * - los bordes 7 y 8 a 3:1 sobre ella;
 * - el sólido 9 a 3:1 sobre ella, con su texto (`contrast`) a 4,5:1 sobre él: se conserva el de la escala si llega
 *   y si no, blanco o negro; el 10 (el sólido bajo el puntero) se mueve con el 9 y llega por su cuenta a 3:1 sobre
 *   la superficie, aunque el 9 no cambie, con su texto (`contrast-hover`) a 4,5:1 sobre él;
 * - si el texto cambia, los rellenos 1 a 5 (fondo de `soft`, `surface`, `subtle` y del hover de `ghost` y
 *   `outline`) se adaptan a 4,5:1 frente al texto nuevo, que se escribe encima, y el borde decorativo 6 a 1,5:1
 *   sobre la superficie.
 */
export function adaptScale(scale: Scale, surface: string): Partial<Record<ScaleStep, string>> {
	const result: Partial<Record<ScaleStep, string>> = {}
	const set = (step: ScaleStep, value: string | undefined): void => {
		if (value && value !== stepOf(scale, step)) result[step] = value
	}
	const text = adapt(stepOf(scale, '11'), surface, minimums.text) ?? stepOf(scale, '11')
	set('11', text)
	set('12', adapt(stepOf(scale, '12'), surface, minimums.text))
	if (text !== stepOf(scale, '11')) {
		for (const step of ['1', '2', '3', '4', '5'] as const) set(step, adapt(stepOf(scale, step), text, minimums.text))
		set('6', adapt(stepOf(scale, '6'), surface, minimums.decoration))
	}
	for (const step of ['7', '8'] as const) set(step, adapt(stepOf(scale, step), surface, minimums.border))
	const solid = adapt(stepOf(scale, '9'), surface, minimums.solid) ?? stepOf(scale, '9')
	if (solid !== stepOf(scale, '9')) {
		set('9', solid)
		set('contrast', textOn(solid, scale.contrast))
	}
	// The hover moves as far as the solid did and then reaches the minimum on its own: a hover darker or lighter than
	// its solid can miss it where the solid does not. Its text pairs with it, apart from the text of the solid.
	const shift = toOklch(solid).l - toOklch(stepOf(scale, '9')).l
	const before = toOklch(stepOf(scale, '10'))
	const moved = shift === 0 ? stepOf(scale, '10') : hexOf({ ...before, l: clamp(before.l + shift) })
	const hover = adapt(moved, surface, minimums.solid) ?? moved
	set('10', hover)
	set('contrast-hover', textOn(hover, scale.contrastHover))
	return result
}

/** Los colores semánticos de la paleta, en el orden de `tones.css`. */
export const semanticColors = ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger'] as const

/** Un color semántico. */
export type SemanticColor = (typeof semanticColors)[number]

/** Las familias de superficie de color y el paso de su tono que pintan de fondo. */
export const surfaceFamilies = { solid: '9', soft: '3', subtle: '2' } as const

/** Una familia de superficie de color. */
export type SurfaceFamily = keyof typeof surfaceFamilies

/** Los colores de un tema: la escala de cada color semántico y el relleno de un control bajo el puntero. */
export interface ThemePalette {
	readonly scales: Readonly<Record<SemanticColor, Scale>>
	/** `--ui-color-control-hover`, el fondo de una card `soft` neutra (el paso 4 de la escala neutra). */
	readonly controlHover: string
}

/** Una superficie que la paleta puede producir: su nombre, la regla que la declara y su fondo en un tema. */
export interface PaletteSurface {
	readonly id: string
	readonly selector: string
	/** El tono de la superficie, salvo en la card `soft` neutra, que no lo tiene. */
	readonly tone?: SemanticColor
	/** La familia de la superficie del tono, que dice qué paso suyo es el fondo (`surfaceFamilies`). */
	readonly family?: SurfaceFamily
	readonly background: (palette: ThemePalette) => string
}

/**
 * Cada superficie semántica: la `solid`, `soft` y `subtle` de cada color (con el tono y la familia en el mismo
 * elemento, `tone-danger ui-surface-solid`, o en la raíz pintada de un componente, `tone-danger ui-paint-solid`) y el
 * relleno de una card `soft` neutra (`ui-adapt-control-hover`).
 */
export const paletteSurfaces: readonly PaletteSurface[] = [
	...semanticColors.flatMap((tone) =>
		(Object.entries(surfaceFamilies) as Array<[SurfaceFamily, string]>).map(([family, step]) => ({
			id: `${tone}-${family}`,
			selector: `.tone-${tone}:is(.ui-surface-${family}, .ui-paint-${family})`,
			tone,
			family,
			background: (palette: ThemePalette) => palette.scales[tone].steps[Number(step) - 1]!,
		})),
	),
	{ id: 'control-hover', selector: '.ui-adapt-control-hover', background: (palette: ThemePalette) => palette.controlHover },
]

/** Lo que cambia de cada color sobre cada superficie: `[superficie][color][paso]`. */
export type Adaptations = Record<string, Partial<Record<SemanticColor, Partial<Record<ScaleStep, string>>>>>

/**
 * Los pasos adaptados de cada color semántico sobre cada superficie de la paleta en un tema (`adaptScale`), sólo los
 * que cambian. `only` limita el cálculo a las superficies o los colores de una lista.
 */
export function adaptations(palette: ThemePalette, only?: { readonly surfaces?: readonly string[]; readonly colors?: readonly SemanticColor[] }): Adaptations {
	const result: Adaptations = {}
	for (const surface of paletteSurfaces) {
		const background = surface.background(palette)
		const entry: Adaptations[string] = {}
		for (const color of semanticColors) {
			if (only && !(only.surfaces?.includes(surface.id) || only.colors?.includes(color))) continue
			const changed = adaptScale(palette.scales[color], background)
			if (Object.keys(changed).length) entry[color] = changed
		}
		result[surface.id] = entry
	}
	return result
}

/** La variable del contexto que lee `tone-<color>`: el paso adaptado a la superficie más cercana. */
export const adaptedVariable = (color: SemanticColor, step: ScaleStep): string => `--ui-adapt-${color}-${step}`

/** La variable de un tema con el valor adaptado de un paso sobre una superficie: `--ui-color-success-11-on-danger-solid`. */
export const themeVariable = (color: SemanticColor, step: ScaleStep, surface: string): string => `--ui-color-${color}-${step}-on-${surface}`

/**
 * The declaration of a surface that points the context at the adapted value. Where the theme sets it to `initial` the
 * declaration is invalid at computed-value time, so the variable of the context is unset too and the tone falls back
 * to its own step.
 */
export const adaptedDeclaration = (color: SemanticColor, step: ScaleStep, surface: string): string => `${adaptedVariable(color, step)}: var(${themeVariable(color, step, surface)});`

/** Los pasos de un color explícito que tienen alternativa en el navegador: el sólido (9, 10) y su texto conservan su par. */
export const runtimeSteps: readonly ScaleStep[] = ['1', '2', '3', '4', '5', '6', '7', '8', '11', '12']

/** Lo que la alternativa del navegador necesita de una superficie, como expresiones CSS. */
export interface RuntimeSurface {
	/** El texto de la superficie. */
	readonly ink: string
	/** Hacia dónde se sombrean los rellenos de una sólida: el texto, sin color relativo. */
	readonly shade: string
	/** El fondo de la superficie de una familia. */
	readonly background: (family: SurfaceFamily) => string
	/** Un paso del tono de la superficie. */
	readonly step: (step: string) => string
}

/** The fills and the decorative border of a soft and a subtle surface: its own steps, shaded away from the text. */
const runtimeFills: Readonly<Record<'soft' | 'subtle', Readonly<Record<string, string>>>> = {
	soft: { 1: '2', 2: '4', 3: '4', 4: '5', 5: '6', 6: '6' },
	subtle: { 1: '1', 2: '3', 3: '3', 4: '4', 5: '5', 6: '6' },
}

/**
 * La alternativa de un paso de un color explícito sobre una superficie cuyo fondo no se conoce al construir (una
 * `surface` propia, `color="auto"`, un tono de Radix, o un color de `ui.tokens` que sólo resuelve el navegador): una
 * mezcla fija hacia el texto de la superficie. El texto (11, 12) es ese texto; en una sólida, los bordes (7, 8) son
 * el 75 % de él, el decorativo (6) el 30 % y los rellenos (1-5) la superficie sombreada; en una suave o sutil, los
 * pasos de su propio tono. `undefined` para el sólido (9, 10) y su texto, que conservan su par.
 */
export function runtimeStep(family: SurfaceFamily, step: ScaleStep, surface: RuntimeSurface): string | undefined {
	if (!runtimeSteps.includes(step)) return undefined
	if (step === '11' || step === '12') return surface.ink
	if (family === 'solid') {
		const position = Number(step)
		if (position <= 5) return `color-mix(in oklab, ${surface.shade} ${position * 5}%, ${surface.background(family)})`
		return `color-mix(in oklab, ${surface.ink} ${position === 6 ? 30 : 75}%, ${surface.background(family)})`
	}
	return surface.step(step === '7' || step === '8' ? '11' : runtimeFills[family][step]!)
}
