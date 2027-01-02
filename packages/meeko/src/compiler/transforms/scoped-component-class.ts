/**
 * MEEK162: un `class` estático puesto en un componente que un selector de `<style scoped>` usa para
 * limitar el elemento. El atributo de ámbito sólo lo llevan los elementos de la propia plantilla, no
 * la raíz de un componente hijo, así que la regla se compila y no coincide nunca, sin ningún error.
 */
import type { CompileDiagnostic } from '../parser/sfc'
import type { TemplateNode } from '../parser/template'

import { locate } from '../parser/sfc'

/** Los avisos `MEEK162` de un componente: una clase con ámbito puesta en un componente hijo. */
export function scopedComponentClassHints(source: string, filename: string, root: TemplateNode, classes: ReadonlySet<string>): CompileDiagnostic[] {
	const diagnostics: CompileDiagnostic[] = []
	if (classes.size === 0) return diagnostics
	const seen = new Set<TemplateNode>()
	const visit = (node: TemplateNode): void => {
		if (seen.has(node)) return
		seen.add(node)
		if (node.componentName !== undefined) {
			for (const attribute of node.attrs ?? []) {
				if (attribute.name !== 'class') continue
				const names = attribute.value.split(/\s+/).filter((name) => classes.has(name))
				if (names.length === 0) continue
				diagnostics.push({
					code: 'MEEK162',
					severity: 'warning',
					filename,
					location: locate(source, attribute.start),
					message: `class="${names.join(' ')}" en <${node.componentName}>: el <style scoped> no llega a la raíz de un componente hijo y la regla no coincide; escribe :global(.${names[0]}), envuelve el componente en un elemento propio o pon la clase en un elemento de esta plantilla`,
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
