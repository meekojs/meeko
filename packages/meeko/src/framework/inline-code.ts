import { parseSync } from 'vite'

/** A node of the syntax tree of a module. */
export interface SyntaxNode {
	readonly type: string
	readonly start: number
	readonly end: number
	readonly [field: string]: unknown
}

type Visit = (node: SyntaxNode, parent?: SyntaxNode, grandparent?: SyntaxNode) => void

/** Calls `visit` with every node of a tree, a parent before its children. */
export function visitNodes(value: unknown, visit: Visit, parent?: SyntaxNode, grandparent?: SyntaxNode): void {
	if (Array.isArray(value)) for (const item of value) visitNodes(item, visit, parent, grandparent)
	else if (value !== null && typeof value === 'object' && typeof (value as SyntaxNode).type === 'string') {
		const node = value as SyntaxNode
		visit(node, parent, grandparent)
		for (const child of Object.values(node)) if (child !== null && typeof child === 'object') visitNodes(child, visit, node, parent)
	}
}

function parseModule(filename: string, code: string): SyntaxNode {
	const { program, errors } = parseSync(filename, code)
	if (errors.length) throw new Error(`buildStandalone: ${filename} does not parse: ${errors[0]!.message}`)
	return program as unknown as SyntaxNode
}

/**
 * What an inline `<script>` changes: the text that moves the HTML parser out of the script or into
 * the states where `</script>` no longer closes it, and U+0000, which the parser reads as U+FFFD.
 */
const unsafe = /<(?:!-(?=-)|\/(?=script)|s(?=cript))|\0/gi

/** Whether the end of `pattern`, the start of a regular expression, is inside a class. */
function endsInClass(pattern: string): boolean {
	let inside = false
	for (const [token] of pattern.matchAll(/\\[\s\S]|[[\]]/g)) if (token.length === 1) inside = token === '['
	return inside
}

/** `match` of {@link unsafe} inside a literal that keeps its value; `before` is the literal up to it. */
function escaped(match: string, before: string, regex: boolean): string {
	// After an odd run of backslashes the character is already escaped: `\x00` only needs its end.
	if (match === '\0') return /(?<!\\)(?:\\\\)*\\$/.test(before) ? 'x00' : '\\x00'
	if (match === '</') return '<\\/'
	// `(?<!--` opens a negative lookbehind: its `!` is syntax, so the dash is escaped.
	if (match === '<!-') return regex && before.endsWith('(?') && !endsInClass(before) ? '<!\\x2d' : '<\\x21-'
	// The name of a group, `(?<script>…)`, admits `\u` and not `\x`.
	return `<\\u00${match.charCodeAt(1).toString(16)}`
}

/**
 * JavaScript of a module as the content of an inline `<script>`. In a string, a template or a regular
 * expression the character after `<` is escaped; anywhere else (`a<!--b`, a comment) a space follows it.
 */
export function inlineModuleScript(code: string): string {
	if (code.search(unsafe) < 0) return code
	const literals: { readonly start: number; readonly end: number; readonly regex: boolean; readonly tagged: boolean }[] = []
	visitNodes(parseModule('standalone.js', code), (node, parent, grandparent) => {
		if (node.type !== 'Literal' && node.type !== 'TemplateElement') return
		literals.push({ start: node.start, end: node.end, regex: Boolean(node.regex), tagged: node.type === 'TemplateElement' && grandparent?.type === 'TaggedTemplateExpression' && grandparent.quasi === parent })
	})
	return code.replace(unsafe, (match, offset: number) => {
		const literal = literals.find(({ start, end }) => start <= offset && offset < end)
		if (!literal) return match === '\0' ? match : `< ${match.slice(1)}`
		// A tag such as `String.raw` reads the text as written: an escape would change it.
		if (literal.tagged) throw new Error(`buildStandalone: a tagged template contains ${JSON.stringify(code.slice(offset, offset + 8))}, which cannot go in an inline script`)
		return escaped(match, code.slice(literal.start, offset), literal.regex)
	})
}

interface ModuleUrl {
	/** The first argument, with its quotes. */
	readonly start: number
	readonly end: number
	readonly url: string
	/** Whether it is the script of a `new Worker(…)`, which has its own build. */
	readonly worker?: boolean
}

/** The written addresses of `new URL("…", import.meta.url)` that need the address of the module. */
function moduleUrls(filename: string, code: string): ModuleUrl[] {
	if (!code.includes('import.meta.url')) return []
	const urls: ModuleUrl[] = []
	visitNodes(parseModule(filename, code), (node, parent) => {
		if (node.type !== 'NewExpression' || (node.callee as SyntaxNode & { name?: string }).name !== 'URL') return
		const [target, base] = node.arguments as readonly SyntaxNode[]
		if (!target || !base || !code.slice(base.start, base.end).includes('import.meta.url')) return
		const quasis = target.type === 'TemplateLiteral' ? (target.quasis as readonly { readonly value: { readonly cooked: string } }[]) : []
		const url = quasis.length === 1 ? quasis[0]!.value.cooked : target.value
		if (typeof url === 'string' && !/^[a-z][a-z\d+.-]*:/i.test(url)) urls.push({ start: target.start, end: target.end, url, worker: parent?.type === 'NewExpression' && /^(?:Shared)?Worker$/.test(String((parent.callee as SyntaxNode).name)) })
	})
	return urls
}

/** The addresses that a bundle resolves from its own, which a document without one (`srcdoc`) does not have. */
export function moduleReferences(code: string): string[] {
	return moduleUrls('standalone.js', code).map(({ url }) => url)
}

/** Replaces the address of `new URL("…", import.meta.url)` with what `dataUrl` gives for it; `undefined` leaves it. */
export async function inlineModuleUrls(filename: string, code: string, dataUrl: (url: string) => Promise<string | undefined>): Promise<string> {
	const urls = moduleUrls(filename, code).filter(({ worker }) => !worker)
	return replaceUrls(code, urls, dataUrl)
}

/** CSS as the content of `<style>`: only `</style` ends it, and `\/` is `/` in a string and in a URL. */
export function inlineStylesheet(css: string): string {
	return css.replace(/<\/(?=style)/gi, '<\\/')
}

/** What decides where a URL is in CSS: comments, escapes, functions, strings and the at-rules that take one. */
const cssToken = /\/\*|\\[\s\S]|([-\w]*)\(|\)|["']|@(import|namespace)\b|;/gi

/**
 * The first match of `end` from `from` that is not escaped, or the end of the text; `end` also matches
 * the escapes. One expression for the whole string would overflow the stack with a `data:` of megabytes.
 */
function cssEnd(css: string, from: number, end: RegExp): number {
	end.lastIndex = from
	for (let match = end.exec(css); match; match = end.exec(css)) if (!match[0].startsWith('\\')) return match.index
	return css.length
}

const unescapeCss = (text: string): string => text.replace(/\\(?:([\da-f]{1,6})\s?|\r?\n|([\s\S]))/gi, (_, hex?: string, character?: string) => (hex ? String.fromCodePoint(Math.min(Number.parseInt(hex, 16), 0x10ffff)) : (character ?? '')))

interface StylesheetUrl extends ModuleUrl {
	/** The sheet of an `@import`. */
	readonly sheet: boolean
}

/** Every URL that a stylesheet loads: in `url()`, `image-set()` and `@import`. */
function stylesheetUrls(css: string): StylesheetUrl[] {
	const urls: StylesheetUrl[] = []
	/** For each open parenthesis, whether its strings are URLs. */
	const functions: boolean[] = []
	let rule: string | undefined
	const token = new RegExp(cssToken)
	for (let match = token.exec(css); match; match = token.exec(css)) {
		const [text, name, atRule] = match
		const start = match.index
		if (text === '/*') {
			const end = css.indexOf('*/', token.lastIndex)
			if (end < 0) break
			token.lastIndex = end + 2
		} else if (atRule) rule = atRule.toLowerCase()
		else if (text === ';') rule = undefined
		else if (text === ')') functions.pop()
		else if (name !== undefined) {
			functions.push(/^(?:url|(?:-webkit-)?image-set)$/i.test(name))
			const from = cssEnd(css, token.lastIndex, /\S/g)
			if (name.toLowerCase() !== 'url' || /["']/.test(css.charAt(from))) continue
			const end = cssEnd(css, from, /\\[\s\S]|[)\s]/g)
			if (rule !== 'namespace') urls.push({ start: from, end, url: unescapeCss(css.slice(from, end)), sheet: rule === 'import' })
			token.lastIndex = end
		} else if (text === '"' || text === "'") {
			const end = cssEnd(css, token.lastIndex, text === '"' ? /\\[\s\S]|["\n]/g : /\\[\s\S]|['\n]/g)
			const url = css.slice(token.lastIndex, end)
			token.lastIndex = end + 1
			if (rule !== 'namespace' && (functions.length ? functions.at(-1) : rule === 'import')) urls.push({ start, end: end + 1, url: unescapeCss(url), sheet: rule === 'import' })
		}
	}
	return urls
}

/** The stylesheets, images and fonts that a stylesheet asks for: every URL that is neither `data:` nor a fragment. */
export function stylesheetReferences(css: string): string[] {
	return stylesheetUrls(css).flatMap(({ url }) => (url.trim() === '' || /^\s*(?:data:|#)/i.test(url) ? [] : [url]))
}

/** Replaces each URL that starts at the root of the site with what `dataUrl` gives for it; `undefined` leaves it. */
export async function inlineStylesheetUrls(css: string, dataUrl: (url: string) => Promise<string | undefined>): Promise<string> {
	// A sheet would bring its own URLs unread.
	const urls = stylesheetUrls(css).filter(({ url, sheet }) => !sheet && /^\/(?!\/)/.test(url))
	return replaceUrls(css, urls, dataUrl)
}

async function replaceUrls(code: string, urls: readonly ModuleUrl[], dataUrl: (url: string) => Promise<string | undefined>): Promise<string> {
	let result = ''
	let end = 0
	for (const target of urls) {
		const data = await dataUrl(target.url)
		if (data === undefined) continue
		const fragment = /#.*$/s.exec(target.url)?.[0].replace(/["\\\s]/g, encodeURIComponent) ?? ''
		result += `${code.slice(end, target.start)}"${data}${fragment}"`
		end = target.end
	}
	return result + code.slice(end)
}
