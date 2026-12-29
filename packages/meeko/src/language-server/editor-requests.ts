import type { TextDocument } from 'vscode-languageserver-textdocument'
import type { Connection, ServerCapabilities } from 'vscode-languageserver/node'

import type { FeatureContext, FormattingEnvironment, FormattingTarget, MeekoFormatSettings } from './features'

import { documentHighlights, implementation, typeDefinition } from './navigation'
import { rangeFormatting } from './range-format'
import { selectionRanges } from './selection'

/** Lo que el servidor anuncia por estas peticiones. */
export const editorCapabilities: ServerCapabilities = {
	documentHighlightProvider: true,
	typeDefinitionProvider: true,
	implementationProvider: true,
	selectionRangeProvider: true,
	documentRangeFormattingProvider: true,
}

/** Lo que las peticiones toman del servidor. */
export interface EditorRequestHost {
	/** El documento y la ruta de un `.meeko` abierto. */
	component(uri: string): { document: TextDocument; filename: string } | undefined
	/** Ejecuta sobre el componente compilado; `null` si no compila. */
	withContext<T>(uri: string, run: (context: FeatureContext) => T | undefined): Promise<T | null>
	/** Un `.meeko` abierto, para formatearlo. */
	formattingTarget(uri: string): FormattingTarget | undefined
	formatSettings(uri: string): Promise<MeekoFormatSettings>
	environment(): FormattingEnvironment
}

/** Apariciones, definición de tipo, implementaciones, ampliar selección y formato de la selección. */
export function registerEditorRequests(connection: Connection, host: EditorRequestHost): void {
	connection.onDocumentHighlight(async ({ textDocument, position }) => {
		const open = host.component(textDocument.uri)
		if (!open) return null
		// Las etiquetas y el CSS responden aunque el componente no compile.
		return (await host.withContext(textDocument.uri, (context) => documentHighlights(open.document, context, position))) ?? documentHighlights(open.document, undefined, position)
	})
	connection.onTypeDefinition(({ textDocument, position }) => host.withContext(textDocument.uri, (context) => typeDefinition(context, position)))
	connection.onImplementation(({ textDocument, position }) => host.withContext(textDocument.uri, (context) => implementation(context, position)))
	connection.onSelectionRanges(async ({ textDocument, positions }) => {
		const open = host.component(textDocument.uri)
		if (!open) return null
		const { document, filename } = open
		return (await host.withContext(textDocument.uri, (context) => selectionRanges(document, filename, context, positions))) ?? selectionRanges(document, filename, undefined, positions)
	})
	connection.onDocumentRangeFormatting(async ({ textDocument, range, options }) => {
		const target = host.formattingTarget(textDocument.uri)
		return target ? rangeFormatting(target, range, options, await host.formatSettings(textDocument.uri), host.environment()) : null
	})
}
