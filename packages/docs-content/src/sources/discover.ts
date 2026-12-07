import type { DocsLocale } from '../locale'

import { catalog, catalogLabel } from '../content/catalog'
import { parseFrontmatter } from '../content/reference'
import { gitFileExists, isDocument, readGitFile, repositoryPath } from '../content/repository'
import { parseNavigation } from './navigation'

/** A public web of the documentation. */
export type DocsSite = 'i18n' | 'site' | 'ui'

/**
 * What a source is: a guide or a reference page of `site` (Markdown), a `.meeko` page, or a file of
 * the agent skill (`skill`: Markdown of the database that the site never shows, see `./skill`).
 */
export type SourceKind = 'guide' | 'page' | 'reference' | 'skill'

/** A page of a site as the repository has it, before it is stored in `docs_sources`. The documents of `docs/` are not the repository's but the database's, so they are never one. */
export interface SourceEntry {
	readonly site: DocsSite
	/** Its URL path in its site, such as `/docs/framework` or `/installation`. */
	readonly path: string
	readonly kind: SourceKind
	readonly title: string
	/** Its Markdown file from the repository root, or `null` for a `.meeko` page. */
	readonly file: string | null
	/** The Markdown of Git, or `null` for a `.meeko` page. */
	readonly markdown: string | null
	/** Its language: Spanish (the original) by default. */
	readonly locale?: DocsLocale
	/**
	 * For a translation, the `source-hash` of its frontmatter: the hash of the Spanish original it
	 * was made from, or `null` when it does not declare one. Absent for an original.
	 */
	readonly sourceHash?: string | null
}

/** The navigation modules of the sites made of `.meeko` pages. */
export const navigationFiles: Readonly<Record<Exclude<DocsSite, 'site'>, string>> = {
	ui: 'apps/ui/app/utils/navigation.ts',
	i18n: 'apps/i18n/app/utils/navigation.ts',
}

/** Text of the first `#` heading outside code blocks, without inline markup. */
export function firstHeading(markdown: string): string | undefined {
	let fence: string | undefined
	for (const line of markdown.split('\n')) {
		const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)
		if (marker) {
			if (!fence) fence = marker[1]![0]!.repeat(marker[1]!.length)
			else if (marker[1]!.startsWith(fence)) fence = undefined
			continue
		}
		if (fence) continue
		const heading = /^ {0,3}#[ \t]+(.+?)[ \t#]*$/.exec(line)
		if (heading) return heading[1]!.replace(/[`*_]/g, '').trim()
	}
	return undefined
}

/** The title of a written reference page: its frontmatter `title`, or `fallback` (its slug) without one. */
export function referenceTitle(markdown: string, file: string, fallback: string): string {
	const title = parseFrontmatter(markdown, file).data.get('title')
	return typeof title === 'string' && title ? title : fallback
}

/**
 * The title of the translation of `original` whose text (without its `source-hash`) is `text`: the
 * first heading of a guide or the `title` of a reference page, else the original's.
 */
export function translationTitle(original: Pick<SourceEntry, 'kind' | 'path' | 'title'>, text: string, file: string, locale: DocsLocale): string {
	if (original.kind === 'reference') return referenceTitle(text, file, original.title)
	const entry = catalog.find((candidate) => candidate.href === original.path)
	return firstHeading(entry?.transform ? entry.transform(text) : text) ?? (entry ? catalogLabel(entry, locale) : original.title)
}

/**
 * The guides of the site whose original is a file of the repository outside `docs/`, such as the
 * changelog of the package: the rest of the guides are documents of the database. The English
 * translation of one of them is a document too, so it is not imported either.
 */
export function guideSources(): SourceEntry[] {
	return catalog
		.filter((entry) => !isDocument(repositoryPath(entry.source)))
		.map((entry) => {
			const markdown = readGitFile(entry.source)
			const shown = entry.transform ? entry.transform(markdown) : markdown
			return { site: 'site', path: entry.href, kind: 'guide', title: firstHeading(shown) ?? entry.label, file: repositoryPath(entry.source), markdown }
		})
}

/** The `.meeko` pages of `apps/ui` or `apps/i18n`, from their navigation. */
export async function pageSources(site: Exclude<DocsSite, 'site'>): Promise<SourceEntry[]> {
	const file = navigationFiles[site]
	if (!gitFileExists(file)) throw new Error(`${file} does not exist`)
	const pages = await parseNavigation(readGitFile(file), file)
	return pages.map((page) => ({ site, path: page.href, kind: 'page', title: page.label, file: null, markdown: null }))
}

/**
 * Every public page of the three sites that the repository owns: the guides of `site` whose
 * Markdown is outside `docs/` (the changelog) with it, and the pages of `ui` and `i18n` without
 * it. The guides, the reference and the translations of `docs/` are documents of the database and
 * never come from here. Published revisions are ignored.
 */
export async function collectRepositorySources(sites: readonly DocsSite[] = ['site', 'ui', 'i18n']): Promise<SourceEntry[]> {
	const sources: SourceEntry[] = []
	if (sites.includes('site')) sources.push(...guideSources())
	if (sites.includes('ui')) sources.push(...(await pageSources('ui')))
	if (sites.includes('i18n')) sources.push(...(await pageSources('i18n')))
	const seen = new Set<string>()
	for (const source of sources) {
		const key = `${source.site}:${source.locale ?? 'es'}:${source.path}`
		if (seen.has(key)) throw new Error(`Two sources for ${source.site} ${source.locale ?? 'es'} ${source.path}`)
		seen.add(key)
	}
	return sources
}
