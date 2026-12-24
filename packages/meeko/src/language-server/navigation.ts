import type ts from '@typescript/typescript6'
import type { TextDocument } from 'vscode-languageserver-textdocument'
import type { DocumentHighlight, Location, Position, Range } from 'vscode-languageserver/node'

import { join } from 'node:path'
import { getCSSLanguageService } from 'vscode-css-languageservice'
import { getLanguageService as getHtmlLanguageService } from 'vscode-html-languageservice'
import { DocumentHighlightKind } from 'vscode-languageserver/node'

import type { FeatureContext } from './features'
import type { SourceSpan, VirtualComponent } from './model'

import { masked } from './embedded'
import { contextAt, dedupeLocations, internalName, serverExportLocation } from './features'
import { locationOf, sourceRange, toRange } from './locations'
import { pathKey } from './project'
import { styleRegion, templateRegion } from './regions'

// Apariciones, definición de tipo e implementaciones: TypeScript en los scripts y en las
// expresiones de la plantilla; las parejas de etiquetas y el CSS, del texto.

const htmlService = getHtmlLanguageService()
const cssService = getCSSLanguageService()

/** Tramo del `.meeko` con una aparición y si escribe en ella. */
interface Occurrence {
	readonly start: number
	readonly end: number
	readonly write: boolean
}

/** El dato de página (un `export` de `<script server>`) que un tramo generado declara. */
function serverExportAt(component: VirtualComponent, span: ts.TextSpan): SourceSpan | undefined {
	return component.serverExports?.find((entry) => entry.generatedStart === span.start && entry.generatedEnd === span.start + span.length)
}

function occurrencesIn(context: FeatureContext, component: VirtualComponent, offset: number): Occurrence[] {
	const file = component.virtualFilename
	const found = context.project.service.getDocumentHighlights(file, offset, [file]) ?? []
	return found
		.flatMap((document) => document.highlightSpans)
		.flatMap(({ textSpan, kind }) => {
			const write = kind === 'writtenReference'
			const range = sourceRange(component, textSpan.start, textSpan.length)
			if (range) return [{ start: range[0], end: range[1], write }]
			const declared = serverExportAt(component, textSpan)
			return declared ? [{ start: declared.sourceStart, end: declared.sourceEnd, write }] : []
		})
}

/** Las apariciones del símbolo en `offset`; un dato de página se sigue también entre `<script server>` y el resto. */
function symbolOccurrences(context: FeatureContext, offset: number): Occurrence[] {
	const scoped = contextAt(context, offset)
	const generated = scoped.component.toGenerated(offset)
	if (generated === undefined) return []
	const found = occurrencesIn(context, scoped.component, generated)
	const shared = context.component.serverExports?.find((entry) => found.some((item) => item.start === entry.sourceStart && item.end === entry.sourceEnd))
	if (!shared) return found
	const other = scoped.component === context.component ? context.component.server : context.component
	const at = other === context.component ? shared.generatedStart : other?.toGenerated(shared.sourceStart)
	return other && at !== undefined ? [...found, ...occurrencesIn(context, other, at)] : found
}

/** La pareja de etiquetas de la plantilla o las apariciones de CSS de `<style>`, leídas del texto. */
function textHighlights(document: TextDocument, position: Position): DocumentHighlight[] {
	const source = document.getText()
	const offset = document.offsetAt(position)
	const template = templateRegion(source)
	if (template && offset >= template.contentStart && offset <= template.contentEnd) {
		const html = masked(document, template, 'html')
		return htmlService.findDocumentHighlights(html, position, htmlService.parseHTMLDocument(html))
	}
	const style = styleRegion(source)
	if (style && offset >= style.contentStart && offset <= style.contentEnd) {
		const css = masked(document, style, 'css')
		return cssService.findDocumentHighlights(css, position, cssService.parseStylesheet(css))
	}
	return []
}

const rangeKey = ({ start, end }: Range): string => `${start.line}:${start.character}:${end.line}:${end.character}`

/**
 * Apariciones para `textDocument/documentHighlight`, con lecturas y escrituras distinguidas.
 * Sin `context` (el componente no compila) sólo responden las etiquetas y el CSS.
 */
export function documentHighlights(document: TextDocument, context: FeatureContext | undefined, position: Position): DocumentHighlight[] {
	const highlights = new Map<string, DocumentHighlight>()
	for (const highlight of textHighlights(document, position)) highlights.set(rangeKey(highlight.range), highlight)
	for (const { start, end, write } of context ? symbolOccurrences(context, document.offsetAt(position)) : []) {
		const range = toRange(document, start, end)
		const key = rangeKey(range)
		if (write || !highlights.has(key)) highlights.set(key, { range, kind: write ? DocumentHighlightKind.Write : DocumentHighlightKind.Read })
	}
	return [...highlights.values()]
}

/** Si `fileName` es un archivo que Meeko genera en el `.meeko/` de alguna raíz del proyecto. */
function generatedFile(context: FeatureContext, fileName: string): boolean {
	const path = pathKey(fileName)
	return [context.project.root, ...context.project.sourceRoots()].some((root) => path.startsWith(`${pathKey(join(root, '.meeko'))}/`))
}

type SpanQuery = (service: ts.LanguageService, fileName: string, offset: number) => ReadonlyArray<ts.DocumentSpan & { readonly name?: string }> | undefined

/** Ubicaciones de una consulta de TypeScript, con el filtrado de «ir a la definición»: nada virtual ni generado. */
function sourceLocations(base: FeatureContext, position: Position, query: SpanQuery): Location[] | undefined {
	const context = contextAt(base, base.document.offsetAt(position))
	const offset = context.component.toGenerated(base.document.offsetAt(position))
	if (offset === undefined) return undefined
	const found = query(context.project.service, context.component.virtualFilename, offset) ?? []
	return dedupeLocations(found.filter((item) => !(item.name && internalName(item.name)) && !generatedFile(context, item.fileName)).flatMap((item) => serverExportLocation(context, item.fileName, item.textSpan) ?? locationOf(context, item.fileName, item.textSpan) ?? []))
}

/** `textDocument/typeDefinition`: dónde se declara el tipo del símbolo. */
export function typeDefinition(context: FeatureContext, position: Position): Location[] | undefined {
	return sourceLocations(context, position, (service, fileName, offset) => service.getTypeDefinitionAtPosition(fileName, offset))
}

/** `textDocument/implementation`: quién implementa el símbolo. */
export function implementation(context: FeatureContext, position: Position): Location[] | undefined {
	return sourceLocations(context, position, (service, fileName, offset) => service.getImplementationAtPosition(fileName, offset))
}
