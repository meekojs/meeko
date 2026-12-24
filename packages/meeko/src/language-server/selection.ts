import type { TextDocument } from 'vscode-languageserver-textdocument'
import type { Position, SelectionRange } from 'vscode-languageserver/node'

import { getCSSLanguageService } from 'vscode-css-languageservice'
import { getLanguageService as getHtmlLanguageService } from 'vscode-html-languageservice'

import type { SfcSection } from '../compiler/parser/sfc'
import type { FeatureContext } from './features'

import { masked } from './embedded'
import { contextAt, sections } from './features'
import { sourceRange, toRange } from './locations'
import { styleRegion, templateRegion } from './regions'

// Ampliar la selección: TypeScript en los scripts y las expresiones, HTML en la plantilla, CSS en
// `<style>` y, por encima, el contenido y la sección completa.

const htmlService = getHtmlLanguageService()
const cssService = getCSSLanguageService()

type Offsets = readonly [start: number, end: number]

function scriptRanges(context: FeatureContext, offset: number): Offsets[] {
	const { component, project } = contextAt(context, offset)
	const generated = component.toGenerated(offset)
	const found: Offsets[] = []
	if (generated === undefined) return found
	for (let range: { textSpan: { start: number; length: number }; parent?: typeof range } | undefined = project.service.getSmartSelectionRange(component.virtualFilename, generated); range; range = range.parent) {
		const mapped = sourceRange(component, range.textSpan.start, range.textSpan.length)
		if (mapped) found.push(mapped)
	}
	return found
}

/** Los tramos de HTML o de CSS, sin salir del contenido de su sección. */
function markupRanges(document: TextDocument, position: Position): Offsets[] {
	const source = document.getText()
	const offset = document.offsetAt(position)
	const template = templateRegion(source)
	const style = styleRegion(source)
	const region = [template, style].find((candidate) => candidate && offset >= candidate.contentStart && offset <= candidate.contentEnd)
	if (!region) return []
	let selection: SelectionRange | undefined
	if (region === template) selection = htmlService.getSelectionRanges(masked(document, region, 'html'), [position])[0]
	else {
		const css = masked(document, region, 'css')
		selection = cssService.getSelectionRanges(css, [position], cssService.parseStylesheet(css))[0]
	}
	const found: Offsets[] = []
	for (; selection; selection = selection.parent) {
		const start = document.offsetAt(selection.range.start)
		const end = document.offsetAt(selection.range.end)
		if (start >= region.contentStart && end <= region.contentEnd) found.push([start, end])
	}
	return found
}

function sectionRanges(source: string, filename: string): Offsets[] {
	let found: SfcSection[]
	try {
		found = sections(source, filename)
	} catch {
		// Un archivo a medio escribir no tiene secciones que ofrecer.
		return []
	}
	return found.flatMap((section): Offsets[] => [
		[section.contentStart, section.contentEnd],
		[section.start, section.end],
	])
}

/** Encadena de dentro afuera los tramos que contienen la posición y a los anteriores. */
function chain(document: TextDocument, position: Position, candidates: readonly Offsets[]): SelectionRange {
	const offset = document.offsetAt(position)
	const nested: Offsets[] = []
	for (const [start, end] of candidates.filter(([start, end]) => start <= offset && offset <= end).sort((a, b) => a[1] - a[0] - (b[1] - b[0]))) {
		const inner = nested.at(-1)
		if (!inner || (start <= inner[0] && end >= inner[1] && end - start > inner[1] - inner[0])) nested.push([start, end])
	}
	const selection = nested.reduceRight<SelectionRange | undefined>((parent, [start, end]) => ({ range: toRange(document, start, end), ...(parent ? { parent } : {}) }), undefined)
	return selection ?? { range: { start: position, end: position } }
}

/**
 * `textDocument/selectionRange`: una cadena por posición. Sin `context` (el componente no compila)
 * quedan los tramos que se leen del texto.
 */
export function selectionRanges(document: TextDocument, filename: string, context: FeatureContext | undefined, positions: readonly Position[]): SelectionRange[] {
	return positions.map((position) => {
		const offset = document.offsetAt(position)
		return chain(document, position, [...(context ? scriptRanges(context, offset) : []), ...markupRanges(document, position), ...sectionRanges(document.getText(), filename)])
	})
}
