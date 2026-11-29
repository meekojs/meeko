import ts from '@typescript/typescript6'

import type { LazyLoadMode } from '../../app/runtime/lazy'
import type { TemplateAttribute, TemplateNode } from '../parser/template'

import { compileError } from '../parser/sfc'

export type { LazyLoadMode } from '../../app/runtime/lazy'

/** The values that `load:lazy="…"` admits; without a value it is `mount`. */
const lazyValues: ReadonlySet<string> = new Set(['idle', 'visible', 'interaction'])

/** `load:lazy` of a component tag, already checked. */
export interface LazyDirective {
	readonly mode: LazyLoadMode
	readonly attribute: TemplateAttribute
}

/**
 * MEEK142: `load:lazy` on what is not a component tag of the project, an unknown value, another
 * `load:` directive or `ref:` on the same tag. Returns `undefined` when the tag has no directive
 * that the compiler reads: an HTML element keeps any other `load:…` attribute as text, as before
 * 1.14. `builtin` marks a tag that Meeko compiles itself (`<MeekoLink>`, `<MeekoOutlet>`…).
 */
export function lazyDirective(node: TemplateNode, source: string, filename: string, builtin: boolean): LazyDirective | undefined {
	const attributes = (node.attrs ?? []).filter((attribute) => attribute.name.startsWith('load:'))
	const component = node.componentName !== undefined && node.tagName !== 'component'
	const lazy = attributes.find((attribute) => attribute.name === 'load:lazy')
	const fail = (message: string, offset: number): never => {
		throw compileError(source, filename, 'MEEK142', message, offset)
	}
	if (!component) {
		if (!lazy) return undefined
		if (node.tagName === 'component') fail('load:lazy no se admite en <component is>: su componente se elige en ejecución. Para cargarlo bajo demanda, usa resolveComponent o pon load:lazy en la etiqueta del componente, como <AppDialog load:lazy />', lazy.start)
		fail(`load:lazy sólo se usa en la etiqueta de un componente, como <AppDialog load:lazy />: <${node.tagName ?? node.nodeName}> no es un componente`, lazy.start)
	}
	const unknown = attributes.find((attribute) => attribute !== lazy)
	if (unknown) fail(`Directiva desconocida: ${unknown.name}; la única es load:lazy, con idle, visible, interaction o sin valor`, unknown.start)
	if (!lazy) return undefined
	if (builtin) fail(`load:lazy no se admite en <${node.componentName}>: es una etiqueta propia de Meeko, que viaja con el componente que la usa`, lazy.start)
	const value = lazy.value
	if (value !== '' && !lazyValues.has(value)) {
		fail(`load:lazy no admite "${value}": escribe load:lazy (al montar el padre), load:lazy="idle", load:lazy="visible" o load:lazy="interaction". El valor es una palabra, no una expresión`, lazy.start)
	}
	const ref = node.attrs?.find((attribute) => attribute.name.startsWith('ref:'))
	if (ref) fail('load:lazy no admite ref:, porque el componente no existe hasta que se carga en el navegador. Expón lo que necesites con un evento (on:ready) o quita load:lazy', ref.start)
	return { mode: value === '' ? 'mount' : (value as LazyLoadMode), attribute: lazy }
}

/**
 * Namespace imports of the script by binding name, such as `import * as Dialog from
 * "./Dialog.meeko"`: the module that the `import()` of a `load:lazy` tag loads.
 */
export function namespaceImports(script: string): Map<string, string> {
	const found = new Map<string, string>()
	if (!script.includes('import')) return found
	const file = ts.createSourceFile('script.ts', script, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
		const clause = statement.importClause
		if (!clause || clause.isTypeOnly || !clause.namedBindings || !ts.isNamespaceImport(clause.namedBindings)) continue
		found.set(clause.namedBindings.name.text, statement.moduleSpecifier.text)
	}
	return found
}
