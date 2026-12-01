// Genera, con la biblioteca de color (src/color), los colores explícitos adaptados a cada superficie semántica:
// src/app/styles/adapted.css, que importa la hoja principal, y src/color/palette.ts, la paleta y sus adaptaciones por
// defecto que lee `ui.tokens` (src/options.ts) para calcular las de un color de marca. Ambos se versionan y
// tests/adapted.test.mjs comprueba que coinciden con este generador. Uso: pnpm -F @meekojs/ui run generate:adapted
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { adaptations, adaptedDeclaration, adaptedVariable, paletteSurfaces, scaleSteps, semanticColors, surfaceFamilies, themeVariable } from '../src/color/index.ts'

const styles = new URL('../src/app/styles/', import.meta.url)
const themes = ['light', 'dark']

/** The declarations of the top-level rule whose selectors start with `selector`. */
function block(css, selector) {
	const match = new RegExp(`(?:^|\\n)${selector.replace(/[[\]()'.]/g, '\\$&')}(?:,\\s*[^{,]+)* \\{`).exec(css)
	if (!match) throw new Error(`no hay un bloque ${selector}`)
	const body = css.slice(match.index, css.indexOf('\n}', match.index))
	return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]))
}

/** The palette of each theme, read from palette.css and tokens.css: the source of truth stays there. */
export function readPalette(read = (name) => readFileSync(new URL(name, styles), 'utf8')) {
	const palette = read('palette.css')
	const tokens = read('tokens.css')
	const raw = { light: block(palette, ':root'), dark: block(palette, ":root[data-theme='dark']") }
	const semantic = { light: block(tokens, ':root'), dark: { ...block(tokens, ':root'), ...block(tokens, ":root[data-theme='dark']") } }
	const source = { primary: 'primary', secondary: 'pink', neutral: 'surface', success: 'success', info: 'info', warning: 'warning', danger: 'danger' }
	const hex = (theme, name) => {
		const value = raw[theme][name] ?? semantic[theme][name]
		if (!/^#[0-9a-f]{6}$/.test(value ?? '')) throw new Error(`${theme}: ${name} no es un hex: ${value}`)
		return value
	}
	const result = {}
	for (const theme of themes) {
		const scales = {}
		for (const color of semanticColors) {
			const scale = source[color]
			scales[color] = {
				steps: Array.from({ length: 12 }, (_, index) => hex(theme, `--ui-color-${scale}-${index + 1}`)),
				contrast: hex(theme, `--ui-color-${scale}-contrast`),
				contrastHover: hex(theme, `--ui-color-${scale}-contrast-hover`),
			}
		}
		// The fill of a neutral soft card: --ui-color-control-hover, a step of the neutral scale.
		const controlHover = /^var\(--ui-color-surface-(\d+)\)$/.exec(semantic[theme]['--ui-color-control-hover'] ?? '')?.[1]
		if (!controlHover) throw new Error(`${theme}: --ui-color-control-hover no es un paso de surface`)
		result[theme] = { scales, controlHover: scales.neutral.steps[Number(controlHover) - 1] }
	}
	return result
}

const indent = (lines, depth = 1) => lines.map((line) => `${'\t'.repeat(depth)}${line}`)

/**
 * The fallback of the surfaces whose colors are only known in the browser: a custom `surface`, `color="auto"` and the
 * hues of Radix. Every explicit color falls back to the surface, a fixed mix towards its foreground: the text (11, 12)
 * is the foreground, the strong borders (7, 8) 75 % of it and the decorative one (6) 30 % over the surface, and the
 * fills (1-5) are the surface itself shaded away from the text, as its fields are (surfaces.css). The solid (9, 10) and
 * its text keep their own pair. The hue is lost; the contrast is that of the foreground on its surface.
 */
const runtimeSteps = ['1', '2', '3', '4', '5', '6', '7', '8', '11', '12']
const runtime = {
	solid: {
		ink: 'var(--ui-tone-contrast)',
		steps: {
			1: 'color-mix(in oklab, var(--ui-adapt-shade) 5%, var(--ui-tone-9))',
			2: 'color-mix(in oklab, var(--ui-adapt-shade) 10%, var(--ui-tone-9))',
			3: 'color-mix(in oklab, var(--ui-adapt-shade) 15%, var(--ui-tone-9))',
			4: 'color-mix(in oklab, var(--ui-adapt-shade) 20%, var(--ui-tone-9))',
			5: 'color-mix(in oklab, var(--ui-adapt-shade) 25%, var(--ui-tone-9))',
			6: 'color-mix(in oklab, var(--ui-adapt-ink) 30%, var(--ui-tone-9))',
			7: 'color-mix(in oklab, var(--ui-adapt-ink) 75%, var(--ui-tone-9))',
		},
	},
	soft: { ink: 'var(--ui-tone-12)', steps: { 1: 'var(--ui-tone-2)', 2: 'var(--ui-tone-4)', 3: 'var(--ui-tone-4)', 4: 'var(--ui-tone-5)', 5: 'var(--ui-tone-6)', 6: 'var(--ui-tone-6)', 7: 'var(--ui-tone-11)' } },
	subtle: { ink: 'var(--ui-tone-12)', steps: { 1: 'var(--ui-tone-1)', 2: 'var(--ui-tone-3)', 3: 'var(--ui-tone-3)', 4: 'var(--ui-tone-4)', 5: 'var(--ui-tone-5)', 6: 'var(--ui-tone-6)', 7: 'var(--ui-tone-11)' } },
}

const semanticTones = semanticColors.map((color) => `.tone-${color}`).join(', ')
const families = Object.keys(surfaceFamilies)

/** The rules of the surfaces of `families` whose tone is not semantic, and the custom one with the solid family. */
const runtimeSelectors = (list) => [...(list.includes('solid') ? ['.ui-surface'] : []), ...list.flatMap((family) => [`.ui-surface-${family}:not(${semanticTones})`, `.ui-paint-${family}:not(${semanticTones})`])]

/** The content of adapted.css and of src/color/palette.ts, from the palette of each theme. */
export function generate(palette = readPalette()) {
	const adapted = Object.fromEntries(themes.map((theme) => [theme, adaptations(palette[theme])]))
	// Every slot that changes in either theme: a rule points the context at it, and both themes declare it.
	const slots = paletteSurfaces.map((surface) => ({
		surface,
		entries: semanticColors.flatMap((color) => scaleSteps.filter((step) => themes.some((theme) => adapted[theme][surface.id][color]?.[step])).map((step) => [color, step])),
	}))
	const themeBlock = (theme) => slots.flatMap(({ surface, entries }) => entries.map(([color, step]) => `${themeVariable(color, step, surface.id)}: ${adapted[theme][surface.id][color]?.[step] ?? 'initial'};`))
	const every = semanticColors.flatMap((color) => scaleSteps.map((step) => [color, step]))
	const css = `/*
 * The explicit colors on the colored surfaces: generated by scripts/build-adapted.mjs from palette.css and tokens.css
 * with the color library of the package (src/color): do not edit by hand.
 *
 * A tone of a semantic color (tones.css) reads every step as \`var(--ui-adapt-<color>-<step>, var(--ui-color-<color>-<step>))\`.
 * The page, any theme inside another and the neutral surfaces leave --ui-adapt-* unset, so a color there is its own
 * step, untouched. Each semantic surface (the solid, soft and subtle one of each color, and the fill of a neutral soft
 * card) declares the steps that do not reach their minimum on it, and only those: the text (11, 12) 4.5:1, the borders
 * (7, 8) 3:1, the solid (9, 10) 3:1 with its text 4.5:1 on it, and where the text changes, the fills under it (1-5)
 * 4.5:1 against the new text and the decorative border (6) 1.5:1. A step moves only its OKLCH lightness, to the closest
 * one that reaches the minimum, so it keeps its hue. The values are per theme: below, \`--ui-color-<color>-<step>-on-<surface>\`,
 * \`initial\` (the step itself) where that theme does not need it.
 *
 * The surface declares them for what is inside it, so the tone of the surface itself, on the same element, reads its
 * own scale untouched: a card is painted with the color it was given, and its content adapts to it. A component that is
 * a tone and a surface splits into a painted root (ui-paint-*) and a context inside it (ui-context-*, surfaces.css):
 * the root declares the adapted colors too, and its children inherit them.
 *
 * The surfaces only known in the browser (a custom \`surface\`, \`color="auto"\`, the hues of Radix) cannot be computed
 * here: on them an explicit color falls back to the surface, a fixed mix towards its foreground (the text is the
 * foreground, the borders 75 % and 30 % of it, the fills the surface shaded, the solid its own pair), and an invalid
 * control is the foreground (--ui-adapt-invalid). The hue is lost there. The hues of Radix keep their own steps on
 * every surface: they are not adapted.
 */
:root,
[data-theme='light'] {
${indent(themeBlock('light')).join('\n')}
}

:root[data-theme='dark'],
[data-theme='dark'] {
${indent(themeBlock('dark')).join('\n')}
}

@layer components {
	/* Unset on the page, on a theme inside another and on every surface, so that none inherits the colors of the one around it. */
${indent([':root,', '[data-theme],', '.ui-surface,', ...['neutral', 'raised', ...families].map((family) => `.ui-surface-${family},`), ...families.map((family, index) => `.ui-paint-${family}${index === families.length - 1 ? ' {' : ','}`)]).join('\n')}
${indent(
	every.map(([color, step]) => `${adaptedVariable(color, step)}: initial;`),
	2,
).join('\n')}
		--ui-adapt-invalid: initial;
	}

	/* The surfaces only known in the browser: the surface itself, its foreground (ink) and its shaded fills. */
${indent(runtimeSelectors(families)).join(',\n')} {
${indent(
	semanticColors.flatMap((color) => runtimeSteps.map((step) => `${adaptedVariable(color, step)}: var(--ui-adapt-runtime-${step});`)),
	2,
).join('\n')}
		--ui-adapt-invalid: var(--ui-adapt-ink);
	}

${families
	.map((family) => {
		const { ink, steps } = runtime[family]
		const values = { ...steps, 8: steps[7], 11: 'var(--ui-adapt-ink)', 12: 'var(--ui-adapt-ink)' }
		return [`${indent(runtimeSelectors([family])).join(',\n')} {`, `\t\t--ui-adapt-ink: ${ink};`, ...(family === 'solid' ? ['\t\t/* Without relative color, the shade is the text, as the fields of a solid surface. */', '\t\t--ui-adapt-shade: var(--ui-tone-contrast);'] : []), ...runtimeSteps.map((step) => `\t\t--ui-adapt-runtime-${step}: ${values[step]};`), '\t}'].join('\n')
	})
	.join('\n\n')}

	/* The shade of a solid one: away from its text where the pair is tight, as --ui-surface-shade (surfaces.css). */
	@supports (color: oklch(from red l c h)) {
${indent(runtimeSelectors(['solid']), 2).join(',\n')} {
			--ui-adapt-side: oklch(from color-mix(in oklab, var(--ui-tone-9) 50%, oklch(from var(--ui-tone-contrast) calc(1 - l) 0 0)) clamp(0, (l - 0.5) * 10000, 1) 0 0);
			--ui-adapt-shade: oklch(from color-mix(in oklab, var(--ui-tone-9) 50%, var(--ui-adapt-side)) calc(clamp(0, (0.2 - l) * 10000, 1) + clamp(0, (l - 0.5) * 10000, 1) - clamp(0, (l - 0.9) * 10000, 1)) 0 0);
		}
	}

	/* The semantic surfaces: the steps that change on each one, in either theme. */
${slots
	.filter(({ entries }) => entries.length)
	.map(({ surface, entries }) =>
		[
			`\t${surface.selector} {`,
			...indent(
				entries.map(([color, step]) => adaptedDeclaration(color, step, surface.id)),
				2,
			),
			'\t}',
		].join('\n'),
	)
	.join('\n\n')}

	/* A semantic tone on its own surface paints with its own scale: the adapted colors above are for what is inside it. */
${semanticColors
	.map((color) =>
		[
			`\t.tone-${color}:is(${families.flatMap((family) => [`.ui-surface-${family}`, `.ui-paint-${family}`]).join(', ')}) {`,
			...indent(
				scaleSteps.map((step) => `--ui-tone-${step}: var(--ui-color-${color}-${step});`),
				2,
			),
			'\t}',
		].join('\n'),
	)
	.join('\n\n')}
}
`
	const source = `// Generado por scripts/build-adapted.mjs a partir de palette.css y tokens.css: no lo edites a mano.
import type { Adaptations, Theme, ThemePalette } from './index'

/** La paleta de cada tema: las escalas de los colores semánticos y el relleno de un control bajo el puntero. */
export const defaultPalette: Readonly<Record<Theme, ThemePalette>> = ${JSON.stringify(palette, null, '\t')}

/** Los pasos que cambian de cada color sobre cada superficie semántica, con la paleta por defecto. */
export const defaultAdaptations: Readonly<Record<Theme, Adaptations>> = ${JSON.stringify(adapted, null, '\t')}
`
	return { css, source }
}

if (import.meta.main) {
	const { css, source } = generate()
	writeFileSync(new URL('adapted.css', styles), css)
	writeFileSync(new URL('../src/color/palette.ts', import.meta.url), source)
	console.log(`Generados ${fileURLToPath(new URL('adapted.css', styles))} y src/color/palette.ts`)
}
