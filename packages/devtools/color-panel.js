// @ts-check

import { analyzeColors, colorExpression, normalizeColorData } from './color.js'

/** @typedef {import('./color.js').ColorReport} ColorReport */
/** @typedef {import('./color.js').ColorMeasure} ColorMeasure */
/** @typedef {import('./color.js').Swatch} Swatch */
/** @typedef {import('./color.js').ColorResolver} ColorResolver */

// El tema de Chrome DevTools, no sólo el del sistema; fuera de DevTools (pruebas) el CSS sigue al sistema.
const themeName = typeof chrome === 'undefined' ? undefined : chrome.devtools?.panels?.themeName
if (themeName) document.documentElement.dataset.theme = themeName === 'dark' ? 'dark' : 'light'

const status = required('color-status')
const report = required('color-report')
const refreshButton = required('color-refresh')

/** @param {string} id */
function required(id) {
	const element = document.getElementById(id)
	if (!element) throw new Error(`Missing panel element: ${id}`)
	return element
}

/** Ejecuta una expresión pequeña en el marco principal inspeccionado. @param {string} expression */
function evaluate(expression) {
	return new Promise(
		/** @type {(resolve:(value:unknown)=>void,reject:(reason:Error)=>void)=>void} */ (
			(resolve, reject) => {
				chrome.devtools.inspectedWindow.eval(expression, (result, exception) => {
					if (exception) reject(new Error(exception.value ?? exception.description ?? 'Inspected window evaluation failed'))
					else resolve(result)
				})
			}
		),
	)
}

/**
 * Un canvas de un píxel resuelve `color-mix()`, `oklab()` y demás a sRGB con alfa. Un valor que no entiende deja
 * el estilo anterior: se prueba con dos centinelas para distinguirlo de un color válido igual al centinela.
 * @returns {ColorResolver}
 */
function createCanvasResolver() {
	const canvas = document.createElement('canvas')
	canvas.width = 1
	canvas.height = 1
	const context = canvas.getContext('2d', { willReadFrequently: true })
	return (css) => {
		if (!context) return null
		/** @param {string} sentinel */
		const paint = (sentinel) => {
			context.clearRect(0, 0, 1, 1)
			context.fillStyle = sentinel
			context.fillStyle = css
			context.fillRect(0, 0, 1, 1)
			return /** @type {[number, number, number, number]} */ ([...context.getImageData(0, 0, 1, 1).data])
		}
		const first = paint('#010203')
		const second = paint('#fdfcfb')
		if (first.some((channel, index) => channel !== second[index])) return null
		const [red, green, blue, alpha] = first
		if (alpha === 0) return [0, 0, 0, 0]
		return [red, green, blue, alpha / 255]
	}
}

const resolver = createCanvasResolver()
let refreshing = false
let again = false

/** Crea un nodo con texto; nunca interpreta valores de la página como HTML. @param {keyof HTMLElementTagNameMap} tag @param {string} content @param {string} [className] */
function node(tag, content, className = '') {
	const element = document.createElement(tag)
	element.textContent = content
	if (className) element.className = className
	return element
}

/** @param {Swatch | null} color */
function swatchNode(color) {
	const chip = node('span', '', 'swatch')
	chip.setAttribute('aria-hidden', 'true')
	if (color) chip.style.backgroundColor = `rgb(${color.rgb.join(' ')})`
	else chip.classList.add('swatch-none')
	return chip
}

/** @param {boolean | null} pass */
function badge(pass, passText = 'Cumple', failText = 'No cumple') {
	const element = node('span', pass === null ? 'Sin medir' : pass ? passText : failText, 'badge')
	element.dataset.state = pass === null ? 'none' : pass ? 'pass' : 'fail'
	return element
}

/** @param {string} title */
function section(title) {
	const element = document.createElement('section')
	element.className = 'color-section'
	element.append(node('h2', title))
	return element
}

/** @param {number} value */
function minimum(value) {
	return `${String(value).replace('.', ',')}:1`
}

/** @param {string} label @param {Swatch | null} color @param {string} [detail] */
function colorRow(label, color, detail = '') {
	const row = document.createElement('div')
	row.className = 'color-row'
	row.append(swatchNode(color), node('span', label, 'color-name'), node('code', color ? color.hex : detail, 'color-value'))
	if (detail) row.title = detail
	return row
}

/** @param {ColorMeasure} measure */
function measureRow(measure) {
	const row = document.createElement('div')
	row.className = 'color-row measure'
	row.dataset.token = measure.name
	const name = node('span', measure.label, 'color-name')
	name.title = measure.name
	const value = node('code', measure.swatch ? measure.swatch.hex : '', 'color-value')
	if (measure.raw) value.title = measure.raw
	row.append(swatchNode(measure.swatch), name, value)
	if (measure.ratio !== null) row.append(node('span', `${measure.ratioText} sobre ${measure.against} (mín. ${minimum(measure.min)})`, 'color-ratio'), badge(measure.pass))
	else row.append(node('span', measure.ratioText, 'color-ratio'), badge(null))
	return row
}

/** @param {ColorReport} data */
function renderReport(data) {
	const fragment = document.createDocumentFragment()
	const { text } = data

	const contrast = section('Contraste del texto')
	contrast.dataset.section = 'text'
	contrast.append(node('p', data.element, 'color-element'))
	contrast.append(colorRow('Texto', text.foreground), colorRow('Fondo efectivo', text.background))
	const ratio = node('p', '', 'ratio')
	ratio.append(node('strong', text.ratioText), node('span', `  ${text.large ? 'Texto grande' : 'Texto normal'} (${String(Math.round(text.fontSize * 10) / 10)} px)`))
	contrast.append(ratio)
	const checks = document.createElement('ul')
	checks.className = 'color-checks'
	for (const check of text.checks) {
		const item = document.createElement('li')
		item.dataset.check = check.id
		if (check.applies) item.dataset.applies = 'true'
		item.append(node('span', `${check.label} (${minimum(check.min)})`), badge(check.pass))
		checks.append(item)
	}
	contrast.append(checks)
	if (text.uncertain) contrast.append(node('p', 'Un fondo con imagen o degradado no se resuelve a un color: la medición es aproximada.', 'color-note'))
	fragment.append(contrast)

	if (data.surface) {
		const block = section('Superficie')
		block.dataset.section = 'surface'
		const { surface } = data
		block.append(node('p', surface.kind === 'class' ? `${surface.className} · ${surface.description}` : surface.description, 'color-element'))
		if (surface.kind === 'class') block.append(node('p', surface.distance === 0 ? 'Es el propio elemento.' : `A ${surface.distance} nivel${surface.distance === 1 ? '' : 'es'} por encima.`, 'color-note'))
		block.append(colorRow('--ui-surface', surface.token, surface.raw))
		fragment.append(block)
	}

	if (data.tone) {
		const block = section('Tono')
		block.dataset.section = 'tone'
		block.append(node('p', `${data.tone.className} · ${data.tone.own ? 'del propio elemento' : data.tone.description}`, 'color-element'))
		for (const item of data.tone.items) block.append(measureRow(item))
		fragment.append(block)
	}

	if (data.hasUi) {
		const block = section('Contexto')
		block.dataset.section = 'context'
		for (const item of data.context) block.append(measureRow(item))
		if (data.focus) block.append(measureRow(data.focus))
		if (data.outline) block.append(measureRow(data.outline))
		fragment.append(block)
	} else {
		const note = node('p', 'Esta página no usa @meekojs/ui (no define --ui-surface): sólo se mide el contraste del texto.', 'color-note')
		note.dataset.section = 'no-ui'
		fragment.append(note)
	}
	report.replaceChildren(fragment)
}

/** @param {string} message */
function showStatus(message) {
	status.textContent = message
	status.hidden = false
	report.hidden = true
	report.replaceChildren()
}

/** Mide el elemento seleccionado en Elements. Se llama sólo al cambiar la selección o al pedirlo; no hay sondeo. */
async function refresh() {
	if (refreshing) {
		again = true
		return
	}
	refreshing = true
	try {
		do {
			again = false
			try {
				const data = normalizeColorData(await evaluate(colorExpression()))
				if (!data) {
					showStatus('Selecciona un elemento en Elements.')
					continue
				}
				renderReport(analyzeColors(data, resolver))
				status.hidden = true
				report.hidden = false
			} catch (error) {
				showStatus(`No se pudo medir el elemento: ${error instanceof Error ? error.message : String(error)}`)
			}
		} while (again)
	} finally {
		refreshing = false
	}
}

refreshButton.addEventListener('click', () => {
	void refresh()
})
chrome.devtools.panels.elements.onSelectionChanged.addListener(() => {
	void refresh()
})
document.addEventListener('visibilitychange', () => {
	if (!document.hidden) void refresh()
})
void refresh()
