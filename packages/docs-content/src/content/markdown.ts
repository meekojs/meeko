import type { TrustedHtml } from '@meekojs/meeko'
import type { MarkdownIt, Token } from 'markdown-it'

import { trustHtml } from '@meekojs/meeko'
import GithubSlugger from 'github-slugger'
import markdownIt from 'markdown-it'
import { existsSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'

import type { RenderedDoc, TocEntry } from '../types/docs'
import type { HtmlPolicyChange } from './html-policy'

import { referenceHref } from './api-groups'
import { catalog, pageOfSource, publishedCatalog } from './catalog'
import { blockLanguage, createHighlight } from './highlight'
import { applyHtmlPolicy, isAllowedUrl } from './html-policy'
import { originalFile } from './i18n'
import { messages } from './messages'
import { currentSourceContext, effectiveFile, githubUrl, readOriginalFile, readRepositoryFile, repositoryRoot, repositoryUrl, siteOrigin, sitePath, sourceCache } from './repository'

const blobPrefix = `${repositoryUrl}/blob/main/`
const treePrefix = `${repositoryUrl}/tree/main/`
/** The packages that left this repository after 2.7.0: a file of `packages/<name>` is in `meekojs/<name>`, at the same path. */
const movedPackage = /^packages\/(ai|i18n|icon|ui)(?:\/(.+))?$/

/** Plain text of an inline token: its text and inline code, without markup. */
function inlineText(token: Token | undefined): string {
	return (token?.children ?? [])
		.map((child) => (child.type === 'text' || child.type === 'code_inline' ? child.content : ''))
		.join('')
		.trim()
}

/** Raw-text HTML elements and component-like generic names in prose are examples, not markup. */
function literalTag(html: string): boolean {
	return /^<\/?(?:script|style|textarea|title|xmp|iframe|noembed|noframes|plaintext|listing|pre)(?=[\s/>])/i.test(html) || /^<\/?[A-Z][\w.-]*\s*>/.test(html)
}

/**
 * Type of the tokens whose HTML the render writes itself, such as the title of a callout: unlike
 * `html_block` and `html_inline`, which hold the document's raw HTML, they skip the HTML policy.
 */
const trustedHtml = 'meeko_html'

/** A document parsed for rendering, with its raw HTML already through the HTML policy. */
interface ParsedDocument {
	readonly tokens: Token[]
	/** What the HTML policy escaped or removed, in document order. */
	readonly changes: readonly HtmlPolicyChange[]
}

/**
 * Parses a document and applies the HTML policy ({@link applyHtmlPolicy}) to its raw HTML. Block
 * openers of raw-text elements are escaped first: an unclosed one can consume later headings.
 */
function parseDocument(md: MarkdownIt, text: string): ParsedDocument {
	let tokens = md.parse(text, {})
	let lines: string[] | undefined
	const escapedLines: HtmlPolicyChange[] = []
	while (true) {
		const block = tokens.find((token) => token.type === 'html_block' && literalTag(token.content.trimStart()))
		if (!block?.map) break
		lines ??= text.split('\n')
		const line = block.map[0]
		const escaped = lines[line]!.replace(/^([ \t]{0,3})</, '$1&lt;')
		if (escaped === lines[line]) break
		escapedLines.push({ action: 'escaped', html: /<[^>]*>?/.exec(lines[line]!)![0], reason: 'a component name or an element whose content is not HTML', line: line + 1 })
		lines[line] = escaped
		tokens = md.parse(lines.join('\n'), {})
	}
	const policy = applyHtmlPolicy(tokens)
	for (const [token, html] of policy.html) token.content = html
	const changes = [...escapedLines, ...policy.changes].sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
	return { tokens, changes }
}

/**
 * What the HTML policy escapes or removes from the raw HTML of a document, with the line of each
 * fragment: what the preview tells the author that the page will not show as written.
 */
export async function rawHtmlChanges(text: string): Promise<readonly HtmlPolicyChange[]> {
	return parseDocument(await markdown(), text).changes
}

/** `decodeURI`, or the text as it is when its escapes are malformed, such as `%E0%A4`. */
function decodeUriSafely(text: string, decode: (text: string) => string = decodeURI): string {
	try {
		return decode(text)
	} catch {
		return text
	}
}

/** A written page of the reference by its file: `docs/reference/<group>/<slug>.md`, or its index. */
const referenceFile = /^docs\/reference\/(?:README\.md|[^/]+\/([^/]+)\.md)$/

/**
 * Site URL of a file of the reference (`docs/reference/macros/definerpc.md` → `/docs/reference/definerpc`),
 * or `undefined` for any other file. The documents live in the database, so the file has no page on GitHub.
 */
function referencePage(file: string): string | undefined {
	const match = referenceFile.exec(file)
	if (!match) return undefined
	return match[1] === undefined ? referenceHref : `${referenceHref}/${match[1]}`
}

/**
 * `x.md#y` and `https://meekojs.com/docs/x#y` → `/docs/x#y`, other repository files → GitHub. Relative links
 * resolve from the real location of `from` in the repository (`CHANGELOG.md` lives in `packages/meeko/`).
 */
export function rewriteHref(href: string, from: string): string {
	if (/^(?:#|mailto:)/.test(href)) return href
	// A link to the site itself, as the JSDoc of the package writes its guides: a link inside the site.
	if (href.startsWith(`${siteOrigin}/docs/`) || href === `${siteOrigin}/docs`) return href.slice(siteOrigin.length)
	let path: string
	if (href.startsWith(blobPrefix) || href.startsWith(treePrefix)) {
		path = href.slice(href.startsWith(blobPrefix) ? blobPrefix.length : treePrefix.length)
	} else if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith('//') || href.startsWith('/')) {
		return href
	} else {
		// From where the file read really is: a translation's links are relative to `docs/en/`.
		path = posix.normalize(posix.join(posix.dirname(effectiveFile(from)), href))
		if (path.startsWith('../')) return href
	}
	const hashAt = path.indexOf('#')
	const hash = hashAt < 0 ? '' : path.slice(hashAt)
	// `file` is a path from the repository root, as GitHub URLs and resolved relative links are.
	const linked = decodeUriSafely(hashAt < 0 ? path : path.slice(0, hashAt)).replace(/\/$/, '')
	// A link to a translation (`docs/en/api.md`) is a link to the page of its original.
	const file = originalFile(linked) ?? linked
	const page = pageOfSource(sitePath(file)) ?? referencePage(file)
	if (page) return `${page}${hash}`
	const moved = movedPackage.exec(linked)
	// GitHub redirects the `blob` address of a folder to its `tree`.
	if (moved) return `https://github.com/meekojs/${moved[1]}${moved[2] ? `/blob/main/${moved[2]}` : ''}${hash}`
	const absolute = join(repositoryRoot(), ...linked.split('/'))
	const folder = existsSync(absolute) && statSync(absolute).isDirectory()
	return `${repositoryUrl}/${folder ? 'tree' : 'blob'}/main/${linked}${hash}`
}

/** Shortens text to about `limit` characters, at a word boundary. */
function summary(text: string, limit = 160): string {
	const clean = text.replace(/\s+/g, ' ').trim()
	if (clean.length <= limit) return clean
	const cut = clean.slice(0, limit)
	return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:.]$/, '')}…`
}

/** Escapes text for HTML content and attribute values. */
export function escapeHtml(text: string): string {
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

/**
 * The verdict of a code block of the reference: ```` ```ts good ```` is the correct way and
 * ```` ```ts bad ```` the mistake it corrects (see packages/docs-content/src/agent/guides/reference-pages.md).
 */
export type CodeVerdict = 'good' | 'bad'

/** Label and stroke icon of each verdict, in the code block header. */
const verdicts: Readonly<Record<CodeVerdict, { readonly label: 'bad' | 'good'; readonly icon: string }>> = {
	good: { label: 'good', icon: '<path d="m3.5 8.5 3 3 6-7" />' },
	bad: { label: 'bad', icon: '<path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />' },
}

/**
 * A highlighted `<pre>` under the header of every code block: its language and a copy button and,
 * in the reference, whether it is the correct or the incorrect way.
 */
export function codeBlockHtml(label: string, pre: TrustedHtml, verdict?: CodeVerdict): TrustedHtml {
	const text = messages()
	const name = escapeHtml(label)
	const mark = verdict ? `<span class="code-verdict"><svg viewBox="0 0 16 16" aria-hidden="true">${verdicts[verdict].icon}</svg>${text[verdicts[verdict].label]}</span>` : ''
	const attribute = verdict ? ` data-verdict="${verdict}"` : ''
	return trustHtml(`<div class="code-block" data-lang="${name}"${attribute}><div class="code-head" data-pagefind-ignore>${mark}<span class="code-lang">${name}</span><button type="button" class="code-copy" data-copy>${text.copy}</button></div>${pre}</div>\n`)
}

/** The verdict word of a fence's info string, after the language: ```` ```ts bad ````. */
function fenceVerdict(info: string): CodeVerdict | undefined {
	const words = info.trim().split(/\s+/).slice(1)
	return words.includes('bad') ? 'bad' : words.includes('good') ? 'good' : undefined
}

/** Callouts in the GitHub syntax (`> [!NOTE]`) and their label. */
const callouts: Readonly<Record<string, { readonly label: 'caution' | 'important' | 'note' | 'tip' | 'warning'; readonly icon: string }>> = {
	NOTE: { label: 'note', icon: '<circle cx="8" cy="8" r="6" /><path d="M8 7.25v3.5M8 5.1v.01" />' },
	TIP: { label: 'tip', icon: '<path d="M6 12.5h4M6.6 14.5h2.8M8 1.75a4.25 4.25 0 0 0-2.5 7.7c.4.3.6.7.6 1.15v.4h3.8v-.4c0-.45.2-.85.6-1.15A4.25 4.25 0 0 0 8 1.75Z" />' },
	IMPORTANT: { label: 'important', icon: '<path d="M2.5 3.5h11v7.5H8l-3 2.5V11H2.5Z" /><path d="M8 5.5v2.5M8 9.6v.01" />' },
	WARNING: { label: 'warning', icon: '<path d="M8 2.25 14.25 13H1.75Z" /><path d="M8 6.5v2.75M8 11.1v.01" />' },
	CAUTION: { label: 'caution', icon: '<path d="M5.4 1.75h5.2l3.65 3.65v5.2l-3.65 3.65H5.4l-3.65-3.65V5.4Z" /><path d="M8 5v3.5M8 10.85v.01" />' },
}

/**
 * Turns each blockquote that starts with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or
 * `[!CAUTION]` into a callout: a `<div class="callout">` with its label, as GitHub shows them.
 */
function calloutRule(md: MarkdownIt): void {
	md.core.ruler.push('meeko_callouts', (state) => {
		const tokens = state.tokens
		for (let index = 0; index < tokens.length; index++) {
			const open = tokens[index]!
			const inline = tokens[index + 2]
			if (open.type !== 'blockquote_open' || tokens[index + 1]?.type !== 'paragraph_open' || inline?.type !== 'inline') continue
			const marker = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*/.exec(inline.content)
			if (!marker) continue
			const kind = marker[1]!
			const callout = callouts[kind]!
			// The marker is the start of the first text token, maybe followed by a line break.
			inline.content = inline.content.slice(marker[0].length).replace(/^\n/, '')
			const children = inline.children ?? []
			const first = children[0]
			if (first?.type === 'text') first.content = first.content.replace(/^\[!\w+\][ \t]*/, '')
			while (children.length && (children[0]!.type === 'softbreak' || (children[0]!.type === 'text' && children[0]!.content === ''))) children.shift()
			let depth = 0
			for (let close = index; close < tokens.length; close++) {
				const token = tokens[close]!
				if (token.type === 'blockquote_open') depth++
				else if (token.type === 'blockquote_close' && --depth === 0) {
					token.tag = 'div'
					break
				}
			}
			open.tag = 'div'
			open.attrSet('class', `callout callout-${kind.toLowerCase()}`)
			open.attrSet('role', 'note')
			const title = new state.Token(trustedHtml, '', 0)
			title.content = `<p class="callout-title"><svg viewBox="0 0 16 16" aria-hidden="true">${callout.icon}</svg>${messages()[callout.label]}</p>\n`
			tokens.splice(index + 1, 0, title)
			// An empty first paragraph (the marker alone on its line) is dropped.
			if (!inline.content.trim() && !children.length) tokens.splice(index + 2, 3)
		}
	})
}

/**
 * The Markdown renderer of the site: GitHub-compatible heading ids with anchors, tables in a
 * scrolling wrapper and code blocks highlighted with Shiki, under a header with a copy button.
 * `html` keeps the raw HTML of a document that the HTML policy allows ({@link parseDocument}); JSDoc
 * fragments escape it all, because their prose names tags and generics such as `Signal<T>` without
 * backticks. Links and images only lead to the URLs the policy allows ({@link isAllowedUrl}).
 *
 * Its output is trusted HTML (`trustHtml`) because of that policy, not because of where the text
 * comes from: the documents are revisions of the database, which people and agents write. Shiki
 * escapes the code it highlights, and the render escapes the text it writes into its own markup.
 */
function markdown(html = true): Promise<MarkdownIt> {
	// Per render: the highlighter of each one uses the grammar of its working tree.
	return sourceCache(`markdown:renderer:${html}`, async () => {
		const highlight = await createHighlight()
		const md = markdownIt({ html, linkify: false, typographer: false })
		md.validateLink = isAllowedUrl
		md.renderer.rules[trustedHtml] = (tokens, index) => tokens[index]!.content
		md.renderer.rules.fence = (tokens, index) => {
			const token = tokens[index]!
			const code = token.content.replace(/\n$/, '')
			const { lang, label } = blockLanguage(token.info, code)
			return codeBlockHtml(label, highlight(code, lang), fenceVerdict(token.info))
		}
		calloutRule(md)
		md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n'
		md.renderer.rules.table_close = () => '</table></div>\n'
		md.renderer.rules.heading_close = (tokens, index, options, _env, self) => {
			const open = tokens[index - 2]
			const id = open?.attrGet('id')
			const anchor = id && open?.tag !== 'h1' ? `<a class="heading-anchor" href="#${md.utils.escapeHtml(encodeURIComponent(id))}" aria-label="${messages().headingAnchor}" data-pagefind-ignore>#</a>` : ''
			return anchor + self.renderToken(tokens, index, options)
		}
		return md
	})
}

/** Options of {@link renderSource}. */
export interface RenderOptions {
	/**
	 * The page of an inline code span, such as `/docs/reference/signal` for `` `signal()` ``. The
	 * first span of each `##` section that names a page links to it; headings and links keep theirs.
	 */
	readonly codeLinks?: (code: string) => string | undefined
}

/** Links the inline code of `token` that `codeLinks` knows, once per page and section. */
function linkCode(token: Token, codeLinks: NonNullable<RenderOptions['codeLinks']>, linked: Set<string>): void {
	let depth = 0
	for (const child of token.children ?? []) {
		if (child.type === 'link_open') depth++
		else if (child.type === 'link_close') depth--
		else if (child.type === 'code_inline' && depth === 0) {
			const href = codeLinks(child.content)
			if (!href || linked.has(href)) continue
			linked.add(href)
			child.type = trustedHtml
			child.content = `<a href="${escapeHtml(href)}"><code>${escapeHtml(child.content)}</code></a>`
		}
	}
}

/** Renders a document of the repository by its path from the root, such as `docs/api.md`. */
export async function renderSource(source: string, transform: (text: string) => string = (text) => text, options: RenderOptions = {}): Promise<RenderedDoc> {
	return renderMarkdown(transform(readRepositoryFile(source)), source, options)
}

/**
 * Renders Markdown of the repository that has already been read, such as the body of a page of
 * the reference without its frontmatter; `source` is its path, for relative links and editing.
 */
export async function renderMarkdown(text: string, source: string, options: RenderOptions = {}): Promise<RenderedDoc> {
	const md = await markdown()
	const { tokens } = parseDocument(md, text)
	const slugger = new GithubSlugger()
	const toc: TocEntry[] = []
	let title = ''
	let description = ''
	let linked = new Set<string>()
	for (const [index, token] of tokens.entries()) {
		if (token.type === 'heading_open') {
			const content = inlineText(tokens[index + 1])
			const id = slugger.slug(content)
			token.attrSet('id', id)
			if (token.tag === 'h1' && !title) title = content
			if (token.tag === 'h2' || token.tag === 'h3') toc.push({ id, text: content, level: Number(token.tag.slice(1)) })
			if (token.tag === 'h2') linked = new Set()
		} else if (token.type === 'paragraph_open' && !description) {
			description = summary(inlineText(tokens[index + 1]))
		} else if (token.type === 'inline') {
			for (const child of token.children ?? []) {
				if (child.type !== 'link_open') continue
				const href = child.attrGet('href')
				if (typeof href === 'string' && href) {
					let rewritten = rewriteHref(href, source)
					const hashAt = rewritten.indexOf('#')
					if (hashAt > 0 && currentSourceContext()?.locale === 'en') {
						const target = publishedCatalog().find((entry) => entry.href === rewritten.slice(0, hashAt))
						if (target) {
							const anchor = await localizedAnchor(target.source, decodeUriSafely(rewritten.slice(hashAt + 1), decodeURIComponent))
							rewritten = rewritten.slice(0, hashAt) + (anchor ? `#${anchor}` : '')
						}
					}
					child.attrSet('href', rewritten)
				}
			}
			if (options.codeLinks && tokens[index - 1]?.type !== 'heading_open') linkCode(token, options.codeLinks, linked)
		}
	}
	const html = trustHtml(md.renderer.render(tokens, md.options, {}))
	return { title: title || source, description, html, toc, source, editUrl: githubUrl(source, 'edit') }
}

/** Text of every heading of a document by its id, the same ids as {@link renderSource} writes. */
export function documentHeadings(source: string): Promise<ReadonlyMap<string, string>> {
	return sourceCache(`markdown:headings:${source}`, () => {
		// With the transform of its catalog entry: the sections it generates have ids too.
		const transform = catalog.find((entry) => entry.source === source)?.transform
		const text = readRepositoryFile(source)
		return textHeadings(transform ? transform(text) : text)
	})
}

/**
 * The anchor of the document `path` in the language of the render for `anchor`, an anchor of its
 * original: a page of the reference keeps `related: docs/framework.md#señales` as its original names
 * it, and the JSDoc links to the Spanish guides. The same anchor when the document read has it, or
 * else the heading at the same position of the translation as `anchor` has in the original, when
 * both have as many headings. `undefined` when neither exists.
 */
export async function localizedAnchor(path: string, anchor: string): Promise<string | undefined> {
	const headings = await documentHeadings(path)
	if (headings.has(anchor)) return anchor
	const context = currentSourceContext()
	if (!context || context.locale === 'es' || !context.translation(path)) return undefined
	const original = await sourceCache(`markdown:original-headings:${path}`, () => textHeadings(readOriginalFile(path)))
	const position = [...original.keys()].indexOf(anchor)
	return position < 0 || original.size !== headings.size ? undefined : [...headings.keys()][position]
}

/**
 * Text of every heading of a Markdown text by its id, in document order, as
 * {@link documentHeadings} finds them: the headings and the explicit `<a id="…">` anchors.
 */
export async function textHeadings(text: string): Promise<ReadonlyMap<string, string>> {
	const md = await markdown()
	const { tokens } = parseDocument(md, text)
	const slugger = new GithubSlugger()
	const found = new Map<string, string>()
	for (const [index, token] of tokens.entries()) {
		if (token.type === 'heading_open') {
			const content = inlineText(tokens[index + 1])
			found.set(slugger.slug(content), content)
		}
		// An explicit `<a id="…">` is an anchor too; its label is the start of the text it opens.
		const html = token.type === 'html_block' ? [token.content] : token.type === 'inline' ? (token.children ?? []).filter((child) => child.type === 'html_inline').map((child) => child.content) : []
		for (const fragment of html) {
			for (const match of fragment.matchAll(/<a\s[^>]*\bid="([^"]+)"/g)) {
				const label =
					token.type === 'inline'
						? inlineText(token)
								.trim()
								.split(/(?<=\.)\s/)[0]!
								.replace(/\.$/, '')
						: match[1]!
				if (!found.has(match[1]!)) found.set(match[1]!, label || match[1]!)
			}
		}
	}
	return found
}

/**
 * Renders Markdown written outside the documents, such as the JSDoc of an export, whose links are
 * relative to `source`. Raw HTML is escaped.
 */
export async function renderFragment(text: string, source: string): Promise<TrustedHtml> {
	const md = await markdown(false)
	const tokens = md.parse(text, {})
	for (const token of tokens) {
		if (token.type !== 'inline') continue
		for (const child of token.children ?? []) {
			if (child.type !== 'link_open') continue
			const href = child.attrGet('href')
			if (typeof href === 'string' && href) child.attrSet('href', rewriteHref(href, source))
		}
	}
	return trustHtml(md.renderer.render(tokens, md.options, {}))
}

/** One line of Markdown as inline HTML, without a paragraph, such as a summary in a list. */
export async function renderInline(text: string): Promise<TrustedHtml> {
	return trustHtml((await markdown(false)).renderInline(text))
}
