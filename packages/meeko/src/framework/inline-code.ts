import { parseSync } from 'vite'

/** What moves the HTML parser out of the script, or into the states where `</script>` no longer closes it. */
const unsafe = /<(?:!(?=--)|\/(?=script)|s(?=cript))/gi

/** The character after the `<`, escaped so that the literal keeps its value: `<\/script`, `<\x21--`, `<\x73cript`. */
const escaped = (next: string): string => (next === '/' ? '\\/' : `\\x${next.charCodeAt(0).toString(16)}`)

interface Node {
	readonly type: string
	readonly start: number
	readonly end: number
	readonly quasi?: Node
}

/**
 * JavaScript of a module as the content of an inline `<script>`. In a string, a template or a regular
 * expression the character after `<` is escaped; anywhere else (`a<!--b`, a comment) a space follows it.
 */
export function inlineModuleScript(code: string): string {
	if (code.search(unsafe) < 0) return code
	const { program, errors } = parseSync('standalone.js', code)
	if (errors.length) throw new Error(`buildStandalone: the bundle does not parse: ${errors[0]!.message}`)
	const literals: { readonly start: number; readonly end: number; readonly raw: boolean }[] = []
	const visit = (value: unknown, tagged: boolean): void => {
		if (Array.isArray(value)) for (const item of value) visit(item, tagged)
		else if (value !== null && typeof value === 'object') {
			const node = value as Node
			if (node.type === 'Literal' || node.type === 'TemplateElement') literals.push({ start: node.start, end: node.end, raw: tagged && node.type === 'TemplateElement' })
			for (const [key, child] of Object.entries(node)) visit(child, node.type === 'TaggedTemplateExpression' ? key === 'quasi' : node.type === 'TemplateLiteral' ? tagged && key === 'quasis' : false)
		}
	}
	visit(program.body, false)
	return code.replace(unsafe, (match, offset: number) => {
		const literal = literals.find(({ start, end }) => start <= offset && offset < end)
		if (!literal) return `< ${match[1]}`
		// A tag such as `String.raw` reads the text as written: an escape would change it.
		if (literal.raw) throw new Error(`buildStandalone: a tagged template contains ${JSON.stringify(code.slice(offset, offset + 8))}, which cannot go in an inline script`)
		return `<${escaped(match[1]!)}`
	})
}

/** CSS as the content of `<style>`: only `</style` ends it, and `\/` is `/` in a string and in a URL. */
export function inlineStylesheet(css: string): string {
	return css.replace(/<\/(?=style)/gi, '<\\/')
}

/** A `url()`, with its text in one of the three groups. */
const cssUrl = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi

const quotedText = (groups: readonly (string | undefined)[]): string => groups.find((group) => group !== undefined) ?? ''

/** The stylesheets, images and fonts that a stylesheet asks for: every URL that is neither `data:` nor a fragment. */
export function stylesheetReferences(css: string): string[] {
	const source = css.replace(/\/\*[\s\S]*?\*\//g, '')
	const strings = /(?:@import\s+|image-set\(\s*)(?:"([^"]*)"|'([^']*)')/gi
	const urls = [cssUrl, strings].flatMap((pattern) => [...source.matchAll(pattern)].map((match) => quotedText(match.slice(1))))
	return urls.filter((url) => url !== '' && !/^(?:data:|#)/i.test(url))
}

/** Replaces the `url()` that starts at the root of the site with what `dataUrl` gives for its path; `undefined` leaves it. */
export async function inlineStylesheetUrls(css: string, dataUrl: (path: string) => Promise<string | undefined>): Promise<string> {
	const found = new Map<string, string>()
	for (const match of css.matchAll(cssUrl)) {
		const url = quotedText(match.slice(1))
		if (!/^\/(?!\/)/.test(url) || found.has(match[0])) continue
		const data = await dataUrl(url.replace(/[?#].*$/, ''))
		if (data !== undefined) found.set(match[0], `url("${data}${/#.*$/.exec(url)?.[0] ?? ''}")`)
	}
	return found.size ? css.replace(cssUrl, (text) => found.get(text) ?? text) : css
}
