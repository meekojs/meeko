import type ts from '@typescript/typescript6'
import type { TextDocument } from 'vscode-languageserver-textdocument'
import type { Location, Range } from 'vscode-languageserver/node'

import { relative } from 'node:path'

import type { FeatureContext } from './features'
import type { VirtualComponent } from './model'

/**
 * Rango fuente de un tramo generado; ambos extremos deben pertenecer a un mismo tramo mapeado. Un
 * tramo entero da su fuente entera, aunque mida otra cosa (`"aria-label"` por `aria-label`).
 */
export function sourceRange(component: VirtualComponent, start: number, length: number): [number, number] | undefined {
	for (const span of component.spans) {
		if (start === span.generatedStart && start + length === span.generatedEnd) return [span.sourceStart, span.sourceEnd]
		if (start >= span.generatedStart && start + length <= span.generatedEnd) {
			return [span.sourceStart + start - span.generatedStart, span.sourceStart + start + length - span.generatedStart]
		}
	}
	return undefined
}

/** Como {@link sourceRange}, también para el nombre que declaran `each:as` y `each:index`. */
export function declaredRange(component: VirtualComponent, start: number, length: number): [number, number] | undefined {
	const name = component.listNames?.find((item) => item.written && start === item.generatedStart && start + length === item.generatedEnd)
	return name ? [name.sourceStart, name.sourceEnd] : sourceRange(component, start, length)
}

/** Posición generada de una del `.meeko`, también sobre el valor de `each:as` y `each:index`. */
export function declaredOffset(component: VirtualComponent, offset: number): number | undefined {
	const name = component.listNames?.find((item) => item.written && offset >= item.sourceStart && offset <= item.sourceEnd)
	return name ? name.generatedStart + offset - name.sourceStart : component.toGenerated(offset)
}

/** Ruta de un archivo desde la raíz del proyecto, para un mensaje. */
export const pathIn = ({ project }: Pick<FeatureContext, 'project'>, filename: string): string => relative(project.displayRoot, filename).replaceAll('\\', '/')

export function toRange(document: TextDocument, start: number, end: number): Range {
	return { start: document.positionAt(start), end: document.positionAt(end) }
}

/** Ubicación LSP de un tramo de TypeScript, ya sea de un componente virtual o de un archivo real. */
export function locationOf(context: Pick<FeatureContext, 'locate' | 'project'>, fileName: string, span: ts.TextSpan): Location | undefined {
	const virtual = context.project.virtualEntry(fileName)
	if (virtual) {
		const range = declaredRange(virtual, span.start, span.length)
		const target = range && context.locate(virtual.filename)
		return range && target ? { uri: target.uri, range: toRange(target.document, range[0], range[1]) } : undefined
	}
	// The program has the module with its autoimports written before the text of the file.
	const start = span.start - context.project.autoImportOffset(fileName)
	const target = start < 0 ? undefined : context.locate(fileName)
	return target ? { uri: target.uri, range: toRange(target.document, start, start + span.length) } : undefined
}
