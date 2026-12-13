import type { UIDefaults, UIMergeOptions, UIOptions, UITokens } from './app/types/config'
import type { UIMessageOverrides, UIMessages, UIMessagesConfig } from './app/types/messages'

import { builtinMessages, canonicalLocale } from './app/utils/messages'
import { isColorLiteral, parseColor } from './color'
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
	fontMono: ['--ui-font-mono'],
	controlPadding: ['--ui-control-padding-md'],
	controlHeight: ['--ui-control-height-md'],
	controlWeight: ['--ui-control-font-weight'],
	controlFontSize: ['--ui-control-font-size'],
	accentSoft: ['--ui-color-primary-soft', '--ui-color-primary-3'],
	accentText: ['--ui-color-primary-text', '--ui-color-primary-11'],
} satisfies Record<Exclude<keyof UITokens, 'page'>, readonly string[]>

/** The tokens of a color, whose literal values the library reads: a literal written wrong is an error when the module loads. */
const colorKeys = new Set<string>(['primary', 'secondary', 'success', 'info', 'warning', 'danger', 'primaryHover', 'onPrimary', 'accentSoft', 'accentText', 'surfaceHover', 'ring'])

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

/** The name of a theme variable as its class writes it after its prefix: `body`, `2xs`, `display-lg`. */
const sizeName = /^[a-z0-9][a-z0-9._-]*$/i

/** The lists of `ui.merge`, and the prefix of the class each name goes after (`text-body`, `tracking-wide`). */
const mergeLists = { textSizes: 'text-', trackings: 'tracking-', fontWeights: 'font-', radii: 'rounded-' } as const
/** What each list holds, as the errors name it. */
const mergeNouns = { textSizes: 'size', trackings: 'name', fontWeights: 'name', radii: 'name' } as const

function validateMerge(merge: unknown): void {
	object(merge, 'merge')
	for (const key of Object.keys(merge)) if (!Object.hasOwn(mergeLists, key)) throw new TypeError(`ui: unknown option merge.${key}; merge accepts ${Object.keys(mergeLists).join(', ')}`)
	for (const [key, prefix] of Object.entries(mergeLists) as [keyof typeof mergeLists, string][]) {
		const names = (merge as Record<string, unknown>)[key]
		if (names === undefined) continue
		if (!Array.isArray(names)) throw new TypeError(`ui: merge.${key} must be an array of ${mergeNouns[key] === 'size' ? 'size names' : 'names'} such as "body"`)
		for (const [index, size] of names.entries()) {
			const name = `merge.${key}[${index}] ${JSON.stringify(size)}`
			// The usual slip, and a silent one: `text-body` would register `text-text-body`.
			if (typeof size === 'string' && size.startsWith(prefix)) throw new TypeError(`ui: ${name} names the class; write the ${mergeNouns[key]} alone, ${JSON.stringify(size.slice(prefix.length))}`)
			if (typeof size !== 'string' || !sizeName.test(size)) throw new TypeError(`ui: invalid ${name}; use the name of the ${mergeNouns[key] === 'size' ? 'size' : 'theme variable'}, such as "body"`)
		}
	}
}

const pageThemes = ['light', 'dark'] as const
const pageVariables = { surface: '--ui-color-surface-1', text: '--ui-color-surface-12' } as const

/** Valida `ui.tokens.page`: un objeto por tema (`light`, `dark`) con `surface` y `text` como valores CSS. */
function validatePage(page: unknown): void {
	object(page, 'tokens.page')
	for (const [theme, neutral] of Object.entries(page)) {
		if (!pageThemes.includes(theme as (typeof pageThemes)[number])) throw new TypeError(`ui: unknown theme tokens.page.${theme}; use "light" or "dark"`)
		object(neutral, `tokens.page.${theme}`)
		for (const [key, value] of Object.entries(neutral)) {
			if (!Object.hasOwn(pageVariables, key)) throw new TypeError(`ui: unknown token tokens.page.${theme}.${key}`)
			if (typeof value !== 'string' || !value.trim() || /[;{}\r\n]/.test(value)) throw new TypeError(`ui: invalid CSS value for tokens.page.${theme}.${key}`)
		}
	}
}

/** Valida opciones antes de escribir CSS o serializar defaults al cliente. */
export function validateOptions(options: UIOptions): void {
	object(options, 'options')
	for (const key of Object.keys(options)) if (!['tokens', 'defaults', 'locale', 'messages', 'base', 'merge'].includes(key)) throw new TypeError(`ui: unknown option ${key}`)
	if (options.base !== undefined && typeof options.base !== 'boolean') throw new TypeError('ui: base must be a boolean')
	if (options.locale !== undefined && (typeof options.locale !== 'string' || !validLocale(options.locale))) throw new TypeError('ui: locale must be a language tag such as "en" or "pt-BR"')
	if (options.messages !== undefined) validateMessages(options.messages)
	if (options.tokens !== undefined) {
		object(options.tokens, 'tokens')
		for (const [key, value] of Object.entries(options.tokens)) {
			if (key === 'page') {
				validatePage(value)
				continue
			}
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
	if (options.merge !== undefined) validateMerge(options.merge)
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

/**
 * CSS de variables, aplicado después de los valores claros/oscuros del paquete, también en un `[data-theme]` anidado.
 * Un color de marca (`primary: '#2563eb'`) es el paso 9 de su escala: el resto de pasos y su texto se derivan de él
 * en el navegador (palette.css), en cada tema.
 */
export function tokenStyles(tokens: UITokens | undefined): string {
	const { page, ...rest } = tokens ?? {}
	const entries = Object.entries(rest) as Array<[Exclude<keyof UITokens, 'page'>, string]>
	let css = entries.length ? `\n:root, :root[data-theme], [data-theme] {\n${entries.flatMap(([key, value]) => tokenNames[key].map((name) => `  ${name}: ${value};`)).join('\n')}\n}\n` : ''
	// The selectors of palette.css that set the page's neutral per theme, so these rules replace it and nothing else.
	const selectors = { light: ":root, [data-theme='light']", dark: ":root[data-theme='dark'], [data-theme='dark']" }
	for (const theme of pageThemes) {
		const lines = Object.entries(page?.[theme] ?? {}).map(([key, value]) => `  ${pageVariables[key as keyof typeof pageVariables]}: ${value};`)
		if (lines.length) css += `\n${selectors[theme]} {\n${lines.join('\n')}\n}\n`
	}
	return css
}

export type { UIDefaults, UIMergeOptions, UIMessageOverrides, UIMessages, UIOptions, UITokens }
