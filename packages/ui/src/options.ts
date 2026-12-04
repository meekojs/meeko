import type { UIDefaults, UIOptions, UITokens } from './app/types/config'
import type { UIMessageOverrides, UIMessages, UIMessagesConfig } from './app/types/messages'
import type { Adaptations, PaletteSurface, ScaleStep, SemanticColor, Theme, ThemePalette } from './color'

import { builtinMessages, canonicalLocale } from './app/utils/messages'
import { adaptAll, adaptations, adaptedDeclaration, brandScale, isColorLiteral, minimums, normalizeColor, paletteSurfaces, parseColor, runtimeStep, scaleSteps, stepOf, surfaceFamilies, themeVariable } from './color'
import { defaultAdaptations, defaultPalette } from './color/palette'
import { validateDefaults } from './defaults'

/**
 * The variables each option sets. `surface` and `surfaceHover` predate the split into surfaces and
 * controls, so they set every one of them. The colors also set the steps of their scale that the recipes
 * paint with (`bg-primary-9`, `hover:bg-primary-10`, `bg-primary-3`, `text-primary-11`, `bg-danger-9`…):
 * otherwise a solid button would keep the palette's primary. `borderStrong` is the strong border of a panel and the
 * border of the form controls (`--ui-color-control-border`, which `--ui-border-strong` reads on the page and the
 * neutral surfaces): a field or a hovered link card follows it.
 */
const tokenNames = {
	primary: ['--ui-color-primary', '--ui-color-primary-9'],
	primaryHover: ['--ui-color-primary-hover', '--ui-color-primary-10'],
	onPrimary: ['--ui-color-primary-contrast'],
	surface: ['--ui-color-surface', '--ui-color-surface-raised', '--ui-color-control'],
	surfaceHover: ['--ui-color-control-hover', '--ui-color-control-active'],
	text: ['--ui-color-text'],
	textSoft: ['--ui-color-text-soft'],
	muted: ['--ui-color-text-soft'],
	border: ['--ui-color-border'],
	borderStrong: ['--ui-color-border-strong', '--ui-color-control-border'],
	danger: ['--ui-color-danger', '--ui-color-danger-text', '--ui-color-danger-9', '--ui-color-danger-11'],
	secondary: ['--ui-color-secondary-9'],
	success: ['--ui-color-success', '--ui-color-success-9'],
	info: ['--ui-color-info', '--ui-color-info-9'],
	warning: ['--ui-color-warning', '--ui-color-warning-9'],
	ring: ['--ui-color-ring'],
	radius: ['--ui-radius-md'],
	font: ['--ui-font-sans'],
	controlPadding: ['--ui-control-padding-md'],
	controlHeight: ['--ui-control-height-md'],
	controlWeight: ['--ui-control-font-weight'],
	controlFontSize: ['--ui-control-font-size'],
	accentSoft: ['--ui-color-primary-soft', '--ui-color-primary-3'],
	accentText: ['--ui-color-primary-text', '--ui-color-primary-11'],
} satisfies Record<keyof UITokens, readonly string[]>

/** The tokens that take a brand color: a literal one becomes the whole scale of that color. */
const scaleTokens = { primary: 'primary', secondary: 'secondary', success: 'success', info: 'info', warning: 'warning', danger: 'danger' } as const satisfies Partial<Record<keyof UITokens, SemanticColor>>

/** The tokens that set one step of a scale, which the adapted colors of that scale must follow. */
const stepTokens = { primaryHover: ['primary', '10'], onPrimary: ['primary', 'contrast'], accentSoft: ['primary', '3'], accentText: ['primary', '11'] } as const satisfies Partial<Record<keyof UITokens, readonly [SemanticColor, ScaleStep]>>

/** The token that sets the fill of a neutral soft card, the background of the surface `control-hover`. */
const controlHoverToken = 'surfaceHover'

/** The tokens whose literal colors the library reads, so a literal written wrong is an error when the module loads. */
const colorKeys = new Set<string>([...Object.keys(scaleTokens), ...Object.keys(stepTokens), controlHoverToken, 'ring'])

function object(value: unknown, name: string): asserts value is Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`ui: ${name} must be an object`)
}

const localeTag = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/

/** A language tag that `Intl` accepts too: the regular expression alone lets `en-u` through. */
const validLocale = (locale: string): boolean => localeTag.test(locale) && canonicalLocale(locale) !== undefined

function text(value: unknown, name: string): void {
	if (typeof value !== 'string' || !value.trim()) throw new TypeError(`ui: ${name} must be a non-empty string`)
}

function validateMessages(messages: unknown): void {
	object(messages, 'messages')
	const known = builtinMessages.es as UIMessages
	const seen = new Set<string>()
	for (const [locale, sections] of Object.entries(messages)) {
		if (!validLocale(locale)) throw new TypeError(`ui: invalid locale ${locale} in messages`)
		// `EN` and `en` are one language: only one of them could win.
		const canonical = canonicalLocale(locale)!
		if (seen.has(canonical)) throw new TypeError(`ui: locale ${canonical} is repeated in messages`)
		seen.add(canonical)
		object(sections, `messages.${locale}`)
		for (const [section, entries] of Object.entries(sections)) {
			if (!Object.hasOwn(known, section)) throw new TypeError(`ui: unknown messages section ${section}`)
			object(entries, `messages.${locale}.${section}`)
			for (const [key, value] of Object.entries(entries)) {
				const name = `messages.${locale}.${section}.${key}`
				if (!Object.hasOwn(known[section as keyof UIMessages], key)) throw new TypeError(`ui: unknown message ${name}`)
				if (key !== 'labels') {
					text(value, name)
					continue
				}
				object(value, name)
				for (const [theme, label] of Object.entries(value)) text(label, `${name}.${theme}`)
			}
		}
	}
}

/** Valida opciones antes de escribir CSS o serializar defaults al cliente. */
export function validateOptions(options: UIOptions): void {
	object(options, 'options')
	for (const key of Object.keys(options)) if (!['tokens', 'defaults', 'locale', 'messages', 'base'].includes(key)) throw new TypeError(`ui: unknown option ${key}`)
	if (options.base !== undefined && typeof options.base !== 'boolean') throw new TypeError('ui: base must be a boolean')
	if (options.locale !== undefined && (typeof options.locale !== 'string' || !validLocale(options.locale))) throw new TypeError('ui: locale must be a language tag such as "en" or "pt-BR"')
	if (options.messages !== undefined) validateMessages(options.messages)
	if (options.tokens !== undefined) {
		object(options.tokens, 'tokens')
		for (const [key, value] of Object.entries(options.tokens)) {
			if (!Object.hasOwn(tokenNames, key)) throw new TypeError(`ui: unknown token ${key}`)
			if (typeof value !== 'string' || !value.trim() || /[;{}\r\n]/.test(value)) throw new TypeError(`ui: invalid CSS value for tokens.${key}`)
			if (colorKeys.has(key) && isColorLiteral(value)) {
				try {
					parseColor(value)
				} catch (error) {
					throw new TypeError(`ui: tokens.${key}: ${(error as Error).message}`, { cause: error })
				}
			}
		}
	}
	if (options.defaults !== undefined) validateDefaults(options.defaults)
}

/**
 * `ui.locale` y `ui.messages` ya validados, con cada idioma en su forma canónica (`EN` es `en` y
 * `pt-br` es `pt-BR`), que es como los busca `resolveUIMessages`.
 */
export function messagesConfig(options: UIOptions): UIMessagesConfig {
	return {
		...(options.locale !== undefined ? { locale: canonicalLocale(options.locale)! } : {}),
		...(options.messages !== undefined ? { messages: Object.fromEntries(Object.entries(options.messages).map(([locale, messages]) => [canonicalLocale(locale)!, messages])) } : {}),
	}
}

const themes = ['light', 'dark'] as const satisfies readonly Theme[]

/** The selectors of the values of a theme, as in palette.css: the root and any theme inside another. */
const themeSelectors: Record<Theme, string> = { light: ":root, [data-theme='light']", dark: ":root[data-theme='dark'], [data-theme='dark']" }

/** The steps of its scale that each color token writes, read from `tokenNames`: `primary` is step 9, `danger` 9 and 11. */
const tokenSteps = Object.fromEntries(
	[...Object.entries(scaleTokens), ...Object.entries(stepTokens).map(([key, [color]]) => [key, color] as const)].map(([key, color]) => [
		key,
		tokenNames[key as keyof typeof tokenNames].flatMap((name) => {
			const step = name.startsWith(`--ui-color-${color}-`) ? name.slice(`--ui-color-${color}-`.length) : ''
			return (scaleSteps as readonly string[]).includes(step) ? [step as ScaleStep] : []
		}),
	]),
) as Record<keyof typeof scaleTokens | keyof typeof stepTokens, ScaleStep[]>

/**
 * The palette that `ui.tokens` leaves in each theme and what it changes: the colors whose scale is generated from a
 * brand color or has a step set to a literal color (`changed`), the steps set to something only the browser resolves
 * (`opaque`, a `var(…)`), and whether the fill of a neutral soft card changes or is opaque.
 */
function effectivePalette(tokens: UITokens): { palette: Record<Theme, ThemePalette>; changed: Set<SemanticColor>; opaque: Map<SemanticColor, Set<ScaleStep>>; controlHover: 'same' | 'changed' | 'opaque' } {
	const changed = new Set<SemanticColor>()
	const opaque = new Map<SemanticColor, Set<ScaleStep>>()
	const addOpaque = (color: SemanticColor, steps: readonly ScaleStep[]): void => {
		for (const step of steps) opaque.set(color, (opaque.get(color) ?? new Set()).add(step))
	}
	let controlHover: 'same' | 'changed' | 'opaque' = 'same'
	const palette = Object.fromEntries(
		themes.map((theme) => {
			const scales = { ...defaultPalette[theme].scales }
			for (const [key, color] of Object.entries(scaleTokens) as Array<[keyof typeof scaleTokens, SemanticColor]>) {
				const value = tokens[key]
				if (value === undefined) continue
				if (isColorLiteral(value)) {
					scales[color] = brandScale(value, theme)
					changed.add(color)
				} else addOpaque(color, tokenSteps[key])
			}
			for (const [key, [color, step]] of Object.entries(stepTokens) as Array<[keyof typeof stepTokens, readonly [SemanticColor, ScaleStep]]>) {
				const value = tokens[key]
				if (value === undefined) continue
				if (!isColorLiteral(value)) {
					addOpaque(color, tokenSteps[key])
					continue
				}
				const scale = scales[color]
				const hex = normalizeColor(value)
				scales[color] = {
					steps: scale.steps.map((current, index) => (String(index + 1) === step ? hex : current)),
					contrast: step === 'contrast' ? hex : scale.contrast,
					contrastHover: step === 'contrast-hover' ? hex : scale.contrastHover,
				}
				changed.add(color)
			}
			const hover = tokens[controlHoverToken]
			if (hover !== undefined) controlHover = isColorLiteral(hover) ? 'changed' : 'opaque'
			return [theme, { scales, controlHover: hover !== undefined && isColorLiteral(hover) ? normalizeColor(hover) : defaultPalette[theme].controlHover }]
		}),
	) as Record<Theme, ThemePalette>
	return { palette, changed, opaque, controlHover }
}

/**
 * The steps whose adapted value depends on each step: a fill (1-5) was adapted against the text (11), and a solid
 * and its text are a pair.
 */
const dependsOn: Readonly<Record<ScaleStep, readonly ScaleStep[]>> = {
	1: ['1', '11'],
	2: ['2', '11'],
	3: ['3', '11'],
	4: ['4', '11'],
	5: ['5', '11'],
	6: ['6'],
	7: ['7'],
	8: ['8'],
	9: ['9', 'contrast'],
	10: ['10', 'contrast-hover'],
	11: ['11'],
	12: ['12'],
	contrast: ['9', 'contrast'],
	'contrast-hover': ['10', 'contrast-hover'],
}

/**
 * The fallback of a step on a surface of the palette (runtimeStep), written with the semantic tokens so that the root
 * of each theme resolves it: the text of the surface is its contrast (solid) or its step 12, and the text of a
 * neutral soft card, `--ui-color-text` on `--ui-color-control-hover`, mixed as a solid one.
 */
function fallbackOn(surface: PaletteSurface, step: ScaleStep): string | undefined {
	const { tone, family } = surface
	const ink = !tone ? 'var(--ui-color-text)' : family === 'solid' ? `var(--ui-color-${tone}-contrast)` : `var(--ui-color-${tone}-12)`
	return runtimeStep(family ?? 'solid', step, {
		ink,
		shade: ink,
		background: (of) => (tone ? `var(--ui-color-${tone}-${surfaceFamilies[of]})` : 'var(--ui-color-control-hover)'),
		step: (of) => `var(--ui-color-${tone ?? 'neutral'}-${of})`,
	})
}

/** The step of primary that `--ui-color-ring` is in each theme (tokens.css). */
const ringSteps: Record<Theme, ScaleStep> = { light: '9', dark: '11' }

/**
 * The backgrounds of the page and the neutral surfaces in a theme, where `--ui-focus` is `--ui-color-ring`: steps 1 to
 * 3 of the neutral scale (the page, the neutral surface, the raised one in dark), and a literal `surface` token.
 */
function neutralBackgrounds(tokens: UITokens, theme: Theme): string[] {
	const backgrounds = defaultPalette[theme].scales.neutral.steps.slice(0, 3)
	if (tokens.surface !== undefined && isColorLiteral(tokens.surface)) {
		try {
			backgrounds.push(normalizeColor(tokens.surface))
		} catch {
			// Not a color the library reads: the browser decides.
		}
	}
	return backgrounds
}

/**
 * The CSS of the colors that a brand color brings: its scale in each theme, and the adapted colors (adapted.css) that
 * change with it, recomputed with the same library. A slot that the package adapts and the new palette does not is set
 * to `initial` (its own step); a slot that only the new palette adapts gets a rule of its surface.
 *
 * A step set to something only the browser resolves (`primary: 'var(--brand)'` is step 9) cannot be adapted: each slot
 * adapted with it (the step, its pair or the fills under its text) falls back as a surface only known in the browser
 * does (runtimeStep), and a solid and its text keep their own pair. The other steps of that color keep their
 * adaptations. A surface whose background is such a step (the solid one of `primary`) is one only known in the
 * browser: every explicit color on it falls back.
 */
function paletteStyles(tokens: UITokens): string {
	const { palette, changed, opaque, controlHover } = effectivePalette(tokens)
	const brands = (Object.entries(scaleTokens) as Array<[keyof typeof scaleTokens, SemanticColor]>).filter(([key]) => tokens[key] !== undefined && isColorLiteral(tokens[key])).map(([, color]) => color)
	// The steps that a token of one step sets: `plain` writes them, in every theme.
	const setByStep = new Set((Object.entries(stepTokens) as Array<[keyof typeof stepTokens, readonly [SemanticColor, ScaleStep]]>).filter(([key]) => tokens[key] !== undefined).map(([, [color, step]]) => `${color}-${step}`))
	const recomputed = (surface: PaletteSurface): boolean => (surface.tone ? changed.has(surface.tone) : controlHover === 'changed')
	const computed = Object.fromEntries(themes.map((theme) => [theme, adaptations(palette[theme], { colors: [...changed], surfaces: paletteSurfaces.filter(recomputed).map((surface) => surface.id) })])) as Record<Theme, Adaptations>
	const values: Record<Theme, string[]> = {
		light: [],
		dark: [],
	}
	for (const theme of themes) for (const color of brands) for (const step of scaleSteps) if (!setByStep.has(`${color}-${step}`)) values[theme].push(`  --ui-color-${color}-${step}: ${stepOf(palette[theme].scales[color], step)};`)
	// The focus ring of the page and the neutral surfaces, 3:1 on them by contract: a literal ring, or the step of a
	// brand primary that the theme takes (9 in light, 11 in dark), moved where it does not reach it.
	const ring = tokens.ring !== undefined && isColorLiteral(tokens.ring) ? normalizeColor(tokens.ring) : undefined
	if (ring || (tokens.ring === undefined && brands.includes('primary')))
		for (const theme of themes) {
			const step = ringSteps[theme]
			if (!ring && opaque.get('primary')?.has(step)) continue
			const source = ring ?? stepOf(palette[theme].scales.primary, step)
			const adapted = adaptAll(source, neutralBackgrounds(tokens, theme), minimums.border)
			if (ring || adapted !== source) values[theme].push(`  --ui-color-ring: ${adapted};`)
		}
	const rules: string[] = []
	for (const surface of paletteSurfaces) {
		const declarations: string[] = []
		const unknown = surface.tone && surface.family ? Boolean(opaque.get(surface.tone)?.has(surfaceFamilies[surface.family])) : controlHover === 'opaque'
		for (const color of Object.keys(palette.light.scales) as SemanticColor[]) {
			const fresh = changed.has(color) || recomputed(surface)
			const replaced = opaque.get(color)
			for (const step of scaleSteps) {
				const before = themes.map((theme) => defaultAdaptations[theme][surface.id]?.[color]?.[step])
				const after = themes.map((theme, index) => {
					const adapted = fresh ? computed[theme][surface.id]?.[color]?.[step] : before[index]
					if (unknown) return fallbackOn(surface, step)
					return adapted !== undefined && dependsOn[step].some((other) => replaced?.has(other)) ? fallbackOn(surface, step) : adapted
				})
				if (before.every((value, index) => value === after[index])) continue
				themes.forEach((theme, index) => values[theme].push(`  ${themeVariable(color, step, surface.id)}: ${after[index] ?? 'initial'};`))
				if (before.every((value) => value === undefined)) declarations.push(`    ${adaptedDeclaration(color, step, surface.id)}`)
			}
		}
		// An invalid control on it is its text, as on a custom surface.
		if (unknown) declarations.push(`    --ui-adapt-invalid: ${fallbackOn(surface, '11')};`)
		if (declarations.length) rules.push(`  ${surface.selector} {\n${declarations.join('\n')}\n  }`)
	}
	const blocks = themes.map((theme) => (values[theme].length ? `\n${themeSelectors[theme]} {\n${values[theme].join('\n')}\n}\n` : ''))
	return `${blocks.join('')}${rules.length ? `\n@layer components {\n${rules.join('\n')}\n}\n` : ''}`
}

/**
 * CSS de variables, aplicado después de los valores claros/oscuros del paquete, también en un `[data-theme]` anidado.
 * Un color de marca literal (`primary: '#2563eb'`) se convierte en su escala de cada tema y en los colores adaptados
 * a cada superficie que cambian con él; el resto de tokens se escribe tal cual en todos los temas.
 */
export function tokenStyles(tokens: UITokens | undefined): string {
	// A literal brand color and a literal ring are written per theme, by paletteStyles.
	const entries = (Object.entries(tokens ?? {}) as Array<[keyof UITokens, string]>).filter(([key, value]) => !((Object.hasOwn(scaleTokens, key) || key === 'ring') && isColorLiteral(value)))
	const plain = entries.length ? `\n:root, :root[data-theme], [data-theme] {\n${entries.flatMap(([key, value]) => tokenNames[key].map((name) => `  ${name}: ${value};`)).join('\n')}\n}\n` : ''
	return `${plain}${paletteStyles(tokens ?? {})}`
}

export type { UIDefaults, UIMessageOverrides, UIMessages, UIOptions, UITokens }
