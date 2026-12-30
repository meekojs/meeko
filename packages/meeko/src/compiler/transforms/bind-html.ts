/**
 * MEEK160: `bind:html` en una etiqueta HTML nativa. `html` no es un atributo de ningún elemento: el
 * HTML de un elemento se pinta con `html="expr"`. Con `bind:html` sale un atributo literal y el
 * elemento queda vacío sin ningún error. No mira los componentes, que reciben `html` como prop
 * (`bind:html="content"`), ni los elementos personalizados (`<x-a>`, `<div is="x-a">`) ni las
 * etiquetas propias de Meeko.
 */
import type { CompileDiagnostic } from '../parser/sfc'
import type { TemplateNode } from '../parser/template'

import { locate } from '../parser/sfc'
import { isCustomElementTag } from '../parser/template'

/** Un elemento HTML, no un componente, una etiqueta propia de Meeko ni un elemento personalizado. */
function isNativeElement(node: TemplateNode): boolean {
	const tag = node.tagName
	return tag !== undefined && node.componentName === undefined && tag !== 'component' && tag !== 'render' && tag !== 'snippet' && !isCustomElementTag(tag) && !node.attrs?.some((attribute) => attribute.name === 'is')
}

/** Los avisos `MEEK160` de un componente: un `bind:html` en cada etiqueta HTML nativa. */
export function bindHtmlHints(source: string, filename: string, root: TemplateNode): CompileDiagnostic[] {
	const diagnostics: CompileDiagnostic[] = []
	const seen = new Set<TemplateNode>()
	const visit = (node: TemplateNode): void => {
		if (seen.has(node)) return
		seen.add(node)
		if (isNativeElement(node)) {
			for (const attribute of node.attrs ?? []) {
				if (attribute.name !== 'bind:html') continue
				diagnostics.push({
					code: 'MEEK160',
					severity: 'warning',
					filename,
					location: locate(source, attribute.start),
					message: `bind:html en <${node.tagName}>: html no es un atributo de ningún elemento y se escribiría tal cual, con el elemento vacío; para pintar HTML escribe html="${attribute.value.trim()}"`,
				})
			}
		}
		for (const child of node.childNodes ?? []) visit(child)
		for (const child of node.content?.childNodes ?? []) visit(child)
		if (node.conditionalElse) visit(node.conditionalElse)
	}
	visit(root)
	return diagnostics
}
