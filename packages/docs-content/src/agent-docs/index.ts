// What an agent reads of the published documentation: the pages of the active snapshot as Markdown
// and the guides for agents (the documents of kind `skill`). It loads neither the render nor the
// file system, so the server of the site can import it.
import type { Queryable } from '../db/pool'
import type { DocsLocale } from '../locale'

import { database } from '../db/pool'
import { publishedSkillDocuments } from '../db/skill-read'
import { activeSnapshotId, readPage } from '../db/snapshots'

export * from './markdown'

/** What separates the pages in `/llms-full.txt`: each one starts with its URL in a comment. */
const pageSeparator = '\n---\n\n<!-- '

/** The pages of the text of `/llms-full.txt`, as Markdown by their public path (`/en/docs/api`). */
export function splitLlmsFull(text: string): ReadonlyMap<string, string> {
	const pages = new Map<string, string>()
	for (const part of text.split(pageSeparator).slice(1)) {
		const end = part.indexOf(' -->\n')
		const url = end < 0 ? null : URL.parse(part.slice(0, end))
		if (url) pages.set(url.pathname, part.slice(end + 5).trim())
	}
	return pages
}

/**
 * Creates a reader of the pages of the active snapshot as Markdown, by public path. The text of a
 * language is several megabytes, so it is kept until another snapshot is active. The moderation is
 * not applied: the caller hides what the site hides.
 */
export function createMarkdownReader(db: () => Queryable = database): (locale: DocsLocale) => Promise<ReadonlyMap<string, string>> {
	const cache = new Map<DocsLocale, { readonly snapshot: number | null; readonly pages: Promise<ReadonlyMap<string, string>> }>()
	return async (locale) => {
		const snapshot = await activeSnapshotId(db())
		const cached = cache.get(locale)
		if (cached?.snapshot === snapshot) return cached.pages
		const pages = readPage<{ readonly text: string }>('/llms-full.txt', { locale, db: db() }).then((page) => splitLlmsFull(page?.text ?? ''))
		const entry = { snapshot, pages }
		cache.set(locale, entry)
		// A failed read is not an answer: the next call tries again.
		pages.catch(() => {
			if (cache.get(locale) === entry) cache.delete(locale)
		})
		return pages
	}
}

/** The guides for agents by name (`SKILL`, `forms`, `tooling`): the published skill documents. */
export async function readAgentGuides(db: Queryable = database()): Promise<ReadonlyMap<string, string>> {
	const documents = await publishedSkillDocuments(db)
	return new Map(documents.map(({ file, markdown }) => [file.slice(file.lastIndexOf('/') + 1, -'.md'.length), markdown]))
}
