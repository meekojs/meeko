import type { CompileDiagnostic } from '../parser/sfc'
import type { TemplateAttribute, TemplateNode } from '../parser/template'

import { compileError, locate } from '../parser/sfc'

/**
 * Valida y enlaza `if`/`else-if`/`else`. Devuelve dónde se escribe `if:when`, el alias obsoleto de
 * `if`: se comporta igual y {@link conditionalAliasHints} avisa de él.
 */
export function prepareConditionals(root: TemplateNode, source: string, filename: string, tolerant = false): readonly number[] {
	const aliases: number[] = []
	const fail = (message: string, attribute: TemplateAttribute): void => {
		if (!tolerant) throw compileError(source, filename, 'MEEK138', message, attribute.start)
	}
	const rename = (node: TemplateNode, attribute: TemplateAttribute): void => {
		const original = attribute.name
		attribute.originalName = original
		attribute.name = 'if:when'
		const location = node.sourceCodeLocation?.attrs?.[original]
		if (location) node.sourceCodeLocation!.attrs!['if:when'] = location
	}
	const visit = (children: readonly TemplateNode[]): void => {
		let previous: TemplateNode | undefined
		for (const node of children) {
			visit(node.childNodes ?? [])
			visit(node.content?.childNodes ?? [])
			if (node.nodeName === '#comment' || (node.nodeName === '#text' && /^[\t\n\f\r ]*$/.test(node.value ?? ''))) continue
			const directives = node.attrs?.filter((attribute) => ['if', 'if:when', 'else-if', 'else'].includes(attribute.name)) ?? []
			if (directives.length > 1) fail('Una etiqueta sólo puede llevar una directiva condicional: if, else-if o else', directives[1]!)
			const directive = directives[0]
			if (!directive) {
				previous = undefined
				continue
			}
			const name = directive.name
			if ((name === 'else-if' || name === 'else') && node.attrs?.some((attribute) => attribute.name === 'each:of')) fail('No combines una directiva condicional con each:of; coloca la cadena dentro de un <template each:of="…">', directive)
			if (name !== 'else' && name !== 'if:when' && !directive.value.trim()) fail(`${name} necesita una expresión`, directive)
			if (name === 'if' || name === 'if:when') {
				if (name === 'if') rename(node, directive)
				else aliases.push(directive.start)
				previous = node
				continue
			}
			if (node.tagName === 'snippet' || previous?.tagName === 'snippet') fail('Para encadenar condiciones en un snippet, coloca if/else-if/else en su contenido, no en la declaración <snippet>', directive)
			if (!previous?.attrs?.some((attribute) => attribute.name === 'if:when')) {
				fail(`${name} debe seguir a una etiqueta con if o else-if; entre ramas sólo se permiten espacios y comentarios`, directive)
			} else {
				previous.conditionalElse = node
				node.conditionalContinuation = true
			}
			if (name === 'else-if') rename(node, directive)
			else {
				if (source.slice(directive.start, directive.end).includes('=')) fail('else no lleva valor: escribe sólo else', directive)
				node.attrs = node.attrs!.filter((attribute) => attribute !== directive)
			}
			previous = node
		}
	}
	visit(root.childNodes ?? [])
	visit(root.content?.childNodes ?? [])
	return aliases.sort((left, right) => left - right)
}

/** Avisos `MEEK159`, uno por cada `if:when` de {@link prepareConditionals}. */
export function conditionalAliasHints(source: string, filename: string, aliases: readonly number[]): CompileDiagnostic[] {
	return aliases.map((offset) => ({
		code: 'MEEK159',
		severity: 'warning',
		filename,
		location: locate(source, offset),
		message: 'if:when es el alias obsoleto de if y se eliminará en Meeko 3.0; escribe if, que funciona igual y admite else-if y else',
	}))
}
