// What the documentation still lacks or links wrong: the pending entries of the reference, the
// exports that no page of the reference names, the written pages that break the rules of the
// reference, and the internal links and anchors of the guides and the written pages that lead
// nowhere. The documents come from the database ({@link renderDocuments}) and the code from the
// working tree; it renders no page, and the dashboard runs it in a child process, as the render,
// because the API model compiles the package with TypeScript.
import type { Token } from 'markdown-it'

import GithubSlugger from 'github-slugger'
import markdownIt from 'markdown-it'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { TranslationCodeProblem } from './content/code-blocks'
import type { ReferenceProblem } from './content/reference-check'
import type { Queryable } from './db/pool'
import type { SourceOverlay } from './sources/overlay'

import { apiIndex, apiKinds, apiPage, apiSlugSet } from './content/api'
import { apiGroups, exportsHref, referenceHref } from './content/api-groups'
import { pendingGuides, publishedCatalog } from './content/catalog'
import { translationCodeProblems } from './content/code-blocks'
import { documentHeadings, rewriteHref } from './content/markdown'
import { pageSections, pendingEntries, writtenPages } from './content/reference'
import { referenceProblems } from './content/reference-check'
import { taxonomy, taxonomyPath } from './content/reference-taxonomy'
import { createSourceContext, currentOverlay, isDocument, readRepositoryFile, repositoryPath, repositoryRoot, repositoryUrl, sourceFileExists, withSourceContext } from './content/repository'
import { database } from './db/pool'
import { renderDocuments } from './db/revisions'

/** An entry of the taxonomy of the reference whose written page does not exist yet. */
export interface PendingReference {
	readonly group: string
	readonly groupTitle: string
	readonly name: string
	/** Its first symbol id, such as `@meekojs/meeko/framework#useForm`. */
	readonly symbol: string
	/** Where the site links meanwhile: the generated page or the fallback. */
	readonly href: string
}

/** An export of `@meekojs/meeko` that neither the taxonomy nor a written page names. */
export interface UndocumentedExport {
	/** Its symbol id, such as `@meekojs/meeko/server#defineRpc`. */
	readonly id: string
	readonly specifier: string
	readonly name: string
	readonly kind: string
	/** Plural label of its kind, such as «Funciones». */
	readonly kindLabel: string
	/** Its generated page. */
	readonly href: string
	readonly deprecated: boolean
}

/**
 * Why {@link BrokenLink} leads nowhere: `anchor` is not in the page, `file` does not exist in the
 * repository, and `page` is not a page of the site, or is a document that GitHub does not have
 * because it lives on the site.
 */
export type BrokenLinkReason = 'anchor' | 'file' | 'page'

/** An internal link of a guide or a written page of the reference that leads nowhere. */
export interface BrokenLink {
	/** The Markdown file that has it, from the repository root. */
	readonly file: string
	/** Its line in that file, from 1, or `null` when it comes from the frontmatter or the taxonomy. */
	readonly line: number | null
	/** The link as written. */
	readonly href: string
	/** Where the site sends it. */
	readonly target: string
	readonly reason: BrokenLinkReason
}

/** A guide of the catalog without a document: the site leaves it out until it is created. */
export interface PendingGuide {
	/** Its Markdown file from the repository root: what `createDocument` takes. */
	readonly file: string
	readonly href: string
	readonly label: string
	readonly section: string
}

/** What {@link documentationHealth} reports. */
export interface DocumentationHealth {
	readonly checkedAt: string
	/** The guides that the catalog declares and the database does not have yet, in reading order. */
	readonly pendingGuides: readonly PendingGuide[]
	readonly pendingReferences: readonly PendingReference[]
	readonly undocumentedExports: readonly UndocumentedExport[]
	/** What the written pages of the reference do against its rules, checked by {@link referenceProblems}. */
	readonly referenceProblems: readonly ReferenceProblem[]
	/** The English translations whose code blocks differ from their original's: code is not translated. */
	readonly translationCodeProblems: readonly TranslationCodeProblem[]
	readonly brokenLinks: readonly BrokenLink[]
	/** How much it read: documents and internal links checked. */
	readonly checked: { readonly guides: number; readonly references: number; readonly links: number }
}

/** A link of a document, with its line from 1. */
export interface DocumentLink {
	readonly href: string
	readonly line: number | null
}

const parser = markdownIt({ html: true, linkify: false, typographer: false })

/** The links of a Markdown text, outside code, with their line. */
export function markdownLinks(text: string): DocumentLink[] {
	const links: DocumentLink[] = []
	const visit = (tokens: readonly Token[], line: number | null) => {
		for (const token of tokens) {
			const at = token.map ? token.map[0] + 1 : line
			if (token.type === 'link_open') {
				const href = token.attrGet('href')
				if (href) links.push({ href: String(href), line: at })
			}
			if (token.children) visit(token.children, at)
		}
	}
	visit(parser.parse(text, {}), null)
	return links
}

/** The anchor ids that the generated sections of a written page add, such as `tipo`. */
function generatedAnchors(): ReadonlySet<string> {
	const slugger = new GithubSlugger()
	return new Set(pageSections.flatMap((section) => section.titles.map((title) => slugger.slug(title))))
}

/** Where the internal links of the site can lead. */
export interface LinkTargets {
	/** The guides by their URL, with their Markdown file. */
	readonly guides: ReadonlyMap<string, string>
	/** Slugs under `/docs/reference/`: generated pages and written ones. */
	readonly references: ReadonlySet<string>
	/** Anchor ids of a guide's file. */
	readonly anchors: (file: string) => Promise<ReadonlySet<string>>
	/** Whether a file exists, by its path from the root: a document of the context, or a file of the repository. */
	readonly fileExists: (file: string) => boolean
	/**
	 * Whether `file` is a document of the documentation: it lives on the site, so a GitHub link to
	 * it leads nowhere. Without it, every file that exists is a valid target.
	 */
	readonly isSiteDocument?: (file: string) => boolean
	/**
	 * Anchor ids of a page of the reference by its URL path: the index (`/docs/reference`), every
	 * export (`/docs/reference/exports`) or one symbol (`/docs/reference/signal`). `undefined` when
	 * they are unknown, and then a fragment of that page is not checked.
	 */
	readonly referenceAnchors?: (path: string) => Promise<ReadonlySet<string> | undefined>
}

/**
 * The {@link LinkTargets} of the current source context: its documents, and the code of the working
 * tree. Call it inside {@link withSourceContext}, or no document exists.
 */
export async function repositoryLinkTargets(): Promise<LinkTargets> {
	const references = new Set(await apiSlugSet())
	const pages = writtenPages()
	for (const page of pages) references.add(page.slug)
	const root = repositoryRoot()
	const anchors = async (file: string) => new Set((await documentHeadings(file)).keys())
	const generated = generatedAnchors()
	const known = new Map<string, Promise<ReadonlySet<string> | undefined>>()
	// The ids that the reference's routes render (apps/meeko/app/pages/docs/reference/*.meeko).
	const referenceAnchors = async (path: string): Promise<ReadonlySet<string> | undefined> => {
		if (path === referenceHref) return new Set([...taxonomy().map((group) => group.anchor), 'todos-los-exports', ...apiGroups().map((group) => group.id)])
		if (path === exportsHref) return new Set(['api-filter', ...(await apiIndex()).map((group) => group.id)])
		const slug = path.slice(referenceHref.length + 1)
		const written = pages.find((page) => page.slug === slug)
		if (written) return new Set([...(await anchors(written.file)), ...generated])
		return (await apiPage(slug))?.toc.map((entry) => entry.id).reduce((set, id) => set.add(id), new Set<string>())
	}
	return {
		guides: new Map(publishedCatalog().map((entry) => [entry.href, entry.source])),
		references,
		anchors,
		// A document is the context's; the other files of `docs/` (releasing, deploy…) are the repository's.
		fileExists: (file) => sourceFileExists(file) || existsSync(join(root, ...file.split('/'))),
		isSiteDocument: (file) => isDocument(file) && sourceFileExists(file),
		referenceAnchors: (path) => {
			let found = known.get(path)
			if (!found) known.set(path, (found = referenceAnchors(path)))
			return found
		},
	}
}

const blob = `${repositoryUrl}/blob/main/`
const tree = `${repositoryUrl}/tree/main/`

/**
 * Why a link of `file` leads nowhere, or `null` when it does or is not internal. `ownAnchors` are
 * the anchors of `file` itself, for `#…` links.
 */
export async function checkLink(href: string, file: string, ownAnchors: ReadonlySet<string>, targets: LinkTargets): Promise<{ readonly target: string; readonly reason: BrokenLinkReason } | null> {
	const target = rewriteHref(href, file)
	const hashAt = target.indexOf('#')
	const beforeHash = hashAt < 0 ? target : target.slice(0, hashAt)
	// The query string never names a page or an anchor: `/docs/guia?modo=x#uso` is `/docs/guia#uso`.
	const searchAt = beforeHash.indexOf('?')
	const path = searchAt < 0 ? beforeHash : beforeHash.slice(0, searchAt)
	const anchor = hashAt < 0 ? '' : safeDecode(target.slice(hashAt + 1))
	if (path === '') return anchor && !ownAnchors.has(anchor) ? { target, reason: 'anchor' } : null
	if (target.startsWith(blob) || target.startsWith(tree)) {
		const repositoryFile = safeDecode(path.slice((target.startsWith(blob) ? blob : tree).length)).replace(/\/$/, '')
		if (targets.isSiteDocument?.(repositoryFile)) return { target, reason: 'page' }
		return targets.fileExists(repositoryFile) ? null : { target, reason: 'file' }
	}
	if (!path.startsWith('/')) return null
	const guide = targets.guides.get(path)
	if (guide) return anchor && !(await targets.anchors(guide)).has(anchor) ? { target, reason: 'anchor' } : null
	if (path === '/' || path === '/docs') return null
	const reference = path === referenceHref || path === exportsHref || (path.startsWith(`${referenceHref}/`) && targets.references.has(path.slice(referenceHref.length + 1)))
	if (reference) {
		if (!anchor || !targets.referenceAnchors) return null
		const ids = await targets.referenceAnchors(path)
		return ids && !ids.has(anchor) ? { target, reason: 'anchor' } : null
	}
	return path.startsWith('/docs') ? { target, reason: 'page' } : null
}

function safeDecode(text: string): string {
	try {
		return decodeURIComponent(text)
	} catch {
		return text
	}
}

/**
 * The broken links of one document: its Markdown `text`, read from `file`. `firstLine` is the line
 * of the file where `text` starts, such as the body of a written page after its frontmatter.
 */
export async function documentBrokenLinks(text: string, file: string, ownAnchors: ReadonlySet<string>, targets: LinkTargets, firstLine = 1): Promise<BrokenLink[]> {
	const broken: BrokenLink[] = []
	for (const link of markdownLinks(text)) {
		const found = await checkLink(link.href, file, ownAnchors, targets)
		if (found) broken.push({ file: repositoryPath(file), line: link.line === null ? null : link.line + firstLine - 1, href: link.href, ...found })
	}
	return broken
}

/** Pending entries of the taxonomy, in its order. */
export async function pendingReferences(): Promise<PendingReference[]> {
	return (await pendingEntries()).map(({ group, groupTitle, name, symbols, href }) => ({ group, groupTitle, name, symbol: symbols[0]!, href }))
}

/** Exports of the package that neither the taxonomy nor the frontmatter of a written page names. */
export async function undocumentedExports(): Promise<UndocumentedExport[]> {
	const named = new Set<string>()
	for (const group of taxonomy()) for (const entry of group.entries) for (const id of entry.symbols) named.add(id)
	for (const page of writtenPages()) for (const id of [...page.symbols, ...page.types]) named.add(id)
	const labels = new Map(apiKinds().map(({ kind, label }) => [kind as string, label]))
	const missing: UndocumentedExport[] = []
	for (const group of await apiIndex()) {
		if (group.specifier === null) continue
		for (const section of group.sections) {
			for (const item of section.items) {
				const id = `${group.specifier}#${item.name}`
				if (!named.has(id)) missing.push({ id, specifier: group.specifier, name: item.name, kind: item.kind, kindLabel: labels.get(item.kind) ?? item.kind, href: item.href, deprecated: item.deprecated })
			}
		}
	}
	return missing
}

/**
 * The fallback URLs of the taxonomy and the guide sections that written pages relate to, which the
 * site links from the sidebar and the «Relacionado» section: the checks of
 * `apps/meeko/tests/reference.test.mjs`, as a list instead of an assertion.
 */
export async function referenceTargetLinks(targets: LinkTargets): Promise<BrokenLink[]> {
	const broken: BrokenLink[] = []
	for (const group of taxonomy()) {
		for (const entry of group.entries) {
			if (!entry.fallback) continue
			const found = await checkLink(entry.fallback, taxonomyPath, new Set(), targets)
			if (found) broken.push({ file: taxonomyPath, line: null, href: entry.fallback, ...found })
		}
	}
	for (const page of writtenPages()) {
		for (const item of page.related) {
			const guide = /^([\w./-]+\.md)(?:#(.+))?$/.exec(item)
			if (!guide) continue
			const [, file, anchor] = guide
			if (!targets.fileExists(file!)) broken.push({ file: page.file, line: null, href: item, target: item, reason: 'file' })
			else if (anchor && !(await targets.anchors(file!)).has(anchor)) broken.push({ file: page.file, line: null, href: item, target: item, reason: 'anchor' })
		}
	}
	return broken
}

/** The first line of the body of a written page in its file: it follows the frontmatter. */
function bodyFirstLine(page: { readonly file: string; readonly body: string }): number {
	return readRepositoryFile(page.file).split('\n').length - page.body.split('\n').length + 1
}

/**
 * The broken links of every guide and written page of the current source context, and how many it
 * read. It is {@link documentationHealth} without the rest, for a caller that has its own context.
 * A pending guide ({@link pendingGuides}) has no page, so a link to it is broken.
 */
export async function contextBrokenLinks(): Promise<{ readonly brokenLinks: BrokenLink[]; readonly links: number }> {
	const targets = await repositoryLinkTargets()
	const brokenLinks: BrokenLink[] = []
	let links = 0
	for (const entry of publishedCatalog()) {
		const text = readRepositoryFile(entry.source)
		links += markdownLinks(text).length
		brokenLinks.push(...(await documentBrokenLinks(text, entry.source, await targets.anchors(entry.source), targets)))
	}
	const generated = generatedAnchors()
	for (const page of writtenPages()) {
		links += markdownLinks(page.body).length
		const own = new Set([...(await targets.anchors(page.file)), ...generated])
		brokenLinks.push(...(await documentBrokenLinks(page.body, page.file, own, targets, bodyFirstLine(page))))
	}
	brokenLinks.push(...(await referenceTargetLinks(targets)))
	return { brokenLinks, links }
}

/**
 * Everything {@link DocumentationHealth} reports for `documents`, the text of every document of the
 * site by file ({@link renderDocuments}): the code comes from the working tree.
 */
export function documentationHealthOf(documents: SourceOverlay): Promise<DocumentationHealth> {
	// One source context for the whole check: the API model and the pages are derived once.
	return withSourceContext(createSourceContext(documents), checkHealth)
}

/**
 * Everything {@link DocumentationHealth} reports for the documents that the site renders now: the
 * published revision of each source of `db`, or its base text.
 */
export async function documentationHealth(db: Queryable = database()): Promise<DocumentationHealth> {
	return documentationHealthOf((await renderDocuments(db)).documents)
}

/** `items` without the ones whose key an earlier one already has: each problem is listed once. */
function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
	const seen = new Set<string>()
	return items.filter((item) => seen.size !== seen.add(key(item)).size)
}

async function checkHealth(): Promise<DocumentationHealth> {
	const { brokenLinks, links } = await contextBrokenLinks()
	return {
		checkedAt: new Date().toISOString(),
		pendingGuides: pendingGuides().map((entry) => ({ file: entry.source, href: entry.href, label: entry.label, section: entry.section })),
		pendingReferences: await pendingReferences(),
		undocumentedExports: await undocumentedExports(),
		referenceProblems: uniqueBy(await referenceProblems(), ({ file, message }) => `${file}:${message}`),
		translationCodeProblems: translationCodeProblems(currentOverlay()),
		brokenLinks: uniqueBy(brokenLinks, ({ file, line, href }) => `${file}:${line ?? 0}:${href}`),
		checked: { guides: publishedCatalog().length, references: writtenPages().length, links },
	}
}
