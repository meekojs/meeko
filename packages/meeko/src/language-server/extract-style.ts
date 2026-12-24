import type { ChildNode, Container } from 'postcss'

import postcss from 'postcss'

import type { TemplateNode } from '../compiler/parser/template'
import type { ScopeCandidate } from '../compiler/transforms/scope-targets'

import { templateElements } from '../compiler/parser/template'
import { scopeCss } from '../compiler/transforms/scoped-css'
import { builtinTag } from './builtin-tags'

const scopeAttribute = 'data-meeko-extract'

/** The element as a scoped selector may see it, like the compiler; `undefined` when its tag is not known. */
function candidateOf(element: TemplateNode): ScopeCandidate | undefined {
	const tag = element.componentName === undefined ? element.tagName : builtinTag(element.componentName)?.element
	if (tag === undefined || tag === 'component') return undefined
	const attributes = new Map<string, string>()
	const dynamic = new Set<string>()
	let open = tag.includes('-')
	for (const { name, value } of element.attrs ?? []) {
		if (name.startsWith('ref:') || name.startsWith('on:') || name === 'bind') open = true
		else if (name.startsWith('bind:')) dynamic.add(name.slice('bind:'.length))
		else if (name === 'model') dynamic.add('value').add('checked').add('selected')
		else attributes.set(name, value)
	}
	return { tag, attributes, dynamic, open }
}

/** Copying the rules would change which one wins on the page. */
export class StyleOrderError extends Error {}

/** `:global(.card p)` as `.card p`: its last compound says which elements it styles. */
const withoutGlobal = (rule: string): string => rule.replace(/:global\(((?:[^()]|\([^()]*\))*)\)/gi, '$1')

/** The cascade layers of a stylesheet, in their order: the one of their first mention. */
function layersOf(root: Container): string {
	const names = new Set<string>()
	root.walkAtRules('layer', (rule) => void rule.params.split(',').forEach((name) => names.add(name.trim())))
	return [...names].join()
}

const isKeyframes = (node: ChildNode): boolean => node.type === 'atrule' && /keyframes$/i.test(node.name)

/**
 * The rules of a `<style scoped>` that style some of `nodes`, or `undefined` if none does. A scoped
 * selector only limits its last local compound to the component (`.card .title` finds `.title`
 * inside any `.card` of the page), so the same rule in the component of those elements keeps
 * matching them, also below an element that stays outside.
 *
 * The styles of a component load before the ones of the component that uses it. Throws
 * {@link StyleOrderError} when a rule that stays behind also styles the elements, or when the layers
 * would be declared in another order; and the error of PostCSS on CSS that does not parse.
 */
export function extractedStyle(css: string, nodes: readonly TemplateNode[]): string | undefined {
	const elements = nodes.flatMap((node) => [...templateElements(node)])
	const candidates = elements.flatMap((element) => candidateOf(element) ?? [])
	const unknown = elements.some((element) => element.tagName === 'component')
	const matches = (rule: string): boolean => unknown || candidates.some(scopeCss(rule, scopeAttribute).targets)
	const root = postcss.parse(css)
	const layers = layersOf(root)
	let hasOuterRules = false
	root.walkAtRules('import', () => void (hasOuterRules = true))
	const keep = (container: Container): boolean => {
		for (const node of [...(container.nodes ?? [])]) {
			if (isKeyframes(node)) continue
			if (node.type === 'rule') {
				const rule = node.toString()
				const isLocal = scopeCss(rule, scopeAttribute).css.includes(`[${scopeAttribute}]`)
				if (isLocal && matches(rule)) continue
				hasOuterRules ||= rule.toLowerCase().includes(':global(') && matches(withoutGlobal(rule))
				node.remove()
			} else if (node.type !== 'atrule' || !node.nodes || !keep(node)) node.remove()
		}
		return (container.nodes ?? []).some((node) => !isKeyframes(node))
	}
	if (!keep(root)) return undefined
	if (hasOuterRules || layersOf(root) !== (layersOf(root) && layers)) throw new StyleOrderError()
	const animations: string[] = []
	root.walkDecls(/^(?:-webkit-)?animation(?:-name)?$/i, ({ value }) => void animations.push(...value.split(/[\s,]+/)))
	root.walkAtRules(/keyframes$/i, (rule) => {
		if (!animations.includes(rule.params.replace(/^["']|["']$/g, ''))) rule.remove()
	})
	return root.toString().replace(/^(?:[ \t]*\r?\n)+|\s+$/g, '')
}
