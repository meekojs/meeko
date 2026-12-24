import type { AstPath, Doc, Options, Parser, ParserOptions, Plugin, Printer, SupportLanguage, SupportOptions } from 'prettier'

import ts from '@typescript/typescript6'
import { builders, utils } from 'prettier/doc'

import type { SfcSection } from './packaging'

import { preserveArrayBreaksPrinter } from './arrays'
import { compile, locate, MeekoCompileError, parseSfc } from './packaging'
import { templateParserName, templatePlugin } from './template'

const { hardline, indent } = builders
const { replaceEndOfLine } = utils

/**
 * Opciones que el plugin añade a las de Prettier.
 *
 * @since 1.1.0
 * @example
 * ```ts
 * // prettier.config.ts
 * import type { Config } from "prettier";
 * import type { MeekoPrettierOptions } from "@meekojs/meeko/prettier";
 *
 * const config: Config & MeekoPrettierOptions = {
 *   plugins: ["@meekojs/meeko/prettier"],
 *   meekoIndentSections: true,
 * };
 * export default config;
 * ```
 * @see https://meekojs.com/docs/editors#formato-con-prettier
 */
export interface MeekoPrettierOptions {
	/**
	 * Indenta un nivel el contenido de `<script>`, `<script server>`, `<template>` y `<style>`,
	 * como `vueIndentScriptAndStyle` pero también en la plantilla. Por defecto `false`.
	 */
	meekoIndentSections?: boolean
	/**
	 * Conserva expandido un array, un patrón de desestructuración o una tupla de TypeScript si en el
	 * código fuente hay un salto de línea entre `[` y su primer elemento, como `objectWrap:
	 * "preserve"` hace con los objetos; sin ese salto, Prettier decide como siempre. Para colapsarlo
	 * basta con unir `[` y el primer elemento. Se aplica a todo el JavaScript y TypeScript que
	 * formatee Prettier con el plugin cargado, también a los archivos `.ts` y `.js` del proyecto.
	 * Por defecto `true`; con `false` la salida es la de Prettier.
	 *
	 * @since 1.3.0
	 * @example
	 * ```ts
	 * // Con `printWidth: 800`, este array sigue con un elemento por línea:
	 * const routes = [
	 *   "/",
	 *   "/about",
	 * ];
	 * // y este queda en una línea:
	 * const tags = ["a", "b"];
	 * ```
	 */
	meekoPreserveArrayBreaks?: boolean
	/**
	 * Conserva partida una expresión que el código fuente parte: un ternario con salto antes de su
	 * `?`, una cadena de métodos con salto antes de su primer `.` y una llamada con salto antes de su
	 * primer argumento. Sin ese salto, Prettier decide como siempre. Se aplica al script, a las
	 * expresiones de la plantilla y a los demás archivos JavaScript y TypeScript que formatee el
	 * plugin. Una cadena que Prettier sólo sabe imprimir en una línea (dos llamadas o menos tras una
	 * cabeza corta) no se parte. Por defecto `false`.
	 *
	 * @since 2.0.0
	 * @example
	 * ```ts
	 * // Con `printWidth: 800` y la opción activa, esta cadena sigue partida:
	 * const tags = list
	 *   .filter(Boolean)
	 *   .map(String);
	 * ```
	 */
	meekoPreserveExpressionBreaks?: boolean
	/**
	 * Pone siempre en su propia línea los hijos de un elemento HTML de bloque (`<header>`, `<main>`,
	 * `<div>`, `<li>`…) que sólo contiene elementos, aunque quepan en `printWidth`. Un contenido con
	 * texto o interpolaciones, el de un componente y el de un elemento en línea quedan como los
	 * imprime Prettier. Sólo actúa con `htmlWhitespaceSensitivity: "ignore"`: con los demás valores el
	 * formato nunca añade espacios. Por defecto `false`.
	 *
	 * @since 2.9.0
	 * @example
	 * ```html
	 * <!-- `<header><MeekoLink to="/">Meeko</MeekoLink></header>` pasa a ser: -->
	 * <header>
	 *   <MeekoLink to="/">Meeko</MeekoLink>
	 * </header>
	 * ```
	 */
	meekoBreakBlockChildren?: boolean
}

interface MeekoSectionNode {
	type: 'section'
	name: SfcSection['name']
	start: number
	end: number
	contentStart: number
	contentEnd: number
	lang?: string
}

interface MeekoCommentNode {
	type: 'comment'
	start: number
	end: number
	value: string
}

interface MeekoRootNode {
	type: 'root'
	start: number
	end: number
	children: Array<MeekoSectionNode | MeekoCommentNode>
}

type MeekoNode = MeekoRootNode | MeekoSectionNode | MeekoCommentNode

/** Error de sintaxis con la ubicación que Prettier muestra en su marco de código. */
function syntaxError(message: string, line: number, column: number, cause?: unknown): Error {
	const error = new SyntaxError(`${message} (${line}:${column})`) as SyntaxError & { loc: unknown; cause?: unknown }
	error.loc = { start: { line, column } }
	if (cause !== undefined) error.cause = cause
	return error
}

/** El archivo debe compilar antes de formatearse; el error conserva la ubicación de Meeko. */
function validate(text: string, filename: string): void {
	try {
		compile(text, filename)
	} catch (error) {
		if (error instanceof MeekoCompileError) {
			const { code, message, location } = error.diagnostic
			throw syntaxError(`${code}: ${message}`, location.line, location.column, error)
		}
		throw error
	}
}

async function parse(text: string, options: ParserOptions<MeekoNode>): Promise<MeekoRootNode> {
	const filename = options.filepath || 'anonymous.meeko'
	validate(text, filename)
	const document = parseSfc(text, filename)
	// A file without `<script lang="ts">` keeps having none: the implicit stand-in is not printed.
	const sections = [document.server, document.script, document.template, document.style].filter((section): section is SfcSection => section !== undefined && !section.implicit).sort((left, right) => left.start - right.start)
	// The compiler does not read `<script server>`; its syntax is checked here.
	if (document.server) {
		const file = ts.createSourceFile(filename, document.server.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) as ts.SourceFile & { parseDiagnostics: readonly ts.DiagnosticWithLocation[] }
		const diagnostic = file.parseDiagnostics[0]
		if (diagnostic) {
			const location = locate(text, document.server.contentStart + (diagnostic.start ?? 0))
			throw syntaxError(`MEEK013: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`, location.line, location.column)
		}
	}
	const children: MeekoRootNode['children'] = []
	const comments = (from: number, to: number): void => {
		for (const match of text.slice(from, to).matchAll(/<!--[\s\S]*?-->/g)) {
			const start = from + match.index
			children.push({ type: 'comment', start, end: start + match[0].length, value: match[0].slice(4, -3) })
		}
	}
	let previous = 0
	for (const section of sections) {
		comments(previous, section.start)
		const lang = section.attributes.find((attribute) => attribute.name === 'lang')?.value
		children.push({
			type: 'section',
			name: section.name,
			start: section.start,
			end: section.end,
			contentStart: section.contentStart,
			contentEnd: section.contentEnd,
			...(lang !== undefined ? { lang } : {}),
		})
		previous = section.end
	}
	comments(previous, text.length)
	return { type: 'root', start: 0, end: text.length, children }
}

const meekoParser: Parser<MeekoNode> = {
	astFormat: 'meeko',
	parse,
	locStart: (node) => node.start,
	locEnd: (node) => node.end,
}

function verbatim(options: ParserOptions<MeekoNode> | Options, start: number, end: number): Doc {
	return replaceEndOfLine((options.originalText as string).slice(start, end))
}

function isPrettierIgnore(node: MeekoNode | undefined): boolean {
	return node?.type === 'comment' && node.value.trim() === 'prettier-ignore'
}

function contentParser(node: MeekoSectionNode): string | undefined {
	if (node.name === 'template') return templateParserName
	if (node.name === 'script' || node.name === 'server') return 'typescript'
	const lang = node.lang?.toLowerCase() ?? 'css'
	return lang === 'css' || lang === 'scss' || lang === 'less' ? lang : undefined
}

const meekoPrinter: Printer<MeekoNode> = {
	getVisitorKeys: (node) => (node.type === 'root' ? ['children'] : []),
	print(path: AstPath<MeekoNode>, options, print) {
		const { node } = path
		if (node.type !== 'root') return verbatim(options, node.start, node.end)
		const text = options.originalText
		const parts: Doc[] = []
		path.each((child, index) => {
			const current = child.node as MeekoSectionNode | MeekoCommentNode
			const previous = index > 0 ? node.children[index - 1] : undefined
			if (previous) {
				parts.push(hardline)
				// Separa siempre las secciones con una línea en blanco; conserva como máximo una
				// alrededor de comentarios, sin separar `prettier-ignore` de su sección.
				const attachedComment = previous.type === 'comment' && current.type === 'section'
				if (!attachedComment && ((previous.type === 'section' && current.type === 'section') || (text.slice(previous.end, current.start).match(/\n/g)?.length ?? 0) > 1)) parts.push(hardline)
			}
			parts.push(isPrettierIgnore(previous) ? verbatim(options, current.start, current.end) : print())
		}, 'children')
		return [parts, hardline]
	},
	embed(path: AstPath<MeekoNode>, options: Options) {
		const { node } = path
		if (node.type !== 'section') return null
		const parser = contentParser(node)
		if (!parser) return null
		return async (textToDoc: (text: string, options: Options) => Promise<Doc>) => {
			const text = options.originalText as string
			const open = verbatim(options, node.start, node.contentStart)
			const close = verbatim(options, node.contentEnd, node.end)
			const content = text.slice(node.contentStart, node.contentEnd)
			// The compiler renders this whitespace as text nodes: `<template><p></p></template>` has none.
			const keepsEdges = parser === templateParserName && options.htmlWhitespaceSensitivity !== 'ignore'
			if (!content.trim()) return keepsEdges && content ? [open, ' ', close] : [open, close]
			const body = await textToDoc(content, { parser, __embeddedInHtml: true })
			const indented = (options as MeekoPrettierOptions).meekoIndentSections === true
			const before = !keepsEdges || /^[\t\n\f\r ]/.test(content) ? hardline : ''
			const after = !keepsEdges || /[\t\n\f\r ]$/.test(content) ? hardline : ''
			return [open, indented ? indent([before, body]) : [before, body], after, close]
		}
	},
}

/**
 * Lenguaje `.meeko` que el plugin registra en Prettier, con el parser `meeko` y la extensión
 * `.meeko`.
 *
 * @since 1.1.0
 * @example
 * ```ts
 * import { languages } from "@meekojs/meeko/prettier";
 *
 * languages[0]?.extensions; // [".meeko"]
 * ```
 */
export const languages: SupportLanguage[] = [
	{
		name: 'Meeko',
		parsers: ['meeko'],
		extensions: ['.meeko'],
		vscodeLanguageIds: ['meeko'],
	},
]

/**
 * Parsers del plugin: `meeko` para archivos completos y el interno de la plantilla. El nombre
 * `meeko` es estable.
 *
 * @since 1.1.0
 * @example
 * ```ts
 * import { format } from "prettier";
 *
 * const formatted = await format(source, { parser: "meeko", plugins: ["@meekojs/meeko/prettier"] });
 * ```
 */
export const parsers: Record<string, Parser> = {
	meeko: meekoParser,
	...templatePlugin.parsers,
}

/**
 * Printers del plugin: `meeko` imprime cada sección del componente y delega el script, el estilo y
 * la plantilla en los printers de TypeScript, CSS y HTML de Prettier. Desde 1.3.0 incluye también
 * `estree`, el printer de JavaScript y TypeScript de Prettier con la regla de
 * `meekoPreserveArrayBreaks` y `meekoPreserveExpressionBreaks`: sustituye al de Prettier en todo lo que se formatee con el plugin
 * cargado (archivos `.ts`, `.js`, `.tsx`, `.mjs`, el script de los `.meeko` y las expresiones de la
 * plantilla) y delega, al formatear, en el printer `estree` del Prettier que lo ejecuta o en el de
 * un plugin anterior de la lista. Si otro plugin posterior también define `estree`, Prettier usa el
 * del último de la lista de `plugins`.
 *
 * @since 1.1.0
 * @example
 * ```ts
 * import { printers } from "@meekojs/meeko/prettier";
 *
 * Object.keys(printers).includes("meeko"); // true
 * ```
 */
export const printers: Record<string, Printer> = {
	meeko: meekoPrinter,
	estree: preserveArrayBreaksPrinter,
	...templatePlugin.printers,
}

/**
 * Opciones propias del plugin para Prettier: `meekoIndentSections` (booleana, `false` por
 * defecto), desde 1.3.0, `meekoPreserveArrayBreaks` (booleana, `true` por defecto), desde 2.0.0, `meekoPreserveExpressionBreaks` (booleana, `false` por defecto) y, desde 2.9.0, `meekoBreakBlockChildren` (booleana, `false` por defecto). Los nombres
 * de las opciones son estables. Meeko no ordena clases: lo hace un plugin como
 * `prettier-plugin-tailwindcss`, que desde 2.0.0 también alcanza la plantilla.
 *
 * @since 1.1.0
 * @example
 * ```json
 * { "plugins": ["@meekojs/meeko/prettier"], "meekoIndentSections": true, "meekoPreserveArrayBreaks": false }
 * ```
 * @see https://meekojs.com/docs/editors#formato-con-prettier
 */
export const options: SupportOptions = {
	meekoIndentSections: {
		type: 'boolean',
		category: 'Meeko',
		default: false,
		description: 'Indent the content of <script>, <script server>, <template> and <style> sections in .meeko files.',
	},
	meekoPreserveArrayBreaks: {
		type: 'boolean',
		category: 'Meeko',
		default: true,
		description: 'Keep arrays, array patterns and tuple types expanded when the source has a line break between [ and the first element, like objectWrap: "preserve" does for objects.',
	},
	meekoPreserveExpressionBreaks: {
		type: 'boolean',
		category: 'Meeko',
		default: false,
		description: 'Keep a ternary, a method chain or a call split when the source has a line break before its first ?, its first . or its first argument.',
	},
	meekoBreakBlockChildren: {
		type: 'boolean',
		category: 'Meeko',
		default: false,
		description: 'Put the children of a block element that holds only elements on their own lines, even if they fit. Needs htmlWhitespaceSensitivity: "ignore".',
	},
}

/**
 * Plugin de Prettier para componentes `.meeko`. Formatea `<script>` y `<script server>` como
 * TypeScript, `<style>` como CSS y la plantilla como HTML, con los valores de las directivas y el
 * texto `{expr}` formateados como expresiones. Desde 1.3.0 normaliza el atributo estático `class`
 * de los elementos (espacios colapsados, sin clases repetidas). Un archivo que no compila no se formatea.
 *
 * @since 1.1.0
 * @example
 * ```ts
 * import { format } from "prettier";
 * import meeko from "@meekojs/meeko/prettier";
 *
 * const output = await format('<script lang="ts">const a=1</script><template><p>{a}</p></template>', {
 *   parser: "meeko",
 *   plugins: [meeko],
 * });
 * ```
 * @see https://meekojs.com/docs/editors#formato-con-prettier
 */
const plugin: Plugin = { languages, parsers, printers, options }
export default plugin
