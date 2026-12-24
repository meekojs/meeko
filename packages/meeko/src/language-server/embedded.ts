import type { Color, ColorInformation, ColorPresentation } from 'vscode-css-languageservice'
import type { IAttributeData, IHTMLDataProvider, IValueData } from 'vscode-html-languageservice'
import type { CompletionItem, CompletionList, Diagnostic, Hover, MarkupContent, Position, Range } from 'vscode-languageserver/node'

import { getCSSLanguageService } from 'vscode-css-languageservice'
import { getDefaultHTMLDataProvider, getLanguageService as getHtmlLanguageService } from 'vscode-html-languageservice'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { CompletionItemKind, CompletionItemTag, DiagnosticSeverity, DiagnosticTag, InsertTextFormat, MarkupKind } from 'vscode-languageserver/node'

import type { HtmlAttributeInfo } from './html-data-source'
import type { Region, TagContext } from './regions'

import { isCandidates } from '../compiler/transforms/dynamic-tag'
import { elementAccepts } from '../shared/html-attributes'
import { ariaRoles } from '../shared/html-data/aria'
import { builtinTag } from './builtin-tags'
import { cssClassRules } from './class-rules'
import { attributeValueType, htmlAttributeSource } from './html-data-source'
import { localized, t } from './l10n'
import { nativeTagName, styleRegion, tagAt, templateRegion } from './regions'

export type { TagContext } from './regions'
export { nativeTagName, styleRegion, tagAt, templateRegion } from './regions'

// HTML of the template and CSS of `<style>`, outside the TypeScript model: what the editor offers
// while writing markup and styles. Every function reads the text, so it works while a tag or a
// rule is still being typed and the component does not compile.

const htmlData = getDefaultHTMLDataProvider()
const cssService = getCSSLanguageService()

const markup = (description: string | MarkupContent | undefined): string | undefined => (typeof description === 'string' ? description : description?.value)

/**
 * The HTML data of the template's markup service, from {@link htmlAttributeSource}: the attribute
 * names that Meeko writes on each element (the compiler's table, as `bind:` offers them), with the
 * MDN description, references and browser status of VS Code's data where it has them, and the
 * standard's link and status otherwise. Tags stay those of VS Code's data.
 */
const meekoHtmlData: IHTMLDataProvider = {
	getId: () => 'meeko',
	isApplicable: () => true,
	provideTags: () => htmlData.provideTags(),
	provideAttributes(tag) {
		const known = new Map(htmlData.provideAttributes(tag.toLowerCase()).map((attribute) => [attribute.name, attribute]))
		return htmlAttributeSource()
			.attributes(tag)
			.map((info): IAttributeData => {
				const mdn = known.get(info.name)
				const status = [info.deprecated ? t('**Deprecated.**') : undefined, info.experimental ? '**Experimental.**' : undefined].filter(Boolean).join(' ')
				const description = [status, markup(mdn?.description) ?? info.description, info.spec && t('[Specification]({0})', info.spec)].filter(Boolean).join('\n\n')
				return {
					name: info.name,
					...(description ? { description: { kind: MarkupKind.Markdown, value: description } } : {}),
					...(info.boolean ? { valueSet: 'v' } : info.values?.length ? { valueSet: 'meeko' } : {}),
					...(mdn?.references ? { references: mdn.references } : {}),
					...(mdn?.browsers ? { browsers: mdn.browsers } : {}),
					...(mdn?.status ? { status: mdn.status } : {}),
				}
			})
	},
	provideValues(tag, attribute) {
		const info = htmlAttributeSource()
			.attributes(tag)
			.find((candidate) => candidate.name === attribute.toLowerCase())
		const known = new Map(htmlData.provideValues(tag.toLowerCase(), attribute.toLowerCase()).map((value) => [value.name, value]))
		return (info?.values ?? []).filter((value) => value !== '').map((name): IValueData => known.get(name) ?? { name })
	},
}

const htmlService = getHtmlLanguageService({ useDefaultDataProvider: false, customDataProviders: [meekoHtmlData] })

/** The deprecated attributes of `tag` struck through, as `bind:` marks them. */
function markDeprecated(items: CompletionItem[], tag: string): CompletionItem[] {
	const deprecated = new Set(
		htmlAttributeSource()
			.attributes(tag)
			.filter((info) => info.deprecated)
			.map((info) => info.name),
	)
	return items.map((item) => (deprecated.has(item.label) ? { ...item, tags: [CompletionItemTag.Deprecated] } : item))
}
// `@layer` and nesting are standard; an unknown at-rule (a PostCSS plugin's) is not an error here.
cssService.configure({ validate: true, lint: { unknownAtRules: 'ignore' } })

const specialTagDocumentation = localized(
	() =>
		({
			render: [
				'```html',
				'<render snippet="snippets.name" args="value, action" />',
				'```',
				t("Renders a snippet this component received. `snippet` is an expression, normally a key of `defineSnippets`; `args` passes values to the parent's content. An absent optional snippet renders nothing. `<render>` admits no content inside."),
			].join('\n\n'),
			snippet: [
				'```html',
				'<snippet name="title" params="item, index">…</snippet>',
				'```',
				t('Fills a snippet declared by the child component. It must be a direct child of its tag. The content belongs to the parent; `params` names the arguments the child sends from `<render>`.'),
			].join('\n\n'),
		}) as const,
)

const specialAttributeDocumentation = localized(
	() =>
		({
			render: {
				if: t('**`if`** · Renders this `<render>` only when the expression is true.'),
				'else-if': t('**`else-if`** · Alternative to the previous branch of the chain.'),
				else: t('**`else`** · Final alternative of the chain, without a value.'),
				snippet: t('**`snippet`** · Expression of type `Snippet<Args> | undefined` to render. Normally `snippets.name`, declared with `defineSnippets`. It is required; if it is `undefined`, nothing renders.'),
				args: t('**`args`** · Comma-separated expressions the snippet receives, in the order and with the types of the tuple declared in `defineSnippets`.'),
				'if:when': t('**`if:when`** · Renders this `<render>` only when the expression is true.'),
			},
			snippet: {
				if: t('**`if`** · Alias of `if:when`: passes the snippet to the child only while the expression is true.'),
				name: t('**`name`** · Name of the snippet it fills in the child component; it must match a key of its `defineSnippets`.'),
				params: t('**`params`** · Comma-separated names of the arguments the child passes from `<render args="…">`. Their types are inferred from `defineSnippets`.'),
				'if:when': t('**`if:when`** · Passes the snippet to the child only when the expression is true. The child must have declared it optional.'),
			},
		}) as const,
)

export function specialTemplateDocumentation(tag: 'render' | 'snippet', attribute?: string): string | undefined {
	return attribute === undefined ? specialTagDocumentation()[tag] : (specialAttributeDocumentation()[tag] as Record<string, string>)[attribute]
}

/** The document with only `region` kept: positions and offsets stay those of the `.meeko`. */
/** Document with everything outside `region` replaced by spaces; positions stay the same. */
export function masked(document: TextDocument, region: Region, language: string): TextDocument {
	const source = document.getText()
	const blank = (text: string): string => text.replace(/[^\r\n]/g, ' ')
	const text = blank(source.slice(0, region.contentStart)) + source.slice(region.contentStart, region.contentEnd) + blank(source.slice(region.contentEnd))
	return TextDocument.create(`${document.uri}#${language}`, language, document.version, text)
}

const inside = (region: Region | undefined, offset: number): region is Region => region !== undefined && offset >= region.contentStart && offset <= region.contentEnd

/** `on:event` names of an HTML element, from the HTML data of VS Code (MDN descriptions). */
export function domEventCompletion(document: TextDocument, position: Position, context: TagContext, word: string, element = context.tag): CompletionItem[] {
	const start = document.positionAt(document.offsetAt(position) - word.length)
	return htmlData
		.provideAttributes(element.toLowerCase())
		.filter((attribute) => /^on[a-z]/.test(attribute.name))
		.map((attribute): CompletionItem => {
			const event = attribute.name.slice(2)
			return {
				label: `on:${event}`,
				kind: CompletionItemKind.Event,
				...(attribute.description ? { documentation: attribute.description } : {}),
				insertTextFormat: InsertTextFormat.Snippet,
				textEdit: { range: { start, end: position }, newText: `on:${event}="$1"` },
			}
		})
}

/**
 * The tags that `<component is="...">` renders when every result of its expression is a string
 * literal (`href ? 'a' : 'button'`); `undefined` for another tag, an expression that may give a
 * component, or a tag without `is`.
 */
export function dynamicTags(source: string, context: TagContext): string[] | undefined {
	// The whole name: `context.tag` ends at the cursor when it is on the name.
	if (/^<([A-Za-z][\w$.-]*)/.exec(source.slice(context.tagStart, context.tagEnd))?.[1] !== 'component') return undefined
	const value = /(?:^|\s)is\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(source.slice(context.tagStart, context.tagEnd))
	const expression = value?.[1] ?? value?.[2]
	if (!expression?.trim()) return undefined
	const candidates = isCandidates(expression)
	return candidates.others.length === 0 && candidates.tags.length > 0 ? [...new Set(candidates.tags.map((literal) => literal.tag))] : undefined
}

/**
 * HTML attributes of the tags of `<component is>`, from the HTML data of VS Code: the ones of any of
 * them, as Meeko only writes each one while the current tag accepts it. Handlers are left out.
 */
export function dynamicTagAttributeCompletion(document: TextDocument, position: Position, word: string, tags: readonly string[], present: ReadonlySet<string>): CompletionItem[] {
	const start = document.positionAt(document.offsetAt(position) - word.length)
	const seen = new Map<string, { tags: string[]; description?: string | MarkupContent }>()
	for (const tag of tags) {
		for (const attribute of meekoHtmlData.provideAttributes(tag)) {
			if (/^on[a-z]/.test(attribute.name) || present.has(attribute.name) || seen.has(attribute.name)) continue
			// Which tags write it, by the same data as the compiler (no `type` on `<a>`, for example).
			const accepting = tags.filter((candidate) => elementAccepts(candidate, attribute.name))
			if (accepting.length) seen.set(attribute.name, { tags: accepting, ...(attribute.description ? { description: attribute.description } : {}) })
		}
	}
	return [...seen].map(([name, entry]): CompletionItem => ({
		label: name,
		kind: CompletionItemKind.Property,
		// Global attributes apply to every tag; the others say which ones they apply to.
		...(entry.tags.length < tags.length ? { detail: t('Only on {0}', entry.tags.map((tag) => `<${tag}>`).join(', ')) } : {}),
		...(entry.description ? { documentation: entry.description } : {}),
		sortText: `1${entry.tags.length < tags.length ? '0' : '1'}${name}`,
		insertTextFormat: InsertTextFormat.Snippet,
		textEdit: { range: { start, end: position }, newText: `${name}="$1"` },
	}))
}

/** Global attributes that a template binds most often: right after the element's own ones. */
const commonGlobalAttributes: ReadonlySet<string> = new Set(['class', 'style', 'id', 'title', 'hidden', 'role', 'tabindex', 'lang', 'dir', 'inert', 'popover'])

/**
 * `bind:attr` for the HTML attributes of `tags` (the element, or the tags of `<component is>`), from
 * {@link htmlAttributeSource}: `bind:attr="$1"` with the cursor inside the quotes, the type that the
 * expression should have in `detail` and the MDN description. The element's own attributes go first,
 * then the usual global ones (`class`, `style`, `id`…), the other global ones and `aria-*`; last,
 * `bind:data-*`. `order` goes before each `sortText`, to place the list among other items.
 */
export function bindAttributeCompletion(document: TextDocument, position: Position, word: string, tags: readonly string[], present: ReadonlySet<string>, order = ''): CompletionItem[] {
	const range = { start: document.positionAt(document.offsetAt(position) - word.length), end: position }
	const seen = new Map<string, { info: HtmlAttributeInfo; tags: string[] }>()
	for (const tag of tags) {
		for (const info of htmlAttributeSource().attributes(tag)) {
			const entry = seen.get(info.name)
			if (entry) entry.tags.push(tag)
			else seen.set(info.name, { info, tags: [tag] })
		}
	}
	const items = [...seen.values()]
		.filter(({ info }) => !present.has(`bind:${info.name}`))
		.map(({ info, tags: accepting }): CompletionItem => {
			const label = `bind:${info.name}`
			const signature = `${label}: ${attributeValueType(info)}`
			const description = info.description
			const only = accepting.length < tags.length ? t('Only on {0}.', accepting.map((tag) => `<${tag}>`).join(', ')) : undefined
			// Values that the type does not list: many, suggestions only (`autocomplete`) or a token list (`role`).
			const listed = info.values?.length && (info.values.length > 8 || info.freeform || info.tokens) ? `${info.tokens ? t('Values, separated by spaces') : info.freeform ? t('Suggested values') : t('Values')}: ${info.values.map((value) => `\`${value}\``).join(', ')}.` : undefined
			const status = [info.deprecated ? t('**Deprecated.**') : undefined, info.experimental ? '**Experimental.**' : undefined].filter(Boolean).join(' ') || undefined
			const rank = !info.global ? 0 : commonGlobalAttributes.has(info.name) ? 1 : info.name.startsWith('aria-') ? 3 : 2
			return {
				label,
				kind: CompletionItemKind.Property,
				detail: signature,
				documentation: { kind: MarkupKind.Markdown, value: bindDocumentation(signature, [status, only, description, listed, info.spec && t('[Specification]({0})', info.spec)]) },
				...(info.deprecated ? { tags: [CompletionItemTag.Deprecated] } : {}),
				sortText: `${order}${rank}${info.name}`,
				filterText: label,
				insertTextFormat: InsertTextFormat.Snippet,
				textEdit: { range, newText: `${label}="$1"` },
				// Enumerated values open inside the quotes, before the expressions.
				...(info.values?.length ? { command: { title: t('Values'), command: 'editor.action.triggerSuggest' } } : {}),
			}
		})
	if (!present.has('bind:data-')) {
		items.push({
			label: 'bind:data-',
			kind: CompletionItemKind.Property,
			detail: 'bind:data-*: string',
			documentation: { kind: MarkupKind.Markdown, value: bindDocumentation('bind:data-*: string', [t('Own `data-*` attribute, read with `dataset`.')]) },
			sortText: `${order}4data-`,
			filterText: 'bind:data-',
			insertTextFormat: InsertTextFormat.Snippet,
			textEdit: { range, newText: 'bind:data-$1="$2"' },
		})
	}
	return items
}

/** The documentation of `bind:attr`: its signature, notes and the rule of empty values. */
function bindDocumentation(signature: string, notes: ReadonlyArray<string | undefined>): string {
	return ['```ts', signature, '```', ...notes.filter((note): note is string => Boolean(note)).flatMap((note) => ['', note]), '', t('`null`, `undefined` or `false` do not write the attribute.')].join('\n')
}

/**
 * Hover of the name of `<component is>` with HTML tags: the elements it may render and the rule of
 * its attributes, with the MDN description of each tag.
 */
export function dynamicTagHover(document: TextDocument, position: Position): Hover | undefined {
	const source = document.getText()
	const offset = document.offsetAt(position)
	const context = tagAt(source, offset)
	if (!context || offset > context.tagStart + 1 + 'component'.length) return undefined
	const tags = dynamicTags(source, context)
	if (!tags) return undefined
	const descriptions = htmlData.provideTags()
	const lines = tags.map((tag) => {
		const description = descriptions.find((item) => item.name === tag)?.description
		const text = typeof description === 'string' ? description : description?.value
		return `- \`<${tag}>\`${text ? `: ${text.split('\n')[0]}` : ''}`
	})
	return {
		contents: {
			kind: MarkupKind.Markdown,
			value: [
				'```typescript',
				t('(element) {0}', tags.map((tag) => `<${tag}>`).join(' | ')),
				'```',
				'',
				t('`<component is>` renders one of these tags according to `is`. An attribute that the current tag does not admit is not written; global ones (`class`, `id`, `aria-*`, `data-*`…) and events always are. When the tag changes, the content moves to the new element with its state.'),
				'',
				...lines,
			].join('\n'),
		},
		range: { start: document.positionAt(context.tagStart + 1), end: document.positionAt(context.tagStart + 1 + 'component'.length) },
	}
}

/**
 * HTML attribute names of an element (`type`, `href`, `aria-*`…), with their snippet and MDN
 * documentation. Event handler attributes are left out: Meeko writes them as `on:event`. `element`
 * is the element a built-in tag renders: `<MeekoLink>` completes the attributes of an `<a>`.
 */
export function htmlAttributeCompletion(document: TextDocument, position: Position, present: ReadonlySet<string>, element?: string): CompletionItem[] {
	const template = templateRegion(document.getText())
	if (!template) return []
	let html = masked(document, template, 'html')
	const tagStart = html.getText().lastIndexOf('<', document.offsetAt(position) - 1)
	const tag = element === undefined ? undefined : /^<([A-Za-z][\w$.-]*)/.exec(html.getText().slice(tagStart))?.[1]
	if (element !== undefined && tag && tag.length >= element.length) {
		// Same length, so positions do not move: `<MeekoLink` reads as `<a        `.
		const text = html.getText()
		html = TextDocument.create(html.uri, 'html', html.version, `${text.slice(0, tagStart + 1)}${element.padEnd(tag.length)}${text.slice(tagStart + 1 + tag.length)}`)
	}
	const list = htmlService.doComplete(html, position, htmlService.parseHTMLDocument(html))
	const items = list.items.filter((item) => item.kind !== CompletionItemKind.Snippet && !/^on[a-z]/.test(item.label) && !present.has(item.label)).map((item) => ({ ...item, sortText: `1${item.sortText ?? item.label}` }))
	return markDeprecated(items, element ?? /^<([A-Za-z][\w$.-]*)/.exec(html.getText().slice(tagStart))?.[1] ?? '')
}

/**
 * Completion of the template markup that TypeScript does not model: tag names, closing tags and
 * the values of HTML attributes (`type="…"`). `undefined` outside the template or in a value that
 * holds an expression.
 */
export function htmlCompletion(document: TextDocument, position: Position): CompletionList | undefined {
	const source = document.getText()
	const offset = document.offsetAt(position)
	const template = templateRegion(source)
	if (!inside(template, offset)) return undefined
	const context = tagAt(source, offset)
	if (context?.component) return undefined
	// Directive values and `{…}` interpolations are TypeScript.
	if (context?.value && /^(?:bind|on|if|each|model|ref|html)\b/.test(context.value.attribute)) return undefined
	const open = source.lastIndexOf('{', offset - 1)
	if (!context && open > source.lastIndexOf('}', offset - 1) && open >= template.contentStart) return undefined
	// `type="…"`, `role="…"`, `aria-pressed="…"`: the values of Meeko's HTML data.
	const values = context?.value ? staticValueCompletion(document, position, context) : undefined
	if (values?.length) return { isIncomplete: false, items: values }
	const html = masked(document, template, 'html')
	const parsed = htmlService.parseHTMLDocument(html)
	const list = htmlService.doComplete(html, position, parsed)
	// A lowercase tag only: components come from their own completion.
	const items = markDeprecated(
		list.items.filter((item) => item.kind !== CompletionItemKind.Snippet && !/^on[a-z]/.test(item.label)),
		context?.tag ?? '',
	)
	const snippet = snippetTagCompletion(document, position, parsed)
	if (snippet) items.unshift(snippet)
	const typed = /<([a-z]*)$/.exec(source.slice(Math.max(0, offset - 64), offset))
	if (typed && 'render'.startsWith(typed[1]!)) {
		const tagStart = offset - typed[0].length
		items.unshift({
			label: 'render',
			kind: CompletionItemKind.Property,
			detail: t('Renders a snippet with its arguments'),
			documentation: { kind: MarkupKind.Markdown, value: specialTagDocumentation().render },
			sortText: '0',
			insertTextFormat: InsertTextFormat.Snippet,
			textEdit: { range: { start: document.positionAt(tagStart + 1), end: position }, newText: 'render snippet="$1" />' },
		})
	}
	return items.length ? { isIncomplete: list.isIncomplete, items } : undefined
}

/**
 * The values of a static attribute of an element from {@link htmlAttributeSource}: the whole value
 * is replaced, or only the current token in a list (`role="button |"`, `rel`). Deprecated values
 * of `role` are marked.
 */
function staticValueCompletion(document: TextDocument, position: Position, context: TagContext): CompletionItem[] | undefined {
	const value = context.value!
	// SVG attributes keep their case (`gradientUnits`); HTML ones are read without it.
	const info = htmlAttributeSource()
		.attributes(nativeTagName(context))
		.find((attribute) => attribute.name === (context.svg ? value.attribute : value.attribute.toLowerCase()))
	if (!info?.values?.length) return undefined
	const source = document.getText()
	const offset = document.offsetAt(position)
	const quote = source[value.start - 1]
	const close = quote === '"' || quote === "'" ? source.indexOf(quote, offset) : -1
	const end = close < 0 ? offset : close
	const token = info.tokens ? /\S*$/.exec(source.slice(value.start, offset))![0] : source.slice(value.start, offset)
	const tokenEnd = info.tokens ? offset + /^\S*/.exec(source.slice(offset, end))![0].length : end
	const range = { start: document.positionAt(offset - token.length), end: document.positionAt(tokenEnd) }
	const type = attributeValueType(info)
	return info.values
		.filter((candidate) => candidate !== '')
		.map((candidate, index): CompletionItem => {
			const role = info.name === 'role' ? (ariaRoles as Readonly<Record<string, { readonly description: string; readonly deprecated?: true }>>)[candidate] : undefined
			return {
				label: candidate,
				kind: CompletionItemKind.EnumMember,
				detail: `${info.name}: ${type}`,
				...(role?.description ? { documentation: role.description } : {}),
				...(role?.deprecated ? { tags: [CompletionItemTag.Deprecated] } : {}),
				sortText: String(index).padStart(3, '0'),
				textEdit: { range, newText: candidate },
			}
		})
}

/**
 * `<snippet name="…">` while a tag name is typed (`<sn`) right inside a component tag
 * (`<AppCard>`, `<MeekoAwait>`), whose snippets it fills; after inserting it the names of the
 * child's snippets are offered. Not inside `<MeekoLink>`, which renders its content in the `<a>`
 * (`MEEK061`), nor in an element.
 */
function snippetTagCompletion(document: TextDocument, position: Position, parsed: ReturnType<typeof htmlService.parseHTMLDocument>): CompletionItem | undefined {
	const source = document.getText()
	const offset = document.offsetAt(position)
	const typed = /<([a-z]*)$/.exec(source.slice(Math.max(0, offset - 64), offset))
	if (!typed || !'snippet'.startsWith(typed[1]!)) return undefined
	const tagStart = offset - typed[0].length
	// The node that contains the `<` is the parent of the tag being typed.
	const parent = parsed.findNodeAt(tagStart).tag
	if (!parent || !/^[A-Z]/.test(parent)) return undefined
	const builtin = builtinTag(parent)
	if (builtin && !builtin.component) return undefined
	return {
		label: 'snippet',
		kind: CompletionItemKind.Property,
		detail: t('Snippet of <{0}>: <snippet name="…">', parent),
		documentation: { kind: MarkupKind.Markdown, value: specialTagDocumentation().snippet },
		sortText: '0',
		insertTextFormat: InsertTextFormat.Snippet,
		textEdit: { range: { start: document.positionAt(tagStart + 1), end: position }, newText: 'snippet name="$1">$0</snippet>' },
		command: { title: 'Snippets', command: 'editor.action.triggerSuggest' },
	}
}

/** MDN documentation of an HTML tag or attribute of the template. */
export function htmlHover(document: TextDocument, position: Position): Hover | undefined {
	const source = document.getText()
	const offset = document.offsetAt(position)
	const template = templateRegion(source)
	if (!inside(template, offset)) return undefined
	const context = tagAt(source, offset)
	if (context?.component) return undefined
	const html = masked(document, template, 'html')
	return htmlService.doHover(html, position, htmlService.parseHTMLDocument(html)) ?? undefined
}

/** Hover of Meeko's snippet syntax; leave quoted values to the typed component model. */
export function specialTemplateHover(document: TextDocument, position: Position): Hover | undefined {
	const source = document.getText()
	const offset = document.offsetAt(position)
	const template = templateRegion(source)
	if (!inside(template, offset)) return undefined
	const tagStart = source.lastIndexOf('<', offset)
	if (tagStart < template.contentStart) return undefined
	const opening = /^<(render|snippet)(?=[\s/>])/.exec(source.slice(tagStart))
	const closing = /^<\/(render|snippet)\s*>/.exec(source.slice(tagStart))
	const tag = (opening?.[1] ?? closing?.[1]) as 'render' | 'snippet' | undefined
	if (!tag) return undefined
	const nameStart = tagStart + (closing ? 2 : 1)
	const nameEnd = nameStart + tag.length
	const makeHover = (start: number, end: number, markdown: string): Hover => ({
		contents: { kind: MarkupKind.Markdown, value: markdown },
		range: { start: document.positionAt(start), end: document.positionAt(end) },
	})
	if (offset >= nameStart && offset < nameEnd) return makeHover(nameStart, nameEnd, specialTagDocumentation()[tag])
	if (!opening) return undefined
	const context = tagAt(source, offset)
	if (!context || context.tag !== tag || context.tagStart !== tagStart || context.value) return undefined
	let quote: string | undefined
	for (let index = nameEnd; index < context.tagEnd; index++) {
		const char = source[index]!
		if (quote) {
			if (char === quote) quote = undefined
			continue
		}
		if (char === '"' || char === "'") {
			quote = char
			continue
		}
		if (!/\s/.test(char)) continue
		const match = /^([A-Za-z_:][\w:-]*)/.exec(source.slice(index + 1))
		if (!match) continue
		const start = index + 1
		const end = start + match[1]!.length
		const markdown = specialTemplateDocumentation(tag, match[1]!)
		if (markdown && offset >= start && offset < end) return makeHover(start, end, markdown)
		index = end - 1
	}
	return undefined
}

/** `<div>` and `</div>` edited together, also in the tags of components. */
export function linkedEditingRanges(document: TextDocument, position: Position): Range[] | undefined {
	const template = templateRegion(document.getText())
	if (!inside(template, document.offsetAt(position))) return undefined
	const html = masked(document, template, 'html')
	return htmlService.findLinkedEditingRanges(html, position, htmlService.parseHTMLDocument(html)) ?? undefined
}

/**
 * The closing tag that typing `>` (or the `/` of `</`) completes, as the HTML extension of
 * VS Code inserts it: a snippet such as `$0</div>`, or `undefined`.
 */
export function tagCompletion(document: TextDocument, position: Position): string | undefined {
	const template = templateRegion(document.getText())
	if (!inside(template, document.offsetAt(position))) return undefined
	const html = masked(document, template, 'html')
	return htmlService.doTagComplete(html, position, htmlService.parseHTMLDocument(html)) ?? undefined
}

function styleDocument(document: TextDocument): TextDocument | undefined {
	const style = styleRegion(document.getText())
	return style ? masked(document, style, 'css') : undefined
}

/** CSS completion inside `<style>`. */
export function cssCompletion(document: TextDocument, position: Position): CompletionList | undefined {
	const style = styleRegion(document.getText())
	if (!inside(style, document.offsetAt(position))) return undefined
	const css = masked(document, style, 'css')
	return cssService.doComplete(css, position, cssService.parseStylesheet(css))
}

/** CSS documentation of a property, value or selector inside `<style>`. */
export function cssHover(document: TextDocument, position: Position): Hover | undefined {
	const style = styleRegion(document.getText())
	if (!inside(style, document.offsetAt(position))) return undefined
	const css = masked(document, style, 'css')
	return cssService.doHover(css, position, cssService.parseStylesheet(css)) ?? undefined
}

/** Colors of `<style>`, for the color decorators and picker. */
export function documentColors(document: TextDocument): ColorInformation[] {
	const css = styleDocument(document)
	return css ? cssService.findDocumentColors(css, cssService.parseStylesheet(css)) : []
}

export function colorPresentations(document: TextDocument, color: Color, range: Range): ColorPresentation[] {
	const css = styleDocument(document)
	return css ? cssService.getColorPresentations(css, cssService.parseStylesheet(css), color, range) : []
}

/** A class selector of `<style>`: `.card` in `.card:hover > p`. */
export interface StyleClass {
	readonly name: string
	/** Offset of the `.` in the `.meeko`. */
	readonly start: number
	readonly end: number
	/** Inside `:global(…)`, so it may style markup of other components. */
	readonly global: boolean
}

/** Class selectors of `<style>`; none while its CSS does not parse. */
export function styleClasses(source: string): StyleClass[] {
	const style = styleRegion(source)
	if (!style) return []
	return (cssClassRules(source.slice(style.contentStart, style.contentEnd), style.contentStart) ?? []).filter((rule) => source[rule.start] === '.' && !rule.context.some((context) => context.startsWith('@utility '))).map((rule) => ({ name: rule.name, start: rule.start, end: rule.end, global: rule.global }))
}

/**
 * Diagnostics of `<style>`: CSS errors and, in `<style scoped>`, classes that neither the template
 * nor the script names. A name counts anywhere in their text, so classes built in the script
 * (`classList.add("open")`, a `computed`) are used too, and a prefix before an interpolation
 * (`badge--${tone}`) covers every class that starts with it. `:global(…)` classes are never
 * reported: they may style other components.
 */
export function styleDiagnostics(document: TextDocument): Diagnostic[] {
	const source = document.getText()
	const style = styleRegion(source)
	if (!style) return []
	const css = masked(document, style, 'css')
	const diagnostics: Diagnostic[] = cssService
		.doValidation(css, cssService.parseStylesheet(css))
		// `:global(…)` is Meeko's way out of the scope, not an unknown pseudo-class.
		.filter((item) => !/:global/.test(css.getText(item.range)) && !/global/.test(String(item.message)))
		.map((item) => ({ ...item, source: 'Meeko' }))
	if (!/\bscoped\b/.test(style.attributes)) return diagnostics
	const code = source.slice(0, style.contentStart) + source.slice(style.contentEnd)
	const prefixes = [...code.matchAll(/([\w-]+)\$\{/g)].map((match) => match[1]!)
	const used = (name: string): boolean => new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`).test(code) || prefixes.some((prefix) => name.startsWith(prefix))
	const classes = styleClasses(source)
	for (const entry of classes) {
		if (entry.global || used(entry.name)) continue
		diagnostics.push({
			range: { start: document.positionAt(entry.start), end: document.positionAt(entry.end) },
			message: t('Neither the template nor the script uses the class .{0}: <style scoped> only reaches the tags of this component', entry.name),
			code: 'MEEK_UNUSED_CLASS',
			source: 'Meeko',
			severity: DiagnosticSeverity.Hint,
			tags: [DiagnosticTag.Unnecessary],
		})
	}
	return diagnostics
}

/** The text of a hover's contents, for tests and logs. */
export function hoverText(hover: Hover | undefined): string {
	const contents = hover?.contents
	if (!contents) return ''
	if (typeof contents === 'string') return contents
	if (Array.isArray(contents)) return contents.map((part) => (typeof part === 'string' ? part : part.value)).join('\n')
	return (contents as MarkupContent).value
}
