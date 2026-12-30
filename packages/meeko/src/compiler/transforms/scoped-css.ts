import postcss from 'postcss'
import selectorParser from 'postcss-selector-parser'

import type { ScopeTargets } from './scope-targets'

import { compoundsOf, scopeTargets } from './scope-targets'

export function scopeCss(css: string, scopeAttribute: string): { css: string; targets: ScopeTargets } {
	const root = postcss.parse(css)
	const globalSubjects = new GlobalSubjects()
	root.walkRules((rule) => {
		let parent: postcss.Node | undefined = rule.parent
		while (parent) {
			if (parent.type === 'atrule' && /keyframes$/i.test((parent as postcss.AtRule).name)) return
			parent = parent.parent
		}
		const fail = (message: string, node: selectorParser.Node): never => {
			throw rule.error(message, { index: node.sourceIndex })
		}
		const globalNesting = globalSubjects.nestingOf(rule)
		rule.selector = selectorParser((selectors) => {
			globalSubjects.add(rule, selectors)
			selectors.each((selector) => scopeSelector(selector, scopeAttribute, globalNesting, fail))
		}).processSync(rule.selector)
	})
	return { css: root.toString(), targets: scopeTargets(root, scopeAttribute) }
}

/**
 * Rules whose own elements are global: the last compound of one of their selectors has
 * `:global(...)`, or an `&` that stands for such a rule. Rules are added from the outside in.
 */
export class GlobalSubjects {
	private readonly rules = new WeakSet<postcss.Node>()

	/** Whether the `&` of `rule` stands for global elements. */
	nestingOf(rule: postcss.Rule): boolean {
		let parent: postcss.Node | undefined = rule.parent
		while (parent && parent.type !== 'rule') parent = parent.parent
		return parent !== undefined && this.rules.has(parent)
	}

	add(rule: postcss.Rule, selectors: selectorParser.Root): void {
		const globalNesting = this.nestingOf(rule)
		if (selectors.nodes.some((selector) => isGlobalCompound(compoundsOf(selector.nodes).at(-1)!, globalNesting))) this.rules.add(rule)
	}
}

export function isGlobalPseudo(node: selectorParser.Node): node is selectorParser.Pseudo {
	return node.type === 'pseudo' && node.value.toLowerCase() === ':global'
}

/** Whether a compound styles global elements; `globalNesting` is {@link GlobalSubjects.nestingOf} its rule. */
export function isGlobalCompound(compound: readonly selectorParser.Node[], globalNesting: boolean): boolean {
	return compound.some((node) => isGlobalPseudo(node) || (globalNesting && node.type === 'nesting'))
}

/**
 * Añade el atributo de ámbito al último compuesto local del selector y desenvuelve `:global(...)`.
 * Un compuesto que contiene `:global(...)` no se limita; si todo el selector es global, no recibe
 * atributo. Tampoco si ese último compuesto lleva un `&` global: el selector del padre ya dice
 * hasta dónde llega.
 */
function scopeSelector(selector: selectorParser.Selector, scopeAttribute: string, globalNesting: boolean, fail: (message: string, node: selectorParser.Node) => never): void {
	const globals: selectorParser.Pseudo[] = []
	selector.walkPseudos((pseudo) => {
		if (!isGlobalPseudo(pseudo)) return
		if (pseudo.parent !== selector) fail(':global(<selector>) debe ir en el nivel superior de un selector, no dentro de otra pseudoclase', pseudo)
		if (pseudo.nodes.length > 1) fail(':global(...) admite un solo selector; escribe un :global(<selector>) por cada selector de la lista', pseudo)
		if (!pseudo.nodes[0]?.nodes.some((node) => node.type !== 'comment')) fail(':global necesita un selector como argumento; usa :global(<selector>)', pseudo)
		globals.push(pseudo)
	})
	const scoped = compoundsOf(selector.nodes)
		.filter((compound) => compound.length > 0 && !compound.some(isGlobalPseudo))
		.at(-1)
	if (scoped && !isGlobalCompound(scoped, globalNesting)) {
		const attribute = selectorParser.attribute({ attribute: scopeAttribute, value: undefined, raws: {} })
		const pseudoElement = scoped.find((node) => node.type === 'pseudo' && node.value.startsWith('::'))
		if (pseudoElement) selector.insertBefore(pseudoElement, attribute)
		else selector.insertAfter(scoped.at(-1)!, attribute)
	}
	for (const pseudo of globals) {
		const inner = pseudo.nodes[0]!.nodes.slice()
		inner[0]!.rawSpaceBefore = pseudo.rawSpaceBefore
		inner.at(-1)!.rawSpaceAfter = pseudo.rawSpaceAfter
		pseudo.replaceWith(...inner)
	}
}
