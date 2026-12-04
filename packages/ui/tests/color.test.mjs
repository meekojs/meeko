import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { adapt, adaptations, adaptScale, brandScale, contrast, contrastText, fromOklch, isColorLiteral, luminance, minimums, normalizeColor, paletteSurfaces, parseColor, scaleSteps, stepOf, toHex, toOklch } from '../dist/color/index.js'
import { defaultAdaptations, defaultPalette } from '../dist/color/palette.js'
import { tokenStyles, validateOptions } from '../dist/options.js'
import { generate } from '../scripts/build-adapted.mjs'

const close = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} ${actual} is not ${expected} ± ${tolerance}`)
const brands = ['#2563eb', '#facc15', '#0f172a', '#22c55e', '#e11d48', '#0ea5e9', '#7c3aed', '#ffffff', '#000000', '#808080', 'oklch(0.7 0.25 150)']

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

test('adapt keeps a color that already reaches the minimum, and otherwise moves only its lightness to the closest one that does', () => {
	assert.equal(adapt('#087f4c', '#ffffff', 4.5), '#087f4c', 'a passing color is untouched')
	assert.equal(adapt('#087F4C', '#ffffff', 4.5), '#087f4c', 'normalized')
	for (const [color, background] of [
		['#6644d2', '#673cdd'],
		['#cb2d4c', '#673cdd'],
		['#087f4c', '#cf2c4d'],
		['#ff9ba5', '#ff5d71'],
		['#808080', '#777777'],
		['#89ff00', '#ffffff'],
	]) {
		for (const minimum of [3, 4.5]) {
			const result = adapt(color, background, minimum)
			assert.ok(result && contrast(result, background) >= minimum, `${color} on ${background} at ${minimum}: ${result}`)
			// The hue of a colored step survives (the gamut may take some chroma).
			const [before, after] = [toOklch(color), toOklch(result)]
			if (before.c > 0.05 && after.c > 0.03) assert.ok(Math.abs(((after.h - before.h + 540) % 360) - 180) < 12, `${color} keeps its hue: ${before.h} → ${after.h}`)
			assert.equal(adapt(color, background, minimum), result, 'deterministic')
		}
	}
	// No color reaches 21:1 on a gray, and either white or black reaches 4.58:1 on anything.
	assert.equal(adapt('#808080', '#808080', 21), undefined)
	for (const background of ['#767676', '#777777', '#7a7a7a', '#808080']) assert.ok(adapt('#808080', background, 4.5), background)
})

test('adapt is monotonic: a higher minimum moves the color at least as far, never less', () => {
	for (const [color, background] of [
		['#6644d2', '#673cdd'],
		['#cb2d4c', '#8b6600'],
		['#75f0af', '#7642ff'],
	]) {
		let distance = 0
		let reached = 0
		for (const minimum of [1.5, 2, 3, 4, 4.5, 5, 6, 7]) {
			const result = adapt(color, background, minimum)
			if (!result) break
			const moved = Math.abs(toOklch(result).l - toOklch(color).l)
			assert.ok(moved >= distance - 1e-9, `${color} on ${background}: ${minimum} moves ${moved}, less than ${distance}`)
			assert.ok(contrast(result, background) >= reached - 1e-9)
			distance = moved
			reached = contrast(result, background)
		}
	}
})

test('a brand scale anchors step 9 on the color and reaches the documented minimums in both themes', () => {
	for (const brand of brands)
		for (const theme of ['light', 'dark']) {
			const scale = brandScale(brand, theme)
			const step = (n) => stepOf(scale, String(n))
			const name = `${brand} ${theme}`
			assert.equal(step(9), normalizeColor(brand), `${name}: step 9 is the color`)
			assert.equal(scale.steps.length, 12)
			for (const fill of [2, 3, 4, 5]) {
				assert.ok(contrast(step(11), step(fill)) >= 4.5, `${name}: 11 on ${fill} ${contrast(step(11), step(fill)).toFixed(2)}`)
				assert.ok(contrast(step(12), step(fill)) >= 4.5, `${name}: 12 on ${fill}`)
			}
			for (const border of [7, 8]) assert.ok(contrast(step(border), step(2)) >= 3, `${name}: ${border} on 2 ${contrast(step(border), step(2)).toFixed(2)}`)
			assert.ok(contrast(scale.contrast, step(9)) >= 4.5, `${name}: the text of the solid`)
			assert.ok(contrast(scale.contrastHover, step(10)) >= 4.5, `${name}: the text of the hovered solid`)
			assert.equal(scale.contrast, contrastText(step(9)), 'white where it reaches 4.5:1, as the palette')
			assert.deepEqual(brandScale(brand, theme), scale, 'deterministic')
		}
	// The fills follow the theme: near white in light, near black in dark.
	assert.ok(toOklch(brandScale('#2563eb', 'light').steps[0]).l > 0.98)
	assert.ok(toOklch(brandScale('#2563eb', 'dark').steps[0]).l < 0.25)
})

/** Every documented minimum that the steps of `scale`, adapted with `changed`, miss on `background`. */
function failedMinimums(scale, changed, background) {
	const value = (step) => changed[step] ?? stepOf(scale, step)
	const failed = []
	const check = (what, ratio, minimum) => ratio < minimum && failed.push(`${what} ${ratio.toFixed(2)} < ${minimum}`)
	for (const step of ['11', '12']) check(step, contrast(value(step), background), minimums.text)
	for (const step of ['7', '8']) check(step, contrast(value(step), background), minimums.border)
	// The solid and its hover, 3:1 on the surface, each with its text at 4.5:1 on it.
	for (const step of ['9', '10']) check(step, contrast(value(step), background), minimums.solid)
	check('contrast on 9', contrast(value('contrast'), value('9')), minimums.text)
	check('contrast-hover on 10', contrast(value('contrast-hover'), value('10')), minimums.text)
	if (changed['11']) {
		for (const fill of ['1', '2', '3', '4', '5']) check(`11 on ${fill}`, contrast(value('11'), value(fill)), minimums.text)
		check('6', contrast(value('6'), background), minimums.decoration)
	}
	return failed
}

/** A seeded generator (mulberry32): the same random trials on every run. */
function random(seed) {
	let state = seed >>> 0
	return () => {
		state = (state + 0x6d2b79f5) >>> 0
		let value = Math.imul(state ^ (state >>> 15), 1 | state)
		value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
		return ((value ^ (value >>> 14)) >>> 0) / 4294967296
	}
}

test('the steps adapted to a surface reach their minimums there, and the fills stay under the text that moved', () => {
	for (const theme of ['light', 'dark'])
		for (const surface of paletteSurfaces) {
			const background = surface.background(defaultPalette[theme])
			for (const [color, scale] of Object.entries(defaultPalette[theme].scales)) {
				const changed = adaptScale(scale, background)
				assert.deepEqual(changed, defaultAdaptations[theme][surface.id][color] ?? {}, `${theme} ${color} on ${surface.id}: the committed adaptation`)
				const name = `${theme} ${color} on ${surface.id}`
				assert.deepEqual(failedMinimums(scale, changed, background), [], name)
				// Only what does not reach its minimum changes.
				for (const step of ['11', '12']) if (contrast(stepOf(scale, step), background) >= minimums.text) assert.equal(changed[step], undefined, `${name}: ${step} already passed`)
				if (contrast(stepOf(scale, '9'), background) >= minimums.solid) assert.equal(changed['9'], undefined, `${name}: 9 already passed`)
			}
		}
})

test('with a brand scale in any color, every adapted step reaches its documented minimum on every semantic surface', () => {
	const next = random(20_261_201)
	const brandable = ['primary', 'secondary', 'success', 'info', 'warning', 'danger']
	const failed = []
	for (let trial = 0; trial < 60; trial++) {
		const brand = toHex({ r: next(), g: next(), b: next() })
		const color = brandable[Math.floor(next() * brandable.length)]
		for (const theme of ['light', 'dark']) {
			const palette = { ...defaultPalette[theme], scales: { ...defaultPalette[theme].scales, [color]: brandScale(brand, theme) } }
			// What ui.tokens recomputes: the brand on every surface, and every color on the surfaces of the brand.
			const surfaces = paletteSurfaces.filter((surface) => surface.tone === color).map((surface) => surface.id)
			const adapted = adaptations(palette, { colors: [color], surfaces })
			for (const surface of paletteSurfaces) {
				const background = surface.background(palette)
				for (const [other, scale] of Object.entries(palette.scales)) {
					if (other !== color && !surfaces.includes(surface.id)) continue
					for (const miss of failedMinimums(scale, adapted[surface.id][other] ?? {}, background)) failed.push(`${brand} as ${color}, ${theme}: ${other} on ${surface.id}: ${miss}`)
				}
			}
		}
	}
	assert.deepEqual(failed, [])
})

test('adapted.css and src/color/palette.ts are what the generator writes from palette.css and tokens.css', async () => {
	const { css, source } = generate()
	assert.equal(await readFile(new URL('../src/app/styles/adapted.css', import.meta.url), 'utf8'), css, 'run pnpm -F @meekojs/ui run generate:adapted')
	assert.equal(await readFile(new URL('../src/color/palette.ts', import.meta.url), 'utf8'), source, 'run pnpm -F @meekojs/ui run generate:adapted')
	// The page, a theme inside another and the neutral surfaces unset every adapted variable; each semantic surface
	// declares only what changes, and its own tone reads its scale untouched.
	assert.match(css, /@layer components \{\n\t\/\* Unset on the page[^\n]*\n\t:root,\n\t\[data-theme\],\n\t\.ui-surface,\n\t\.ui-surface-neutral,\n\t\.ui-surface-raised,/)
	assert.match(css, /\t--ui-adapt-success-11: initial;/)
	assert.match(css, /\.tone-danger:is\(\.ui-surface-solid, \.ui-paint-solid\) \{[^}]*--ui-adapt-success-11: var\(--ui-color-success-11-on-danger-solid\);/)
	assert.match(css, /\.tone-danger:is\(\.ui-surface-solid, \.ui-paint-solid, \.ui-surface-soft, \.ui-paint-soft, \.ui-surface-subtle, \.ui-paint-subtle\) \{\n\t\t--ui-tone-1: var\(--ui-color-danger-1\);/)
	assert.match(css, /\.ui-adapt-control-hover \{[^}]*--ui-adapt-success-11: var\(--ui-color-success-11-on-control-hover\);/)
	// Every value of a theme is declared in the other one too, `initial` where it does not change there.
	const names = (block) => [...block.matchAll(/(--ui-color-[\w-]+-on-[\w-]+):/g)].map(([, name]) => name)
	const [light, dark] = css.split(":root[data-theme='dark'],")
	assert.deepEqual(names(light), names(dark.slice(0, dark.indexOf('@layer'))))
	assert.ok(css.length < 200_000, `adapted.css weighs ${css.length} bytes`)
})

test('ui.tokens: a literal brand color becomes its scale in each theme and the adapted colors that change with it', () => {
	assert.doesNotThrow(() => validateOptions({ tokens: { primary: '#2563eb', danger: 'oklch(0.6 0.2 25)', success: 'rgb(34 197 94)', accentText: 'hsl(220 80% 40%)' } }))
	for (const [value, message] of [
		['#12345', /ui: tokens\.primary: not a color/],
		['#2563eb80', /ui: tokens\.primary: the color must be opaque/],
		['rgb(300 0 0)', /ui: tokens\.primary: rgb\(\) channels/],
	])
		assert.throws(() => validateOptions({ tokens: { primary: value } }), message)
	assert.throws(() => validateOptions({ tokens: { surfaceHover: 'hsl(1 2 3 4 5)' } }), /ui: tokens\.surfaceHover/)
	// A dynamic color is not a literal: it is valid, as before the brand scales, and written as it is.
	for (const value of ['hsl(var(--primary))', 'hsl(var(--h) 80% 50%)', 'rgb(from var(--x) r g b)', 'oklch(from #2563eb l c h)', 'rgb(calc(10*2) 0 0)']) {
		assert.doesNotThrow(() => validateOptions({ tokens: { primary: value, accentText: value } }), value)
		const plain = tokenStyles({ primary: value })
		assert.ok(plain.startsWith(`\n:root, :root[data-theme], [data-theme] {\n  --ui-color-primary: ${value};\n  --ui-color-primary-9: ${value};\n}\n`), value)
		assert.doesNotMatch(plain, /--ui-color-primary-9: #/, `${value}: no scale`)
	}

	const css = tokenStyles({ primary: '#2563eb' })
	assert.equal(tokenStyles({ primary: '#2563eb' }), css, 'deterministic')
	const light = css.slice(css.indexOf(":root, [data-theme='light'] {"), css.indexOf(":root[data-theme='dark']"))
	const dark = css.slice(css.indexOf(":root[data-theme='dark'], [data-theme='dark'] {"))
	for (const block of [light, dark]) {
		assert.match(block, /--ui-color-primary-9: #2563eb;/, 'step 9 is the color in both themes')
		for (const step of scaleSteps) assert.match(block, new RegExp(`--ui-color-primary-${step}: #[0-9a-f]{6};`), step)
		assert.match(block, /--ui-color-primary-11-on-danger-solid: (?:#[0-9a-f]{6}|initial);/, 'the brand on the other surfaces')
		assert.match(block, /--ui-color-success-11-on-primary-solid: (?:#[0-9a-f]{6}|initial);/, 'and the other colors on the brand')
	}
	assert.notEqual(/--ui-color-primary-11: (#[0-9a-f]{6})/.exec(light)[1], /--ui-color-primary-11: (#[0-9a-f]{6})/.exec(dark)[1], 'a scale of its own per theme')
	assert.doesNotMatch(css, /:root, :root\[data-theme\], \[data-theme\]/, 'no value for every theme')
	// Every adapted value of the brand reaches its minimum: the light text of primary on the solid danger surface.
	const scale = brandScale('#2563eb', 'light')
	const text = /--ui-color-primary-11-on-danger-solid: (#[0-9a-f]{6});/.exec(light)?.[1] ?? scale.steps[10]
	assert.ok(contrast(text, defaultPalette.light.scales.danger.steps[8]) >= 4.5)
	// A slot that only the brand adapts gets a rule of its surface, in the layer of the components.
	assert.match(css, /@layer components \{\n {2}\.tone-[a-z]+:is\(\.ui-surface-[a-z]+, \.ui-paint-[a-z]+\) \{\n {4}--ui-adapt-primary-[\w-]+: var\(--ui-color-primary-[\w-]+-on-[\w-]+\);/)
})

/** The value of every adapted slot in a theme after `css`: what ui.tokens writes, or else the one of the package. */
function slotsAfter(css, theme) {
	const start = css.indexOf(theme === 'light' ? ":root, [data-theme='light'] {" : ":root[data-theme='dark'], [data-theme='dark'] {")
	const block = start < 0 ? '' : css.slice(start, css.indexOf('\n}\n', start))
	const written = Object.fromEntries([...block.matchAll(/(--ui-color-[\w-]+-on-[\w-]+): ([^;]+);/g)].map(([, name, value]) => [name, value]))
	return (color, step, surface) => {
		const name = `--ui-color-${color}-${step}-on-${surface}`
		const value = Object.hasOwn(written, name) ? written[name] : defaultAdaptations[theme][surface]?.[color]?.[step]
		return value === 'initial' ? undefined : value
	}
}

test('ui.tokens: a color set to something only the browser resolves keeps its old behavior where it cannot be adapted', () => {
	const css = tokenStyles({ primary: 'var(--brand)' })
	assert.match(css, /^\n:root, :root\[data-theme\], \[data-theme\] \{\n {2}--ui-color-primary: var\(--brand\);\n {2}--ui-color-primary-9: var\(--brand\);\n\}\n/)
	assert.doesNotMatch(css, /--ui-color-primary-9: #/, 'no scale')
	for (const theme of ['light', 'dark']) {
		const slot = slotsAfter(css, theme)
		for (const surface of paletteSurfaces) {
			if (surface.id === 'primary-solid') continue
			for (const step of scaleSteps) {
				const before = defaultAdaptations[theme][surface.id]?.primary?.[step]
				// Step 9 and its text are the brand and its own pair: they cannot be adapted.
				if (step === '9' || step === 'contrast') assert.equal(slot('primary', step, surface.id), undefined, `${theme} primary-${step} on ${surface.id}`)
				// The other steps of primary are the palette's: their adaptations stay.
				else assert.equal(slot('primary', step, surface.id), before, `${theme} primary-${step} on ${surface.id}`)
			}
			// The other colors on a surface that is not the brand keep theirs too.
			for (const color of ['success', 'danger', 'neutral']) for (const step of scaleSteps) assert.equal(slot(color, step, surface.id), defaultAdaptations[theme][surface.id]?.[color]?.[step], `${theme} ${color}-${step} on ${surface.id}`)
		}
		// What the review measured: primary text inside a secondary solid card, 1.21:1 when it was turned off.
		const text = slot('primary', '11', 'secondary-solid') ?? defaultPalette[theme].scales.primary.steps[10]
		assert.ok(contrast(text, defaultPalette[theme].scales.secondary.steps[8]) >= 4.5, `${theme}: primary text on a secondary solid card ${contrast(text, defaultPalette[theme].scales.secondary.steps[8]).toFixed(2)}`)
		// The solid surface of the brand is only known in the browser: every color on it falls back to its text.
		for (const color of ['primary', 'success', 'danger', 'neutral']) {
			assert.equal(slot(color, '11', 'primary-solid'), 'var(--ui-color-primary-contrast)', `${theme} ${color}-11 on the brand`)
			assert.equal(slot(color, '7', 'primary-solid'), 'color-mix(in oklab, var(--ui-color-primary-contrast) 75%, var(--ui-color-primary-9))')
			for (const step of ['9', '10', 'contrast', 'contrast-hover']) assert.equal(slot(color, step, 'primary-solid'), undefined, `${theme} ${color}-${step}: a solid keeps its pair`)
		}
	}
	// The slots the package does not declare on it get a rule, and so does an invalid control.
	assert.match(css, /@layer components \{\n {2}\.tone-primary:is\(\.ui-surface-solid, \.ui-paint-solid\) \{\n(?: {4}[^\n]+\n)*? {4}--ui-adapt-danger-6: var\(--ui-color-danger-6-on-primary-solid\);/)
	assert.match(css, / {4}--ui-adapt-invalid: var\(--ui-color-primary-contrast\);/)

	// A step only the browser resolves falls back where it was adapted, with the fills under it; the rest stay.
	const text = tokenStyles({ accentText: 'var(--text)' })
	for (const theme of ['light', 'dark']) {
		const slot = slotsAfter(text, theme)
		for (const surface of paletteSurfaces.filter((entry) => entry.tone !== 'primary' && entry.family === 'solid')) {
			const before = defaultAdaptations[theme][surface.id]?.primary ?? {}
			const ink = `var(--ui-color-${surface.tone}-contrast)`
			if (before['11']) assert.equal(slot('primary', '11', surface.id), ink, `${theme} primary-11 on ${surface.id}`)
			if (before['3']) assert.equal(slot('primary', '3', surface.id), `color-mix(in oklab, ${ink} 15%, var(--ui-color-${surface.tone}-9))`)
			for (const step of ['7', '8', '9', '10', 'contrast', 'contrast-hover']) assert.equal(slot('primary', step, surface.id), before[step], `${theme} primary-${step} on ${surface.id}`)
		}
	}
	// A literal step recomputes the adapted colors of its scale.
	assert.match(tokenStyles({ accentText: '#1e3a8a' }), /--ui-color-primary-11-on-[\w-]+: (?:#[0-9a-f]{6}|initial);/)
	assert.match(tokenStyles({ primary: '#2563eb', accentText: 'var(--text)' }), /--ui-color-primary-11: var\(--text\);[^]*:root, \[data-theme='light'\] \{\n(?:(?!--ui-color-primary-11:)[^])*--ui-color-primary-11-on-/, 'the step of the token is not overwritten by the scale')
	// A named color is not a literal the library reads: today's behavior.
	assert.match(tokenStyles({ danger: 'crimson' }), /--ui-color-danger-9: crimson;/)
	assert.equal(tokenStyles({}), '')
	assert.equal(tokenStyles({ radius: '0.5rem' }), '\n:root, :root[data-theme], [data-theme] {\n  --ui-radius-md: 0.5rem;\n}\n')
})

test('ui.tokens: a literal primary or ring keeps the focus ring at 3:1 on the page and the neutral surfaces in each theme', () => {
	const backgrounds = (theme) => defaultPalette[theme].scales.neutral.steps.slice(0, 3)
	const ringOf = (css, theme) => {
		const start = css.indexOf(theme === 'light' ? ":root, [data-theme='light'] {" : ":root[data-theme='dark'], [data-theme='dark'] {")
		return start < 0 ? undefined : /--ui-color-ring: (#[0-9a-f]{6});/.exec(css.slice(start, css.indexOf('\n}\n', start)))?.[1]
	}
	for (const brand of ['#fbbf24', '#ffff00', '#2563eb', '#0f172a', '#ffffff', '#000000']) {
		const css = tokenStyles({ primary: brand })
		for (const theme of ['light', 'dark']) {
			// Without a value of its own, the ring is step 9 of the brand in light and step 11 in dark.
			const ring = ringOf(css, theme) ?? brandScale(brand, theme).steps[theme === 'light' ? 8 : 10]
			for (const background of backgrounds(theme)) assert.ok(contrast(ring, background) >= 3, `${brand} ${theme}: the ring ${ring} on ${background} ${contrast(ring, background).toFixed(2)}`)
		}
	}
	// A brand that already reaches it keeps its ring as it was.
	assert.equal(ringOf(tokenStyles({ primary: '#2563eb' }), 'light'), undefined)
	// A literal ring is adapted in each theme, and not written for every theme as it is.
	const ring = tokenStyles({ ring: '#ffff00', primary: '#2563eb' })
	assert.doesNotMatch(ring, /:root, :root\[data-theme\], \[data-theme\]/)
	assert.notEqual(ringOf(ring, 'light'), '#ffff00')
	for (const theme of ['light', 'dark']) for (const background of backgrounds(theme)) assert.ok(contrast(ringOf(ring, theme), background) >= 3, `${theme}: ${ringOf(ring, theme)}`)
	assert.throws(() => validateOptions({ tokens: { ring: '#12345' } }), /ui: tokens\.ring: not a color/)
	// One that only the browser resolves is written as it is, also over a brand.
	assert.match(tokenStyles({ ring: 'var(--focus)', primary: '#fbbf24' }), /^\n:root, :root\[data-theme\], \[data-theme\] \{\n {2}--ui-color-ring: var\(--focus\);\n\}\n(?:(?!--ui-color-ring)[^])*$/)
})
