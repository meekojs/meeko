import type { TemplateNode } from '../parser/template'

/**
 * Elements whose content keeps its whitespace exactly: `<pre>` and `<listing>` show it, the value of
 * `<textarea>` is its text, and the raw text elements (`<script>`, `<style>`, `<title>`…) are not
 * HTML. Their descendants keep it too.
 */
const preservedElements = new Set(['pre', 'listing', 'textarea', 'title', 'script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext'])

/**
 * Elements that the browser does not lay out inline by default (`display: block`, `list-item`, `table-*`, or
 * nothing at all): a line break next to one of them is only formatting, because the browser paints no space
 * there. The rest (`<a>`, `<code>`, `<span>`, `<button>`, `<img>`, custom elements and components) is inline,
 * and a line break between two of them reads as the space the browser would paint. It is the knowledge
 * Prettier uses with `htmlWhitespaceSensitivity: 'css'`.
 */
const blockElements = new Set([
	'address',
	'area',
	'article',
	'aside',
	'base',
	'blockquote',
	'body',
	'caption',
	'center',
	'col',
	'colgroup',
	'datalist',
	'dd',
	'details',
	'dialog',
	'dir',
	'div',
	'dl',
	'dt',
	'fieldset',
	'figcaption',
	'figure',
	'footer',
	'form',
	'frameset',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'head',
	'header',
	'hgroup',
	'hr',
	'html',
	'legend',
	'li',
	'link',
	'listing',
	'main',
	'menu',
	'meta',
	'nav',
	'noscript',
	'ol',
	'optgroup',
	'option',
	'p',
	'param',
	'plaintext',
	'pre',
	'script',
	'search',
	'section',
	'source',
	'style',
	'summary',
	'table',
	'tbody',
	'td',
	'tfoot',
	'th',
	'thead',
	'title',
	'tr',
	'track',
	'ul',
	'xmp',
])

/** Whether the browser does not lay out inline the HTML element with this name; the name of a component is not in the list. */
export const isBlockElement = (tagName: string): boolean => blockElements.has(tagName)

/** Whether a node is an HTML element the browser does not lay out inline; components and custom elements are inline. */
const isBlock = (node: TemplateNode): boolean => node.componentName === undefined && node.tagName !== undefined && isBlockElement(node.tagName)

/** ASCII whitespace of HTML: never U+00A0, which `\s` would match. */
const whitespaceOnly = /^[\t\n\f\r ]*$/
const whitespaceRun = /[\t\n\f\r ]+/g
const leadingBreak = /^[\t\f ]*[\n\r][\t\n\f\r ]*/
const trailingBreak = /[\t\n\f\r ]*[\n\r][\t\f ]*$/

/**
 * Condensa el espacio en blanco de un tramo estático de un texto de plantilla, tal como aparece en
 * la fuente: cada racha de espacios ASCII queda en un espacio y, en el borde del contenido del
 * padre (`start` o `end`), la racha que lleva un salto de línea desaparece. Las referencias de
 * carácter (`&nbsp;`, `&#32;`) aún no están decodificadas, así que no cuentan como espacio.
 *
 * @example
 * ```ts
 * condenseTemplateText("\n\tGuardar  cambios\n", true, true); // "Guardar cambios"
 * condenseTemplateText(" a\n", false, false); // " a "
 * ```
 * @since 1.15.0
 */
export function condenseTemplateText(raw: string, start: boolean, end: boolean): string {
	let text = raw
	if (start) text = text.replace(leadingBreak, '')
	if (end) text = text.replace(trailingBreak, '')
	return text.replace(whitespaceRun, ' ')
}

function isWhitespaceText(node: TemplateNode, source: string): boolean {
	return node.nodeName === '#text' && whitespaceOnly.test(source.slice(node.start, node.end))
}

/**
 * Condensa el espacio en blanco de la plantilla desde 1.15, como lo pinta el navegador, para que
 * formatearla no cambie lo que pinta (SSR, hidratación y render del cliente):
 *
 * - Un texto de sólo espacios desaparece al principio o al final del contenido de su padre, junto a
 *   un comentario o, si lleva un salto de línea, junto a un elemento de bloque (`<div>`, `<li>`, `<p>`…).
 *   También desaparece entre dos ramas de una cadena `if`/`else-if`/`else` (desde 2.0): sólo se pinta
 *   una, así que el hueco no es contenido. Entre dos elementos en línea (`<code>`, `<a>`, `<span>`,
 *   componentes) queda en un espacio, como lo pinta el navegador, aunque lleve un salto de línea.
 * - Un texto con contenido marca `condense`: el compilador deja cada racha de espacios en uno y
 *   quita la que lleva un salto de línea en el borde del contenido de su padre.
 *
 * El contenido de `<pre>`, `<textarea>` y los elementos de texto crudo queda intacto. Los nodos
 * conservan sus posiciones: el texto se lee de la fuente y se condensa al emitirlo. Dentro de una
 * etiqueta de componente, los `<snippet>` no cuentan: el resto es el contenido de `default`.
 */
export function condenseWhitespace(root: TemplateNode, source: string): void {
	const visit = (node: TemplateNode): void => {
		if (node.tagName !== undefined && preservedElements.has(node.tagName)) return
		const component = node.componentName !== undefined || node.tagName === 'component'
		if (node.childNodes) node.childNodes = condenseChildren(node.childNodes, source, component)
		if (node.content) node.content.childNodes = condenseChildren(node.content.childNodes, source, false)
		for (const child of node.childNodes ?? []) visit(child)
		for (const child of node.content?.childNodes ?? []) visit(child)
	}
	visit(root)
}

function condenseChildren(children: readonly TemplateNode[], source: string, component: boolean): TemplateNode[] {
	// The `<snippet>` of a component tag fill other snippets: they are neither content nor an edge of it.
	const aside = (node: TemplateNode): boolean => node.nodeName === '#comment' || (component && node.tagName === 'snippet')
	const content = children.filter((node) => !(component && node.tagName === 'snippet'))
	const removed = new Set<TemplateNode>()
	for (let index = 0; index < content.length; index++) {
		const node = content[index]!
		if (!isWhitespaceText(node, source)) continue
		const raw = source.slice(node.start, node.end)
		const previous = content[index - 1]
		// Two whitespace texts that only a `<snippet>` separated read as one: the first decides.
		let next = content[index + 1]
		for (let after = index + 2; next !== undefined && isWhitespaceText(next, source); after++) next = content[after]
		// Between two inline elements a line break is the space the browser paints, as a space on the same line: it stays.
		const breakNextToBlock = /[\n\r]/.test(raw) && (isBlock(previous ?? node) || isBlock(next ?? node))
		const remove = previous === undefined || next === undefined || isWhitespaceText(previous, source) || previous.nodeName === '#comment' || next.nodeName === '#comment' || next.conditionalContinuation === true || breakNextToBlock
		if (remove) removed.add(node)
		else node.condense = { start: false, end: false }
	}
	const result = children.filter((node) => !removed.has(node))
	const kept = result.filter((node) => !aside(node))
	for (const [index, node] of kept.entries()) {
		if (node.nodeName !== '#text' || node.condense) continue
		node.condense = { start: index === 0, end: index === kept.length - 1 }
	}
	return result
}
