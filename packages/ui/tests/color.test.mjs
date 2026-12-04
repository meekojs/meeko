import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import test from 'node:test'

import * as library from '../dist/color/index.js'
import { contrast, fromOklch, isColorLiteral, luminance, normalizeColor, parseColor, semanticColors, toHex, toOklch } from '../dist/color/index.js'
import { tokenStyles, validateOptions } from '../dist/options.js'

const close = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} ${actual} is not ${expected} ± ${tolerance}`)

test('the contrast of WCAG 2 is exact on the pairs everyone knows', () => {
	assert.equal(luminance('#ffffff'), 1)
	assert.equal(luminance('#000000'), 0)
	assert.equal(contrast('#ffffff', '#000000'), 21)
	assert.equal(contrast('#000000', '#ffffff'), 21, 'symmetric')
	close(contrast('#767676', '#ffffff'), 4.54, 0.005, 'the lightest gray that passes on white')
	close(contrast('#777777', '#ffffff'), 4.48, 0.005, 'and the first one that does not')
	close(contrast('#0000ff', '#ffffff'), 8.59, 0.005)
	close(contrast('#ff0000', '#ffffff'), 4, 0.005)
	close(luminance('#808080'), 0.2159, 0.0001)
})

test('colors are read from hex, rgb(), hsl() and oklch(), opaque, with a clear error otherwise', () => {
	for (const [input, hex] of [
		['#abc', '#aabbcc'],
		['#2563EB', '#2563eb'],
		['#2563ebff', '#2563eb'],
		['rgb(37, 99, 235)', '#2563eb'],
		['rgb(37 99 235 / 1)', '#2563eb'],
		['rgba(37, 99, 235, 100%)', '#2563eb'],
		['rgb(100% 0% 0%)', '#ff0000'],
		['hsl(0 100% 50%)', '#ff0000'],
		['hsl(120deg, 100%, 25%)', '#008000'],
		['hsl(0.5turn 100% 50%)', '#00ffff'],
		['oklch(1 0 0)', '#ffffff'],
		['oklch(0% 0 0)', '#000000'],
	])
		assert.equal(normalizeColor(input), hex, input)
	// An oklch() outside sRGB keeps its lightness and hue with less chroma.
	const vivid = toOklch(parseColor('oklch(0.7 0.4 150)'))
	close(vivid.l, 0.7, 0.01)
	close(vivid.h, 150, 3)
	for (const [input, message] of [
		['#12345', /not a color/],
		['#2563eb80', /opaque/],
		['rgb(37 99 235 / 0.5)', /opaque/],
		['rgb(300 0 0)', /0 to 255/],
		['rgb(1 2)', /three channels/],
		['hsl(10 200% 50%)', /0% to 100%/],
		['oklch(2 0 0)', /lightness/],
		['rgb(a b c)', /must be a number/],
		// The legacy syntax with commas is stricter, as in the browsers: hsl() takes percentages, rgb() one kind of channel.
		['hsl(120, 0.5, 0.5)', /percentages/],
		['hsl(120, 50, 50%)', /percentages/],
		['rgb(255, 50%, 0)', /all numbers or all percentages/],
		['rgb(none, 0, 0)', /none/],
		['rgb(1, 2, 3 / 1)', /commas/],
		['oklch(0.5, 0.1, 20)', /commas/],
	])
		assert.throws(() => parseColor(input), message, input)
	assert.equal(isColorLiteral('#2563eb'), true)
	assert.equal(isColorLiteral(' OKLCH(0.5 0.1 20)'), true)
	assert.equal(isColorLiteral('#12345'), true, 'a hex written wrong is a literal, and an error')
	// A color with something to resolve in the browser is not a literal: a variable, a calculation, a relative color.
	for (const value of ['var(--brand)', 'red', 'color-mix(in oklab, red, blue)', 'light-dark(#fff, #000)', 'hsl(var(--primary))', 'hsl(var(--h) 80% 50%)', 'rgb(from var(--x) r g b)', 'oklch(from #2563eb l c h)', 'rgb(calc(10*2) 0 0)', 'rgb(0 0 0) red']) assert.equal(isColorLiteral(value), false, value)
})

test('OKLCH goes back and forth to the same sRGB color, and out of gamut it keeps the lightness', () => {
	for (const hex of ['#673cdd', '#089158', '#f5df4d', '#000000', '#ffffff', '#808080', '#ff0000']) assert.equal(toHex(fromOklch(toOklch(hex))), hex, hex)
	const mapped = fromOklch({ l: 0.9, c: 0.4, h: 30 })
	for (const channel of [mapped.r, mapped.g, mapped.b]) assert.ok(channel >= 0 && channel <= 1)
	close(toOklch(mapped).l, 0.9, 0.005)
})

test('the library only reads colors, measures their contrast and converts OKLCH: the scales are computed by the browser', async () => {
	assert.deepEqual(Object.keys(library).sort(), ['contrast', 'fromOklch', 'isColorLiteral', 'luminance', 'normalizeColor', 'parseColor', 'semanticColors', 'toHex', 'toOklch'])
	assert.deepEqual(semanticColors, ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger'])
	// What generated and adapted the fixed palette is gone, from the package and from its build.
	const root = new URL('../', import.meta.url)
	for (const gone of ['dist/color/palette.js', 'src/color/palette.ts', 'src/app/styles/adapted.css', 'scripts/build-adapted.mjs']) await assert.rejects(access(new URL(gone, root)), { code: 'ENOENT' }, gone)
	const { scripts } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
	assert.doesNotMatch(JSON.stringify(scripts), /adapted/)
})

test('ui.tokens: a color is written as it is, on every theme, and the browser derives the whole scale from it', () => {
	assert.doesNotThrow(() => validateOptions({ tokens: { primary: '#2563eb', danger: 'oklch(0.6 0.2 25)', success: 'rgb(34 197 94)', accentText: 'hsl(220 80% 40%)' } }))
	for (const [value, message] of [
		['#12345', /ui: tokens\.primary: not a color/],
		['#2563eb80', /ui: tokens\.primary: the color must be opaque/],
		['rgb(300 0 0)', /ui: tokens\.primary: rgb\(\) channels/],
	])
		assert.throws(() => validateOptions({ tokens: { primary: value } }), message)
	assert.throws(() => validateOptions({ tokens: { surfaceHover: 'hsl(1 2 3 4 5)' } }), /ui: tokens\.surfaceHover/)
	assert.throws(() => validateOptions({ tokens: { ring: '#12345' } }), /ui: tokens\.ring: not a color/)
	// Whatever the value (a literal or one only the browser resolves), one block for every theme: step 9 is the brand,
	// and the steps around it follow it in the browser.
	for (const value of ['#2563eb', 'oklch(0.6 0.2 250)', 'var(--brand)', 'hsl(var(--primary))', 'hsl(var(--h) 80% 50%)', 'rgb(from var(--x) r g b)', 'oklch(from #2563eb l c h)', 'rgb(calc(10*2) 0 0)', 'crimson']) {
		assert.doesNotThrow(() => validateOptions({ tokens: { primary: value, accentText: value } }), value)
		assert.equal(tokenStyles({ primary: value }), `\n:root, :root[data-theme], [data-theme] {\n  --ui-color-primary: ${value};\n  --ui-color-primary-9: ${value};\n}\n`, value)
	}
	assert.equal(tokenStyles({ primary: '#2563eb' }), tokenStyles({ primary: '#2563eb' }), 'deterministic')
	// Nothing is computed in Node: no scale by theme, no value derived from the brand, no adapted variable.
	for (const css of [tokenStyles({ primary: '#2563eb' }), tokenStyles({ primary: '#2563eb', danger: '#e11d48', ring: '#ffff00', accentText: '#1e3a8a' })]) {
		assert.doesNotMatch(css, /data-theme='(?:light|dark)'|--ui-adapt|-on-|--ui-color-primary-(?:[1-8]|10|12|contrast)\b/)
		assert.equal(css.match(/\{/g).length, 1, 'a single block')
	}
	assert.equal(tokenStyles({ primary: '#fbbf24', ring: '#ffff00' }), '\n:root, :root[data-theme], [data-theme] {\n  --ui-color-primary: #fbbf24;\n  --ui-color-primary-9: #fbbf24;\n  --ui-color-ring: #ffff00;\n}\n', 'the ring is the one that is set, in the order of the options')
	assert.equal(tokenStyles({ accentText: 'var(--text)', onPrimary: '#ffffff' }), '\n:root, :root[data-theme], [data-theme] {\n  --ui-color-primary-text: var(--text);\n  --ui-color-primary-11: var(--text);\n  --ui-color-primary-contrast: #ffffff;\n}\n')
	assert.equal(tokenStyles({}), '')
	assert.equal(tokenStyles(undefined), '')
	assert.equal(tokenStyles({ radius: '0.5rem' }), '\n:root, :root[data-theme], [data-theme] {\n  --ui-radius-md: 0.5rem;\n}\n')
})
