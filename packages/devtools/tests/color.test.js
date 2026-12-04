import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { analyzeColors, collectColorData, colorExpression, composite, contrastRatio, formatRatio, hex, isLargeText, normalizeColorData, pickLightDark } from '../color.js'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const chromePath = process.env.MEEKO_CHROME ?? process.env.MEEKO_CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

/** Resolutor de prueba: sólo `#rrggbb`, `rgb()`/`rgba()` y `transparent`. */
function resolve(css) {
	if (css === 'transparent') return [0, 0, 0, 0]
	const short = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(css)
	if (short) return [Number.parseInt(short[1], 16), Number.parseInt(short[2], 16), Number.parseInt(short[3], 16), 1]
	const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/.exec(css)
	if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])]
	return null
}

/** Datos de la página tal como los devolvería `collectColorData`, con lo que cada prueba cambia. */
function data(overrides = {}) {
	return {
		dark: false,
		element: 'button.tone-primary',
		hasUi: true,
		fontSize: 14,
		fontWeight: 400,
		color: 'rgb(255, 255, 255)',
		outline: { style: 'none', width: 0, color: 'rgb(0, 0, 0)' },
		chain: [
			{ description: 'html', classes: [], background: 'rgba(0, 0, 0, 0)', image: false },
			{ description: 'body', classes: [], background: 'rgb(255, 255, 255)', image: false },
			{ description: 'div.ui-surface-solid.tone-danger', classes: ['ui-surface-solid', 'tone-danger'], background: 'rgb(198, 40, 40)', image: false },
			{ description: 'button', classes: [], background: 'rgba(0, 0, 0, 0)', image: false },
		],
		surfaceIndex: 2,
		toneIndex: 2,
		tokens: {
			'--ui-surface': '#c62828',
			'--ui-foreground': '#ffffff',
			'--ui-foreground-muted': '#ffd0d0',
			'--ui-border-strong': '#ff9a9a',
			'--ui-accent-9': '#ffffff',
			'--ui-accent-11': '#ffffff',
			'--ui-focus': '#ffffff',
			'--ui-tone-9': '#c62828',
			'--ui-tone-11': '#8e1b1b',
			'--ui-tone-contrast': '#ffffff',
		},
		surfaceToken: '#c62828',
		...overrides,
	}
}

test('la razón WCAG coincide con los valores de referencia y se redondea hacia abajo', () => {
	assert.equal(contrastRatio([0, 0, 0], [255, 255, 255]), 21)
	assert.equal(contrastRatio([255, 255, 255], [255, 255, 255]), 1)
	assert.ok(Math.abs(contrastRatio([119, 119, 119], [255, 255, 255]) - 4.48) < 0.01)
	assert.equal(formatRatio(4.49), '4,4:1')
	assert.equal(formatRatio(21), '21,0:1')
	assert.equal(hex([255, 0, 16]), '#ff0010')
	assert.deepEqual(composite([0, 0, 0, 0.5], [255, 255, 255]), [128, 128, 128])
})

test('el texto grande es de 24 px, o de 18,66 px en negrita', () => {
	assert.equal(isLargeText(24, 400), true)
	assert.equal(isLargeText(18.66, 700), true)
	assert.equal(isLargeText(18.66, 400), false)
	assert.equal(isLargeText(14, 700), false)
})

test('pickLightDark elige la rama del esquema, también anidada', () => {
	assert.equal(pickLightDark('light-dark(#fff, #000)', false), '#fff')
	assert.equal(pickLightDark('light-dark(#fff, #000)', true), '#000')
	assert.equal(pickLightDark('color-mix(in oklab, light-dark(rgb(1 2 3), #111) 50%, white)', true), 'color-mix(in oklab, #111 50%, white)')
	assert.equal(pickLightDark('light-dark(light-dark(#a, #b), #c)', false), '#a')
	assert.equal(pickLightDark('#123456', true), '#123456')
	assert.equal(pickLightDark('light-dark(#fff', false), 'light-dark(#fff')
})

test('mide texto, fondo efectivo y veredictos sobre una superficie sólida con botón transparente', () => {
	const report = analyzeColors(data(), resolve)
	assert.equal(report.text.background.hex, '#c62828')
	assert.equal(report.text.foreground.hex, '#ffffff')
	const expected = contrastRatio([255, 255, 255], [198, 40, 40])
	assert.equal(report.text.ratio, expected)
	assert.equal(report.text.large, false)
	const byId = Object.fromEntries(report.text.checks.map((check) => [check.id, check]))
	assert.equal(byId['aa-text']?.pass, expected >= 4.5)
	assert.equal(byId['aa-text']?.applies, true)
	assert.equal(byId['aa-large']?.pass, true)
	assert.equal(byId['aa-large']?.applies, false)
	assert.equal(byId['aaa-text']?.pass, expected >= 7)
	assert.equal(report.text.uncertain, false)
})

test('compone fondos translúcidos sobre el ascendiente y el color de texto translúcido sobre el fondo', () => {
	const report = analyzeColors(
		data({
			color: 'rgba(0, 0, 0, 0.5)',
			chain: [
				{ description: 'html', classes: [], background: 'rgb(255, 255, 255)', image: false },
				{ description: 'p', classes: [], background: 'rgba(0, 0, 0, 0.5)', image: false },
			],
			hasUi: false,
			surfaceIndex: -1,
			toneIndex: -1,
		}),
		resolve,
	)
	assert.equal(report.text.background.hex, '#808080')
	// Negro al 50 % sobre gris 128 es gris 64.
	assert.equal(report.text.foreground.hex, '#404040')
})

test('un texto grande se mide contra 3:1 y una imagen de fondo marca la medición como aproximada', () => {
	const report = analyzeColors(data({ fontSize: 24, color: '#9a9a9a', chain: [{ description: 'div', classes: [], background: 'rgb(255, 255, 255)', image: true }], surfaceIndex: -1, toneIndex: -1 }), resolve)
	assert.equal(report.text.large, true)
	assert.equal(report.text.uncertain, true)
	const applicable = report.text.checks.filter((check) => check.applies).map((check) => check.id)
	assert.deepEqual(applicable, ['aa-large'])
})

test('identifica la superficie, su distancia y el tono, y mide los tokens del contexto contra ella', () => {
	const report = analyzeColors(data(), resolve)
	assert.equal(report.surface?.kind, 'class')
	assert.equal(report.surface?.className, 'ui-surface-solid')
	assert.equal(report.surface?.distance, 1)
	assert.equal(report.surface?.token?.hex, '#c62828')
	assert.equal(report.tone?.className, 'tone-danger')
	assert.equal(report.tone?.own, false)
	assert.deepEqual(
		report.tone?.items.map((item) => item.name),
		['--ui-tone-9', '--ui-tone-contrast', '--ui-tone-11'],
	)
	const context = Object.fromEntries(report.context.map((item) => [item.name, item]))
	assert.deepEqual(Object.keys(context), ['--ui-foreground', '--ui-foreground-muted', '--ui-border-strong', '--ui-accent-9', '--ui-accent-11'])
	assert.equal(context['--ui-foreground']?.min, 4.5)
	assert.equal(context['--ui-foreground']?.pass, contrastRatio([255, 255, 255], [198, 40, 40]) >= 4.5)
	assert.equal(context['--ui-border-strong']?.min, 3)
	assert.equal(report.focus?.name, '--ui-focus')
	assert.equal(report.focus?.min, 3)
	// tone-11 sobre la superficie del mismo tono no cumple 4,5: el panel lo señala.
	const eleven = report.tone?.items.find((item) => item.name === '--ui-tone-11')
	assert.equal(eleven?.pass, false)
})

test('sin superficie propia usa la raíz; sin @meekojs/ui sólo mide el texto', () => {
	const root = analyzeColors(data({ surfaceIndex: -1, toneIndex: -1, surfaceToken: '', tokens: { ...data().tokens, '--ui-surface': '#ffffff' } }), resolve)
	assert.equal(root.surface?.kind, 'root')
	assert.equal(root.tone, null)
	const plain = analyzeColors(data({ hasUi: false, surfaceIndex: -1, toneIndex: -1, surfaceToken: '', tokens: {} }), resolve)
	assert.equal(plain.surface, null)
	assert.equal(plain.tone, null)
	assert.deepEqual(plain.context, [])
	assert.equal(plain.focus, null)
	assert.ok(plain.text.ratio > 1)
})

test('un token que no se resuelve se informa sin medir; light-dark() usa el esquema de la página', () => {
	const tokens = { ...data().tokens, '--ui-foreground': 'nonsense(1)', '--ui-focus': 'light-dark(#ffffff, #000000)' }
	const light = analyzeColors(data({ tokens }), resolve)
	const foreground = light.context.find((item) => item.name === '--ui-foreground')
	assert.equal(foreground?.pass, null)
	assert.equal(foreground?.ratio, null)
	assert.equal(light.focus?.swatch?.hex, '#ffffff')
	const dark = analyzeColors(data({ tokens, dark: true }), resolve)
	assert.equal(dark.focus?.swatch?.hex, '#000000')
})

test('el contorno actual del elemento se mide contra la superficie', () => {
	const report = analyzeColors(data({ outline: { style: 'solid', width: 2, color: 'rgb(255, 255, 255)' } }), resolve)
	assert.equal(report.outline?.swatch?.hex, '#ffffff')
	assert.equal(typeof report.outline?.pass, 'boolean')
})

test('normalizeColorData rechaza lo que no es una captura y acota lo no fiable', () => {
	assert.equal(normalizeColorData(null), null)
	assert.equal(normalizeColorData({ chain: [] }), null)
	assert.equal(normalizeColorData({ chain: [null] }), null)
	const normalized = normalizeColorData({ ...data(), color: 'x'.repeat(5000), surfaceIndex: 99, toneIndex: 'x', tokens: { '--ui-focus': 7, __proto__: { polluted: true } } })
	assert.ok(normalized)
	assert.equal(normalized.color.length, 500)
	assert.equal(normalized.surfaceIndex, -1)
	assert.equal(normalized.toneIndex, -1)
	assert.equal(normalized.tokens['--ui-focus'], '')
	assert.equal('polluted' in normalized.tokens, false)
	assert.equal(normalizeColorData({ ...data(), chain: Array.from({ length: 200 }, () => ({ classes: [] })) })?.chain.length, 64)
})

/** Un nodo de DOM mínimo: lo que lee `collectColorData`. */
function fakeNode(name, classes, parent, styles = {}) {
	return {
		nodeType: 1,
		localName: name,
		id: '',
		classList: classes,
		parentElement: parent,
		styles: { backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', color: 'rgb(0, 0, 0)', fontSize: '16px', fontWeight: '400', colorScheme: 'normal', outlineStyle: 'none', outlineWidth: '0px', outlineColor: 'rgb(0, 0, 0)', props: {}, ...styles },
	}
}

test('collectColorData recorre los ascendientes y lee los estilos calculados sin tocar el DOM', () => {
	const html = fakeNode('html', [], null, { backgroundColor: 'rgb(255, 255, 255)', props: { '--ui-surface': '#fff' } })
	const card = fakeNode('div', ['ui-surface-raised', 'tone-info', 'p-4'], html, { backgroundColor: 'rgb(10, 20, 30)', props: { '--ui-surface': '#0a141e' } })
	const button = fakeNode('button', ['btn'], card, { color: 'rgb(1, 2, 3)', fontSize: '24px', fontWeight: '700', props: { '--ui-surface': '#0a141e', '--ui-foreground': ' #fff ' } })
	const previous = globalThis.getComputedStyle
	globalThis.getComputedStyle = (node) => ({ ...node.styles, getPropertyValue: (name) => node.styles.props[name] ?? '' })
	try {
		const collected = collectColorData(button)
		assert.ok(collected)
		assert.deepEqual(
			collected.chain.map((entry) => entry.description),
			['html', 'div.ui-surface-raised.tone-info.p-4', 'button.btn'],
		)
		assert.equal(collected.surfaceIndex, 1)
		assert.equal(collected.toneIndex, 1)
		assert.equal(collected.hasUi, true)
		assert.equal(collected.fontSize, 24)
		assert.equal(collected.fontWeight, 700)
		assert.equal(collected.tokens['--ui-foreground'], '#fff')
		assert.equal(collected.surfaceToken, '#0a141e')
		assert.equal(collectColorData(null), null)
		// Un nodo de texto se resuelve a su elemento.
		assert.equal(collectColorData({ nodeType: 3, parentElement: button })?.element, 'button.btn')
		// La cadena de datos pasa por JSON, como en inspectedWindow.eval.
		assert.ok(normalizeColorData(JSON.parse(JSON.stringify(collected))))
	} finally {
		globalThis.getComputedStyle = previous
	}
})

test('dentro de una card de color, la superficie es su contexto (ui-context-*) o su raíz pintada (ui-paint-*), no la página', () => {
	const html = fakeNode('html', [], null, { backgroundColor: 'rgb(255, 255, 255)', props: { '--ui-surface': '#ffffff' } })
	// La raíz pinta su fondo y no declara el contexto: su --ui-surface es el de fuera.
	const card = fakeNode('section', ['tone-danger', 'ui-paint-solid'], html, { backgroundColor: 'rgb(198, 40, 40)', props: { '--ui-surface': '#ffffff' } })
	const body = fakeNode('div', ['ui-context-solid', 'p-4'], card, { props: { '--ui-surface': '#c62828' } })
	const button = fakeNode('button', ['btn'], body, { color: 'rgb(255, 255, 255)', props: { '--ui-surface': '#c62828', '--ui-foreground': '#ffffff' } })
	const previous = globalThis.getComputedStyle
	globalThis.getComputedStyle = (node) => ({ ...node.styles, getPropertyValue: (name) => node.styles.props[name] ?? '' })
	try {
		const inside = collectColorData(button)
		assert.equal(inside?.surfaceIndex, 2)
		assert.equal(inside?.surfaceToken, '#c62828')
		const report = analyzeColors(/** @type {any} */ (normalizeColorData(inside)), resolve)
		assert.equal(report.surface?.kind, 'class')
		assert.equal(report.surface?.className, 'ui-context-solid')
		assert.equal(report.surface?.token?.hex, '#c62828')
		// La raíz misma: su superficie es el fondo que pinta.
		const root = collectColorData(card)
		assert.equal(root?.surfaceIndex, 1)
		assert.equal(root?.surfaceToken, 'rgb(198, 40, 40)')
		const painted = analyzeColors(/** @type {any} */ (normalizeColorData(root)), resolve)
		assert.equal(painted.surface?.className, 'ui-paint-solid')
		assert.equal(painted.surface?.token?.hex, '#c62828')
	} finally {
		globalThis.getComputedStyle = previous
	}
})

test('la expresión de la página es una función autocontenida que usa $0', () => {
	const expression = colorExpression()
	assert.match(expression, /\$0/)
	assert.match(expression, /^\(function collectColorData|^\(\(?selected\)/)
	assert.doesNotThrow(() => new Function(`return ${expression}`))
	assert.doesNotMatch(expression, /\b(import|require)\b\s*\(/)
	// Sin $0 (nada seleccionado) la función recibe null.
	assert.equal(new Function(`return ${expression}`)(), null)
})

const files = new Map([
	['/color.html', ['color.html', 'text/html']],
	['/color.js', ['color.js', 'text/javascript']],
	['/color-panel.js', ['color-panel.js', 'text/javascript']],
	['/color.css', ['color.css', 'text/css']],
	['/panel.css', ['panel.css', 'text/css']],
])

/** Sirve únicamente los archivos del panel lateral durante la prueba visual local. */
function serve() {
	return createServer(async (request, response) => {
		const entry = files.get(new URL(request.url ?? '/', 'http://localhost').pathname)
		if (!entry) {
			response.writeHead(404).end()
			return
		}
		response.writeHead(200, { 'Content-Type': entry[1] })
		response.end(await readFile(join(root, entry[0])))
	})
}

let chromium
try {
	await access(chromePath)
	;({ chromium } = await import('playwright-core'))
} catch {
	// Chrome y Playwright son opcionales para quien sólo comprueba la lógica.
}

const fixture = `<!doctype html><html><head><style>
:root { color-scheme: light; --ui-surface: #ffffff; --ui-foreground: #1a1a1a; --ui-foreground-muted: #595959; --ui-border-strong: #767676; --ui-accent-9: #2556c4; --ui-accent-11: #1e4aa8; --ui-focus: #2556c4; }
body { margin: 0; background: var(--ui-surface); color: var(--ui-foreground); }
.tone-danger { --ui-tone-9: #c62828; --ui-tone-11: #8e1b1b; --ui-tone-contrast: #ffffff; }
.ui-surface-solid { --ui-surface: color-mix(in oklab, var(--ui-tone-9) 100%, black); --ui-foreground: var(--ui-tone-contrast); --ui-foreground-muted: color-mix(in oklab, var(--ui-tone-contrast) 80%, var(--ui-tone-9)); --ui-border-strong: color-mix(in oklab, var(--ui-tone-contrast) 60%, var(--ui-tone-9)); --ui-accent-9: var(--ui-tone-contrast); --ui-accent-11: var(--ui-tone-contrast); --ui-focus: var(--ui-tone-contrast); background-color: var(--ui-surface); color: var(--ui-foreground); padding: 8px; }
button { background: transparent; border: 0; color: inherit; font: inherit; }
</style></head><body>
<div id="page"><p id="plain">Texto de la página</p></div>
<div id="card" class="ui-surface-solid tone-danger"><button id="inside">Eliminar</button></div>
</body></html>`

test('el panel lateral mide el elemento real de la página y se actualiza al cambiar la selección sin sondeo', { skip: !chromium, timeout: 60_000 }, async () => {
	const server = serve()
	await new Promise((resolveServer) => server.listen(0, '127.0.0.1', resolveServer))
	const address = server.address()
	assert.ok(address && typeof address !== 'string')
	const browser = await chromium.launch({ executablePath: chromePath, headless: true })
	try {
		const inspected = await browser.newPage()
		await inspected.setContent(fixture)
		await inspected.evaluate(() => {
			// @ts-expect-error $0 lo define DevTools; aquí lo simulamos.
			window.$0 = document.getElementById('inside')
		})
		let evaluations = 0
		const panel = await browser.newPage({ viewport: { width: 360, height: 740 } })
		await panel.exposeFunction('__inspectedEval', async (/** @type {string} */ expression) => {
			evaluations++
			return inspected.evaluate(expression)
		})
		await panel.addInitScript(() => {
			/** @type {Array<() => void>} */
			const listeners = []
			// @ts-expect-error simulación mínima de la API de DevTools
			window.__selectionListeners = listeners
			// @ts-expect-error simulación mínima de la API de DevTools
			window.chrome = {
				devtools: {
					panels: { themeName: 'default', elements: { onSelectionChanged: { addListener: (/** @type {() => void} */ listener) => listeners.push(listener) } } },
					inspectedWindow: {
						eval: (/** @type {string} */ expression, /** @type {(result: unknown, exception?: unknown) => void} */ callback) => {
							// @ts-expect-error expuesta por la prueba
							window.__inspectedEval(expression).then(
								(/** @type {unknown} */ result) => callback(result),
								(/** @type {Error} */ error) => callback(undefined, { value: error.message }),
							)
						},
					},
				},
			}
		})
		await panel.goto(`http://127.0.0.1:${address.port}/color.html`)
		await panel.waitForSelector('[data-section="text"]')
		const solid = await panel.evaluate(() => ({
			element: document.querySelector('[data-section="text"] .color-element')?.textContent,
			ratio: document.querySelector('.ratio strong')?.textContent,
			surface: document.querySelector('[data-section="surface"] .color-element')?.textContent,
			tone: document.querySelector('[data-section="tone"] .color-element')?.textContent,
			tokens: [...document.querySelectorAll('[data-section="context"] [data-token]')].map((row) => row.getAttribute('data-token')),
			overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
		}))
		const expected = formatRatio(contrastRatio([255, 255, 255], [198, 40, 40]))
		assert.equal(solid.element, 'button#inside')
		assert.equal(solid.ratio, expected)
		assert.match(solid.surface ?? '', /^ui-surface-solid · div#card/)
		assert.match(solid.tone ?? '', /^tone-danger/)
		assert.deepEqual(solid.tokens, ['--ui-foreground', '--ui-foreground-muted', '--ui-border-strong', '--ui-accent-9', '--ui-accent-11', '--ui-focus'])
		assert.equal(solid.overflow, false)
		assert.equal(evaluations, 1, 'una medición al abrir el panel')

		// Cambia la selección: una página sin superficie ni tono, con el contexto raíz.
		await inspected.evaluate(() => {
			// @ts-expect-error $0 lo define DevTools; aquí lo simulamos.
			window.$0 = document.getElementById('plain')
		})
		await panel.evaluate(() => {
			// @ts-expect-error expuesta por la simulación
			for (const listener of window.__selectionListeners) listener()
		})
		await panel.waitForFunction(() => document.querySelector('[data-section="text"] .color-element')?.textContent === 'p#plain')
		const plain = await panel.evaluate(() => ({
			surface: document.querySelector('[data-section="surface"] .color-element')?.textContent,
			tone: document.querySelector('[data-section="tone"]'),
		}))
		assert.equal(plain.surface, 'Página (contexto raíz)')
		assert.equal(plain.tone, null)
		assert.equal(evaluations, 2)

		// Una página sin @meekojs/ui sigue mostrando texto, fondo y razón.
		await inspected.setContent('<body style="background:#fff;color:#777"><p id="bare">Hola</p></body>')
		await inspected.evaluate(() => {
			// @ts-expect-error $0 lo define DevTools; aquí lo simulamos.
			window.$0 = document.getElementById('bare')
		})
		await panel.evaluate(() => {
			// @ts-expect-error expuesta por la simulación
			for (const listener of window.__selectionListeners) listener()
		})
		await panel.waitForSelector('[data-section="no-ui"]')
		assert.equal(await panel.locator('.ratio strong').textContent(), formatRatio(contrastRatio([119, 119, 119], [255, 255, 255])))
		assert.equal(await panel.locator('[data-check="aa-text"] .badge').textContent(), 'No cumple')

		await new Promise((done) => setTimeout(done, 1500))
		assert.equal(evaluations, 3, 'sin sondeo: sólo se mide al cambiar la selección')
	} finally {
		await browser.close()
		server.close()
	}
})
