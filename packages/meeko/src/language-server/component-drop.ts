import type { Position, TextDocumentIdentifier, TextEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { basename } from 'node:path'
import { RequestType } from 'vscode-languageserver/node'

import type { ComponentSummary } from './components'
import type { FeatureContext } from './features'

import { scriptValueNames } from '../compiler/transforms/dynamic-tag'
import { isShellFile } from '../compiler/transforms/route-block'
import { builtinTag } from './builtin-tags'
import { componentSummary } from './components'
import { componentMemberCompletion, importEdit, importStatement } from './features'
import { camelPath, freeName, tag as tagLines } from './generate-fields'
import { componentFiles } from './model'
import { indentUnit } from './native-forms'
import { pathKey } from './project'
import { sectionAt, tagAt, templateExpressionRanges } from './regions'

/** Respuesta de {@link ComponentDropRequest}. */
export interface ComponentDropResult {
	/** Etiqueta del componente, como snippet de LSP. */
	readonly insertText: string
	/** El import, si el autoimport del proyecto no cubre el componente. */
	readonly additionalTextEdits: TextEdit[]
}

/**
 * `meeko/componentDrop`: la etiqueta que se inserta al soltar el `.meeko` de `file` (una URI) en
 * `position`. `null` fuera del contenido de `<template>`, para el propio archivo o si `file` no es un
 * componente del proyecto.
 */
export const ComponentDropRequest = new RequestType<{ textDocument: TextDocumentIdentifier; position: Position; file: string }, ComponentDropResult | null, void>('meeko/componentDrop')

/** Whether a tag can be written at `offset`: between nodes of the template, not inside a tag, a comment or an expression. */
function acceptsTag(source: string, offset: number): boolean {
	if (sectionAt(source, offset)?.name !== 'template' || tagAt(source, offset)) return false
	const before = source.slice(0, offset)
	if (before.lastIndexOf('<!--') > before.lastIndexOf('-->') || /<\/[\w:.-]*\s*$/.test(before)) return false
	return !templateExpressionRanges(source)?.ranges.some(([start, end]) => offset > start && offset < end)
}

/** The tag with what the component requires as snippet fields, in the forms that the completion offers. */
function tagSnippet(name: string, summary: ComponentSummary): string {
	const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }
	const forms = new Map(componentMemberCompletion(summary, '', new Set(), range, false).map((item) => [item.label, item.textEdit!.newText]))
	let field = 0
	const withField = (text: string): string => text.replace('$1', () => `$${++field}`)
	const attributes: string[] = []
	for (const prop of summary.props) {
		if (prop.optional) continue
		// A bare name is `true`: a required boolean goes with its expression.
		const candidates = [prop.name, `bind:${prop.name}`, `on:${prop.name.charAt(2).toLowerCase()}${prop.name.slice(3)}`]
		const form = candidates.map((label) => forms.get(label)).find((text) => text?.includes('$1'))
		if (form) attributes.push(withField(form))
	}
	for (const model of summary.models) if (!model.optional) attributes.push(withField(forms.get(model.name === 'default' ? 'model' : `model:${model.name}`)!))
	const required = summary.snippets.filter((snippet) => snippet.name !== 'default' && !snippet.optional)
	const content = required.map((snippet) => {
		const params = (snippet.parameters ?? []).map((parameter) => parameter.replaceAll('$', '\\$'))
		return `<snippet name="${snippet.name}"${params.length ? ` params="${params.join(', ')}"` : ''}>$${++field}</snippet>`
	})
	if (summary.snippets.some((snippet) => snippet.name === 'default')) content.push('$0')
	return tagLines(name.replaceAll('$', '\\$'), attributes, content.length === 1 && content[0] === '$0' ? '$0' : content, !content.length).join('\n')
}

/** What an empty line lacks to be indented like the content of the tag around it, as the next line shows. */
function missingIndent(source: string, offset: number): string {
	const written = source.slice(source.lastIndexOf('\n', offset - 1) + 1, offset)
	const next = /^[ \t]*\r?\n(?:[ \t]*\r?\n)*([ \t]*)(<\/)?/.exec(source.slice(offset))
	if (!next || written.trim()) return ''
	const indent = next[1]! + (next[2] ? indentUnit(source, next[1]!) : '')
	return indent.startsWith(written) ? indent.slice(written.length) : ''
}

/** Etiqueta, con sus props obligatorias como campos, y su import para {@link ComponentDropRequest}. */
export function componentDrop(context: FeatureContext, position: Position, file: string): ComponentDropResult | undefined {
	const { component, document, project } = context
	const source = document.getText()
	const offset = document.offsetAt(position)
	if (pathKey(file) === pathKey(component.filename) || isShellFile(file, project.sourceRoots()) || !acceptsTag(source, offset)) return undefined
	const dropped = project.component(file)
	const program = project.service.getProgram()
	const summary = dropped && program && componentSummary(program, dropped)
	if (!summary) return undefined

	const indent = missingIndent(source, offset)
	const snippet = (name: string): string => tagSnippet(name, summary).replace(/^/gm, indent)
	const script = component.implicitScript ? '' : source.slice(component.spans[0]!.sourceStart, component.spans[0]!.sourceEnd)
	const declared = scriptValueNames(script)
	const parsed = ts.createSourceFile('script.ts', script, ts.ScriptTarget.Latest, true)
	const isFile = ([, target]: readonly [string, string]): boolean => pathKey(target) === pathKey(file)
	const imported = [...componentFiles(parsed, component.filename, [])].find(isFile)
	const available = imported ?? [...componentFiles(parsed, component.filename, project.autoImports())].find((entry) => isFile(entry) && !declared.has(entry[0]))
	if (available) return { insertText: snippet(available[0]), additionalTextEdits: [] }

	const words = camelPath(basename(file, '.meeko')).replace(/^[^\p{ID_Start}]+/u, '')
	const base = words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Component'
	const registered = new Set(project.autoImports().map((entry) => entry.name))
	const name = freeName(base, (candidate) => registered.has(candidate) || builtinTag(candidate) !== undefined || new RegExp(`\\b${candidate}\\b`).test(script))
	return { insertText: snippet(name), additionalTextEdits: [importEdit(context, importStatement(context, { component: true, file, imported: '*', name, typeOnly: false }))] }
}
