import type { Token } from 'markdown-it'

import markdownIt from 'markdown-it'

// The raw HTML of a document is untrusted: the database stores revisions that people and agents
// write. Only an allowlist of elements and attributes is kept, and each kept tag is written again
// from the values read and checked here, never copied. Anything else shows as text: nothing is
// repaired, and no comment reaches the page.

/** What a value of an attribute may hold. */
type AttributeKind = 'boolean' | 'id' | 'text' | 'url'

/** An element of the allowlist. */
interface ElementRule {
	readonly attributes: ReadonlyMap<string, AttributeKind>
	/** A block element: only in an HTML block, as a paragraph would close around it. */
	readonly block: boolean
	/** A void element, such as `<br>`: no content and no closing tag. */
	readonly void: boolean
}

function element(attributes: Readonly<Record<string, AttributeKind>> = {}, kind?: 'block' | 'void'): ElementRule {
	return { attributes: new Map(Object.entries(attributes)), block: kind === 'block', void: kind === 'void' }
}

/**
 * The elements a document may write as HTML, with their attributes. None of them parses its
 * content in a special way (`<svg>`, `<math>`, `<template>`, `<textarea>`, `<noscript>`…), loads
 * or runs anything, or closes the elements around it.
 */
const elements: ReadonlyMap<string, ElementRule> = new Map([
	['a', element({ href: 'url', id: 'id', title: 'text' })],
	['abbr', element({ title: 'text' })],
	['b', element()],
	['br', element({}, 'void')],
	['code', element()],
	['del', element()],
	['details', element({ open: 'boolean' }, 'block')],
	['em', element()],
	['i', element()],
	['ins', element()],
	['kbd', element()],
	['mark', element()],
	['s', element()],
	['samp', element()],
	['small', element()],
	['strong', element()],
	['sub', element()],
	['summary', element({}, 'block')],
	['sup', element()],
	['var', element()],
	['wbr', element({}, 'void')],
])

/** The schemes a URL may have; a URL without one is relative, such as `../api.md` or `#uso`. */
const allowedSchemes: ReadonlySet<string> = new Set(['http', 'https', 'mailto'])

/** An `id`: letters, digits, `-` and `_`, as the ids of the headings. */
const idValue = /^[\p{L}\p{M}\p{N}_-]+$/u

/** The comments that a page of the reference uses as markers, kept when they are a whole block. */
const markerComment = /^<!--meeko:[a-z]+-->$/

// The syntax of markdown-it (CommonMark) for an opening and a closing tag.
const openTag = /<([A-Za-z][A-Za-z0-9-]*)((?:\s+[A-Za-z_:][A-Za-z0-9:._-]*(?:\s*=\s*(?:[^"'=<>`\x00-\x20]+|'[^']*'|"[^"]*"))?)*)\s*(\/?)>/y
const closeTag = /<\/([A-Za-z][A-Za-z0-9-]*)\s*>/y
const attribute = /\s+([A-Za-z_:][A-Za-z0-9:._-]*)(?:\s*=\s*(?:([^"'=<>`\x00-\x20]+)|'([^']*)'|"([^"]*)"))?/g
/** `<!-->` and `<!--->`, which a browser reads as empty comments. */
const emptyComment = /<!---?>/y
/** The end of a comment, as a browser finds it. */
const commentClose = /--!?>/g
/** A `<` that starts no tag, up to where it would end: what the author is told. */
const stray = /<[^<>\n]*>?/y

const { utils } = markdownIt()

/** Decodes the character references of an attribute value; a backslash is not an escape in HTML. */
function decodeEntities(value: string): string {
	return utils.unescapeAll(value.replaceAll('\\', '\\\\'))
}

/**
 * Whether a link may point at `url`: an `http`, `https` or `mailto` URL, or one without a scheme
 * (a path, a query or an anchor). `url` is the value the browser reads, with its character
 * references already decoded. Browsers ignore tabs and line breaks inside a scheme and spaces and
 * control characters around it, so the scheme is read without any of them: `java\tscript:`,
 * ` javascript:` and `JaVaScRiPt:` are `javascript:`, which is refused. A URL that starts with two
 * slashes or backslashes in any mix (`//host`, `/\host`, `\\host`) is not relative: the browser
 * reads it as another host, so it is refused too.
 */
export function isAllowedUrl(url: string): boolean {
	const read = url.replace(/[\x00-\x20\x7f]/g, '')
	if (/^[\\/]{2}/.test(read)) return false
	const scheme = /^([^/?#]*?):/.exec(read)
	return !scheme || allowedSchemes.has(scheme[1]!.toLowerCase())
}

/** What the policy did with a fragment of raw HTML that the page does not show as written. */
export interface HtmlPolicyChange {
	/** `escaped`: the page shows it as text; `removed`: a comment, left out. */
	readonly action: 'escaped' | 'removed'
	/** The fragment as the document writes it. */
	readonly html: string
	readonly reason: string
	/** Its line in the Markdown, from 1, when the tokens know it. */
	readonly line: number | null
}

/** What {@link applyHtmlPolicy} returns. */
export interface HtmlPolicyResult {
	/** The HTML to render for each `html_block` and `html_inline` token. */
	readonly html: ReadonlyMap<Token, string>
	/** Each fragment escaped or removed, in document order. */
	readonly changes: readonly HtmlPolicyChange[]
}

/** A tag of the document. */
interface TagPart {
	readonly kind: 'tag'
	readonly source: string
	readonly line: number | null
	readonly name: string
	readonly closing: boolean
	readonly void: boolean
	/** The tag written again from its checked values, until the policy escapes it. */
	readonly html: string
	/** Why it is escaped; `undefined` while it is kept. */
	rejected: string | undefined
}

type Part = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'comment'; readonly source: string; readonly line: number | null; readonly kept: boolean } | { readonly kind: 'stray'; readonly source: string; readonly line: number | null } | TagPart

/** The attributes of an allowed tag, written again, or why they are not allowed. */
function writeAttributes(name: string, source: string, rule: ElementRule): { readonly html: string } | { readonly reason: string } {
	const seen = new Set<string>()
	let html = ''
	for (const [, written, unquoted, single, double] of source.matchAll(attribute)) {
		const key = written!.toLowerCase()
		const kind = rule.attributes.get(key)
		if (!kind) return { reason: `<${name}> does not allow the attribute ${key}` }
		if (seen.has(key)) return { reason: `the attribute ${key} is repeated` }
		seen.add(key)
		const raw = unquoted ?? single ?? double
		const value = raw === undefined ? '' : decodeEntities(raw)
		if (kind === 'boolean') {
			if (value !== '' && value.toLowerCase() !== key) return { reason: `${key} takes no value` }
			html += ` ${key}`
			continue
		}
		if (kind === 'url' && (!value.trim() || !isAllowedUrl(value))) return { reason: `${key} must be an http, https or mailto URL, or a relative one` }
		if (kind === 'id' && !idValue.test(value)) return { reason: `${key} may only have letters, digits, - and _` }
		html += ` ${key}="${utils.escapeHtml(value)}"`
	}
	return { html }
}

/** A tag of the document, with what the allowlist says of it. */
function tagPart(source: string, line: number | null, name: string, closing: boolean, attributes: string, selfClosing: boolean, block: boolean): TagPart {
	const rule = elements.get(name)
	const part = (html: string, rejected?: string): TagPart => ({ kind: 'tag', source, line, name, closing, void: rule?.void ?? false, html, rejected })
	// A capitalized name is a component or a type parameter in the prose, such as `<MeekoLink>` or `Signal<T>`.
	if (name !== name.toLowerCase()) return part('', 'a component or type name, not HTML')
	if (!rule) return part('', `<${name}> is not allowed`)
	if (rule.block && !block) return part('', `<${name}> is a block and goes on lines of its own`)
	if (closing) return rule.void ? part('', `<${name}> has no closing tag`) : part(`</${name}>`)
	if (selfClosing && !rule.void) return part('', `<${name}> needs its closing tag`)
	const written = writeAttributes(name, attributes, rule)
	return 'reason' in written ? part('', written.reason) : part(`<${name}${written.html}>`)
}

/** The end of the comment that starts at `start`, or `-1` when nothing ends it. */
function commentEnd(content: string, start: number): number {
	emptyComment.lastIndex = start
	if (emptyComment.test(content)) return emptyComment.lastIndex
	commentClose.lastIndex = start + 4
	const close = commentClose.exec(content)
	return close ? close.index + close[0].length : -1
}

/** The parts of the HTML of one token, from its line `line`. */
function scan(content: string, block: boolean, line: number | null): Part[] {
	const parts: Part[] = []
	let at = 0
	let current = line
	// Where a search for the end of a comment found none: no later comment ends either, so a text
	// full of `<!--` is read once, not once per `<!--`.
	let endless = content.length + 1
	const advance = (to: number): void => {
		if (current !== null) for (let index = content.indexOf('\n', at); index >= 0 && index < to; index = content.indexOf('\n', index + 1)) current++
		at = to
	}
	while (at < content.length) {
		const start = content.indexOf('<', at)
		if (start < 0) break
		if (start > at) parts.push({ kind: 'text', text: content.slice(at, start) })
		advance(start)
		let match: RegExpExecArray | null
		openTag.lastIndex = closeTag.lastIndex = start
		const end = content.startsWith('<!--', start) && start < endless ? commentEnd(content, start) : -1
		if (end >= 0) {
			const source = content.slice(start, end)
			parts.push({ kind: 'comment', source, line: current, kept: block && markerComment.test(source) && content.trim() === source })
			advance(end)
			continue
		}
		if (content.startsWith('<!--', start)) endless = Math.min(endless, start)
		if ((match = openTag.exec(content))) parts.push(tagPart(match[0], current, match[1]!, false, match[2]!, match[3] === '/', block))
		else if ((match = closeTag.exec(content))) parts.push(tagPart(match[0], current, match[1]!, true, '', false, block))
		else {
			stray.lastIndex = start
			parts.push({ kind: 'stray', source: stray.exec(content)![0], line: current })
			advance(start + 1)
			continue
		}
		advance(start + match[0].length)
	}
	if (at < content.length) parts.push({ kind: 'text', text: content.slice(at) })
	return parts
}

/** The raw tags open in a container of the document: an element of Markdown or an inline token. */
interface Frame {
	/** The tag of the Markdown element, such as `a` for a link; `null` for an inline token. */
	readonly tag: string | null
	readonly open: TagPart[]
}

/**
 * The HTML policy of the documents, a pure function of the tokens of markdown-it: the HTML that
 * each `html_block` and `html_inline` token renders, and what it escaped or removed.
 *
 * A tag is kept only when its element and each of its attributes are in the allowlist, its URLs
 * have an allowed scheme once their character references are decoded, and it opens and closes in
 * the same container of the Markdown (a block, a paragraph, a link…), properly nested: raw HTML
 * cannot close or wrap anything it did not open. A kept tag is written again from the values read,
 * never copied. Every other tag, and every `<` that starts no tag, shows as text; a comment is
 * removed, except a marker of the reference ({@link markerComment}) alone in its block.
 */
export function applyHtmlPolicy(tokens: readonly Token[]): HtmlPolicyResult {
	const scanned: Array<{ readonly token: Token; readonly parts: readonly Part[] }> = []
	const frames: Frame[] = [{ tag: null, open: [] }]
	// The raw `<a>` that is open and kept: there is at most one, as a link inside a link is escaped.
	let openLink: TagPart | undefined
	const reject = (part: TagPart, reason: string): void => {
		part.rejected ??= reason
		if (part === openLink) openLink = undefined
	}
	const close = (): void => {
		for (const part of frames.pop()!.open) reject(part, `<${part.name}> is not closed in the same block or paragraph`)
	}
	const visit = (token: Token, block: boolean, line: number | null): void => {
		const parts = scan(token.content, block, line)
		scanned.push({ token, parts })
		for (const part of parts) {
			if (part.kind !== 'tag' || part.rejected || part.void) continue
			const frame = frames.at(-1)!
			if (!part.closing) {
				if (part.name === 'a') {
					if (openLink || frames.some((candidate) => candidate.tag === 'a')) reject(part, 'a link inside a link')
					else openLink = part
				}
				frame.open.push(part)
				continue
			}
			const opener = frame.open.at(-1)
			if (opener?.name !== part.name) {
				reject(part, `no <${part.name}> open in the same block or paragraph`)
				continue
			}
			frame.open.pop()
			if (opener.rejected) reject(part, `its <${part.name}> is escaped`)
			else if (opener === openLink) openLink = undefined
		}
	}
	for (const token of tokens) {
		if (token.nesting === 1) frames.push({ tag: token.tag, open: [] })
		else if (token.nesting === -1) close()
		else if (token.type === 'html_block') visit(token, true, token.map ? token.map[0] + 1 : null)
		else if (token.type === 'inline') {
			let line = token.map ? token.map[0] + 1 : null
			frames.push({ tag: null, open: [] })
			for (const child of token.children ?? []) {
				if (child.nesting === 1) {
					// A link of Markdown inside a raw `<a>` would close it.
					if (child.tag === 'a' && openLink) reject(openLink, 'a link inside a link')
					frames.push({ tag: child.tag, open: [] })
				} else if (child.nesting === -1) close()
				else if (child.type === 'html_inline') visit(child, false, line)
				else if (line !== null && (child.type === 'softbreak' || child.type === 'hardbreak')) line++
			}
			close()
		}
	}
	while (frames.length) close()

	const html = new Map<Token, string>()
	const changes: HtmlPolicyChange[] = []
	for (const { token, parts } of scanned) {
		let out = ''
		for (const part of parts) {
			if (part.kind === 'text') out += part.text
			else if (part.kind === 'comment') {
				if (part.kept) out += part.source
				else changes.push({ action: 'removed', html: part.source, reason: 'an HTML comment', line: part.line })
			} else if (part.kind === 'stray') {
				out += '&lt;'
				// A `<` before a space or a digit is prose, such as `a < b`.
				if (/^<[A-Za-z/!?]/.test(part.source)) changes.push({ action: 'escaped', html: part.source, reason: 'not a complete HTML tag', line: part.line })
			} else if (part.rejected) {
				out += utils.escapeHtml(part.source)
				changes.push({ action: 'escaped', html: part.source, reason: part.rejected, line: part.line })
			} else out += part.html
		}
		// A block that held only a removed comment leaves no blank line behind.
		html.set(token, token.type === 'html_block' && !out.trim() ? '' : out)
	}
	return { html, changes }
}
