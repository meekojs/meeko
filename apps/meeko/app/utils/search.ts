import type { UICommand } from '@meekojs/ui/runtime'

interface SearchRow {
	readonly url: string
	readonly title: string
	readonly excerpt: string
	readonly sections: readonly { url: string; title: string; excerpt: string }[]
}

export interface SearchOptions {
	readonly locale: 'en' | 'es'
	/** The names of the two groups of the results. */
	readonly groups: { readonly guides: string; readonly reference: string }
	readonly signal?: AbortSignal
	/** How many pages, each with its sections. */
	readonly limit?: number
}

/** What goes before the word found, so that the one line of a result shows it. */
const LEAD = 24

/** Keeps positions in the original text while comparing words without accents. */
function foldedText(value: string): { text: string; positions: number[] } {
	let text = ''
	const positions: number[] = []
	for (let index = 0; index < value.length;) {
		const character = String.fromCodePoint(value.codePointAt(index)!)
		const folded = character.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
		text += folded
		for (let offset = 0; offset < folded.length; offset++) positions.push(index)
		index += character.length
	}
	return { text, positions }
}

/**
 * The excerpt of the server from just before the first word of the query: it starts long before it, and a result
 * only has one line.
 */
function excerptFrom(value: string, query: string): string {
	const needle = foldedText(query.trim().split(/\s+/)[0] ?? '').text
	const folded = foldedText(value)
	const found = needle ? folded.text.indexOf(needle) : -1
	if (found < 0) return value
	const at = folded.positions[found]!
	if (at <= LEAD) return value
	// From a whole word.
	const space = value.indexOf(' ', at - LEAD)
	return `…${value.slice(space >= 0 && space < at ? space + 1 : at)}`
}

const isReference = (url: string): boolean => /^(?:\/en)?\/docs\/reference(?:[/#?]|$)/.test(url)

/**
 * Searches the documentation of `locale`: each page, followed by those of its sections that name the query.
 * The result URLs of English carry `/en`.
 */
export async function searchDocs(query: string, { groups, limit = 8, locale, signal }: SearchOptions): Promise<UICommand[]> {
	const params = new URLSearchParams({ q: query.trim() })
	if (locale === 'en') params.set('locale', 'en')
	const response = await fetch(`/api/docs/search?${params}`, signal ? { signal } : {})
	if (!response.ok) throw new Error(`Documentation search failed (${response.status})`)
	const rows = (await response.json()) as SearchRow[]
	return rows.slice(0, limit).flatMap((row) => {
		const group = isReference(row.url) ? groups.reference : groups.guides
		// The title of the server is that of the document: «signal · Referencia de Meeko · Meeko». The group says the rest.
		const title = row.title.split(' · ')[0]!
		return [
			{ label: title, description: excerptFrom(row.excerpt, query), group, href: row.url },
			// The excerpt of a section is its title, which the label already says.
			...row.sections.map((section) => ({ label: `${title} › ${section.title}`, group, href: section.url })),
		]
	})
}
