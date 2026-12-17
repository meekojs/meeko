// Markdown as an agent reads it through MCP: one section or a bounded part at a time, because some
// pages of the documentation (the changelog, the API) are hundreds of kilobytes. Pure functions.

/** A heading of a document. `offset` is where its line starts. */
export interface MarkdownHeading {
	readonly level: number
	readonly text: string
	readonly offset: number
}

/** A part of a document, with what is needed to ask for the rest. */
export interface MarkdownPart {
	readonly text: string
	/** Where the next part starts, or `null` when this one reaches the end. */
	readonly nextOffset: number | null
	readonly length: number
}

/** A section of a document that matches a search. */
export interface SectionMatch {
	readonly heading: string
	readonly excerpt: string
	/** The words of the search its heading has and, below one, the share that its text has: the best matches have more. */
	readonly rank: number
}

/** Characters of a part at most: around 6 000 tokens, below the output limit of the MCP clients. */
export const maxPartLength = 24_000
const excerptLength = 240

/** The headings of a document, without the `#` lines inside its fenced code blocks. */
export function markdownHeadings(markdown: string): MarkdownHeading[] {
	const headings: MarkdownHeading[] = []
	let fence: string | null = null
	let offset = 0
	for (const line of markdown.split('\n')) {
		const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
		if (marker) {
			if (fence === null) fence = marker[1]!
			// A fence closes with the same character, at least as many times and nothing after it.
			else if (marker[1]!.startsWith(fence) && !marker[2]!.trim()) fence = null
		} else if (fence === null) {
			const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
			if (heading) headings.push({ level: heading[1]!.length, text: heading[2]!, offset })
		}
		offset += line.length + 1
	}
	return headings
}

/** A heading as it is compared: without code marks, case or repeated spaces. */
const headingKey = (text: string): string => text.replace(/[`*]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** The entry of a list that starts with the code `name` (compared as {@link headingKey} writes it), as each component in the catalog of `@meekojs/ui`. */
export function listEntry(markdown: string, name: string): string | null {
	return markdown.split('\n').find((line) => headingKey(/^- `([^`]+)`/.exec(line)?.[1] ?? '') === name) ?? null
}

/**
 * The text of a section with its subsections, by its heading: the one with that text or, if there is
 * none, the entry of a list with that name or the first heading that contains it. `null` when
 * nothing matches.
 */
export function markdownSection(markdown: string, heading: string): string | null {
	const headings = markdownHeadings(markdown)
	const key = headingKey(heading.replace(/^#+\s*/, ''))
	if (!key) return null
	const exact = headings.findIndex((item) => headingKey(item.text) === key)
	const entry = exact < 0 ? listEntry(markdown, key) : null
	if (entry) return entry
	const index = exact >= 0 ? exact : headings.findIndex((item) => headingKey(item.text).includes(key))
	const found = headings[index]
	if (!found) return null
	const next = headings.slice(index + 1).find((item) => item.level <= found.level)
	return markdown.slice(found.offset, next?.offset).trimEnd()
}

/** The part of `text` that starts at `offset`, cut at the end of a line when it has one. */
export function markdownPart(text: string, offset = 0, limit = maxPartLength): MarkdownPart {
	const end = offset + limit
	if (end >= text.length) return { text: text.slice(offset), nextOffset: null, length: text.length }
	const lineEnd = text.lastIndexOf('\n', end - 1) + 1
	const cut = lineEnd > offset ? lineEnd : end
	return { text: text.slice(offset, cut), nextOffset: cut, length: text.length }
}

/**
 * The sections of a document whose own text contains every word of `query` (or, with `some`, one at
 * least), those that name more of them in their heading first.
 */
export function searchSections(markdown: string, query: string, limit: number, words: 'all' | 'some' = 'all'): SectionMatch[] {
	const terms = query
		.toLowerCase()
		.split(/\s+/)
		.filter((word) => word && (words === 'all' || word.length > 3))
	if (!terms.length) return []
	const headings = markdownHeadings(markdown)
	const matches: SectionMatch[] = []
	for (const [index, heading] of headings.entries()) {
		const text = markdown.slice(heading.offset, headings[index + 1]?.offset)
		const lower = text.toLowerCase()
		const found = terms.filter((word) => lower.includes(word))
		if (!found.length || (words === 'all' && found.length < terms.length)) continue
		const title = heading.text.toLowerCase()
		const start = Math.max(0, lower.indexOf(found[0]!, title.length) - excerptLength / 4)
		const excerpt = text
			.slice(start, start + excerptLength)
			.replace(/\s+/g, ' ')
			.trim()
		matches.push({ heading: heading.text, excerpt, rank: terms.filter((word) => title.includes(word)).length + found.length / (terms.length + 1) })
	}
	return matches.sort((a, b) => b.rank - a.rank).slice(0, limit)
}
