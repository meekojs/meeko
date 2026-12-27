// The publication gate of the maintainer agent: what a proposed text must pass before the site
// shows it. Everything the agent writes goes through here, and what fails is kept as a draft with
// the reason, never published. The checks are the ones of the dashboard (the render, the HTML
// policy, the frontmatter) plus the ones that only an unattended writer needs: a size guard and a
// limit of replaced lines, so a proposal cannot empty or rewrite a page, no link to a site the page
// did not link to, no heading that another page links to removed, the freshness of a translation,
// and a text that did not change under the agent while it worked. A run publishes a bounded number
// of documents. A file of the agent skill is not a page of the site, so it skips the render and
// answers to the rules of the skill instead (`skill-check.ts`), and it is never published
// unattended: coding agents of other projects follow it, so a person reviews every edit, except the
// ones that only add a little and that a person asked to publish (`skill-addition.ts`).
import type { Token } from 'markdown-it'

import markdownIt from 'markdown-it'

import type { HtmlPolicyChange } from '../content/html-policy'
import type { CreationContext } from '../db/documents'
import type { Database, Queryable } from '../db/pool'
import type { RevisionRecord } from '../db/revisions'
import type { SourceRecord } from '../db/sources'
import type { BrokenLink } from '../health'
import type { PreviewIssue } from '../preview'
import type { SourceOverlay } from '../sources/overlay'

import { referenceHref } from '../content/api-groups'
import { pageOfSource } from '../content/catalog'
import { addedCodeBlockProblems, codeBlockProblems } from '../content/code-blocks'
import { readCoreVersion, readDefinedDiagnosticCodes } from '../content/core-code'
import { originalFile, readTranslation, translationsFolder } from '../content/i18n'
import { rawHtmlChanges } from '../content/markdown'
import { parseFrontmatter, writtenPages } from '../content/reference'
import { noCheckMarker } from '../content/reference-check'
import { createSourceContext, repositoryRoot, repositoryUrl, siteOrigin, withSourceContext } from '../content/repository'
import { saveDocumentDraft } from '../db/document-drafts'
import { createDocument, creationContext, DocumentError, planDocument } from '../db/documents'
import { archiveRevision, assertPublishable, createRevision, listRevisions, maxRevisionLength, publishRevision, RevisionError, updateDraft } from '../db/revisions'
import { skillDocuments } from '../db/skill'
import { listSources } from '../db/sources'
import { translationDetail } from '../db/translations'
import { diffLines } from '../diff'
import { contextBrokenLinks } from '../health'
import { renderSourcePreview } from '../preview'
import { contentHash, normalizeSourcePath, normalizeText } from '../sources/overlay'
import { isInSkillFolder, isSkillFile, skillRelativeFile } from '../sources/skill'
import { skillReviewNeed } from './skill-addition'
import { lostDiagnosticCodes, skillProblems } from './skill-check'
import { compactTables } from './tables'

/** A text the agent proposes for a document. */
export interface Proposal {
	/** The document's file from the repository root, such as `docs/api.md`, `docs/en/api.md`, `docs/reference/composables/useform.md` or `plugins/meeko/skills/meeko/references/forms.md`. */
	readonly file: string
	/** The whole new text of the document. */
	readonly markdown: string
	/** Why, in a line or two: it becomes the note of the revision. */
	readonly note: string
	/**
	 * {@link contentHash} of the text the proposal was built from, as the run loaded it; none for a new
	 * document. When the document has another text now, a person changed it while the agent worked.
	 */
	readonly baseHash?: string
}

/**
 * What the gate did with a proposal:
 *
 * - `published`: a revision of the agent, now the published text of its document.
 * - `created`: a new document of the database (the site shows it from the next snapshot).
 * - `draft`: the text waits, with the reason: as a draft revision of its document, or on its own when
 *   the document does not exist yet (`docs_document_drafts`).
 * - `rejected`: nothing was stored.
 * - `unchanged`: the proposal is the text the site already shows.
 */
export type ProposalAction = 'created' | 'draft' | 'published' | 'rejected' | 'unchanged'

/** The result of a proposal. */
export interface ProposalOutcome {
	readonly file: string
	readonly action: ProposalAction
	/** What stopped it, one short sentence each; empty for `published`, `created` and `unchanged`. */
	readonly problems: readonly string[]
	readonly revisionId?: number
	readonly sourceId?: number
	readonly note: string
	/** For a `draft`, whether the next run takes it up again instead of leaving it to a person. */
	readonly resumes?: boolean
}

/** What {@link checkProposals} decided about a proposal. */
export interface GateCheck {
	/** The normalized file, or the one given when it cannot be normalized. */
	readonly file: string
	/** Why it must not be published; empty when it passes. */
	readonly problems: readonly string[]
	/** `true` for a document of the database that exists; `false` for one to create or one that is not allowed. */
	readonly existing: boolean
	/** A document that does not exist but may be created: with problems, its text is kept as a draft. */
	readonly creatable?: boolean
	/** The proposal is the text the site already shows: nothing to store. */
	readonly unchanged?: boolean
	/** {@link contentHash} of the text an existing document had when it was checked: it is published only over that text. */
	readonly baseHash?: string
	/** For a file of the skill, why this edit always waits for a person; none when it only adds a little ({@link skillReviewNeed}). */
	readonly review?: string
}

/** The most proposals a run may make: the rest are not even checked. */
export const maxProposalsPerRun = 25

/** The share of the current length that a new text must keep: a smaller one looks like a page that was emptied. */
export const minKeptRatio = 0.6

/** The share of the lines of an existing document that an edit may replace unattended: more is a rewrite, which a person reviews. */
export const maxChangedLineRatio = 0.4

/** Documents that one run publishes or creates without review at most; the passing ones after them wait as drafts. */
export const maxAutoPublishedPerRun = 8

/** Why a file of the skill that passes every check is still kept as a draft. */
export const skillReviewReason = "A skill file needs a person's review before it is published"

/** Why this edit of the skill is kept as a draft: {@link skillReviewReason}, with what makes it need the review when the check knows it. */
const skillReview = ({ review }: GateCheck): string => (review === undefined ? skillReviewReason : `${skillReviewReason}: ${review}`)

/** Why a passing proposal after the first {@link maxAutoPublishedPerRun} is kept as a draft. */
export const overPublishLimitReason = 'Over the number of documents a run publishes without review'

/** Why a proposal made on a text that changed during the run is kept as a draft. */
export const changedWhileWorkingReason = 'The document changed while the agent was working; its edit was made on an older text'

/** Why a proposal that a run could not take to the gate, because it failed or was interrupted, is kept as a draft. */
export const unfinishedReason = 'The run ended before its checks; the next one continues it'

/** Frontmatter keys of a reference page that an unattended edit never changes: they decide where the page is and what it documents. */
const guardedKeys = ['title', 'group', 'symbols', 'since'] as const

/** The longest note of a revision (its column holds 2000 characters), with room for the reasons. */
const maxNoteLength = 2000

/** The longest piece of HTML quoted in a problem. */
const maxQuoteLength = 80

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/**
 * An unexpected error as the model and the notes see it: only its kind. Its message may name a
 * connection, a query or a local path.
 */
export const internalError = (error: unknown): string => `internal error (${error instanceof Error ? error.name : 'unknown'})`

/** `text` without the absolute path of the repository root, which tells the model nothing it needs. */
function withoutRoot(text: string, root: string): string {
	return root ? text.replaceAll(root, '.') : text
}

/** The message of an error the package means to show ({@link DocumentError}), without local paths; {@link internalError} for any other. */
function publicMessage(error: unknown, root: string): string {
	return error instanceof DocumentError || error instanceof RevisionError ? withoutRoot(error.message, root) : internalError(error)
}

/** `text` cut to `limit` characters, with an ellipsis. */
function clip(text: string, limit: number): string {
	return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`
}

/** The frontmatter `keys` of a reference page as comparable text, or `null` when it has none that parses. */
function guardedFrontmatter(markdown: string, file: string): Record<string, string> | null {
	try {
		const { data } = parseFrontmatter(markdown, file)
		return Object.fromEntries(guardedKeys.map((key) => [key, JSON.stringify(data.get(key) ?? null)]))
	} catch {
		return null
	}
}

/** The items of `proposed` that `current` does not already have, counting repeats: what a text adds. */
function added<T>(proposed: readonly T[], current: readonly T[], key: (item: T) => string): T[] {
	const counts = new Map<string, number>()
	for (const item of current) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1)
	return proposed.filter((item) => {
		const left = counts.get(key(item)) ?? 0
		if (left > 0) counts.set(key(item), left - 1)
		return left === 0
	})
}

const htmlKey = (change: HtmlPolicyChange): string => `${change.action}\0${change.reason}\0${change.html}`

/** The problems that the render of `markdown` adds to the ones `current` already has, or none when the page is as good as before. */
async function previewProblems(input: { readonly file: string; readonly kind: 'guide' | 'reference'; readonly markdown: string; readonly current: string | null; readonly documents: SourceOverlay }): Promise<string[]> {
	const { file, kind, documents } = input
	try {
		const preview = await renderSourcePreview({ file, kind, markdown: input.markdown, documents })
		if (preview.complete && !preview.issues.length) return []
		// A page that was already broken is not blamed for what it had: only what the new text adds.
		const before: readonly PreviewIssue[] = input.current === null ? [] : (await renderSourcePreview({ file, kind, markdown: input.current, documents })).issues
		const problems = added(preview.issues, before, (issue) => `${issue.kind}\0${issue.message}`).map((issue) => `The ${issue.kind} check fails: ${issue.message}`)
		if (!preview.complete && !problems.length) problems.push('The page does not render completely')
		return problems
	} catch (error) {
		return [`The page cannot be rendered: ${internalError(error)}`]
	}
}

/**
 * The HTML that the policy would escape or remove from `markdown` and none of `present` already had:
 * its current text and, for a translation, its original, whose markers it must copy. A page of the
 * reference may add {@link noCheckMarker}, which its rules ask for and the site leaves out on purpose.
 */
async function htmlProblems(kind: 'guide' | 'reference', markdown: string, present: readonly string[]): Promise<string[]> {
	const changes = (await rawHtmlChanges(markdown)).filter((change) => kind !== 'reference' || change.html.trim() !== noCheckMarker)
	if (!changes.length) return []
	const before = (await Promise.all(present.map((text) => rawHtmlChanges(text)))).flat()
	return added(changes, before, htmlKey).map((change) => `The site would not show this HTML as written (${change.reason}${change.line === null ? '' : `, line ${change.line}`}): ${clip(change.html, maxQuoteLength)}`)
}

/** The share of the lines of `current` that `markdown` removes or replaces: 1 when the texts are too different to compare. */
function replacedLineShare(current: string, markdown: string): number {
	let diff
	try {
		diff = diffLines(current, markdown)
	} catch {
		return 1
	}
	const lines = diff.filter((line) => line.type !== 'add').length
	return lines ? diff.filter((line) => line.type === 'remove').length / lines : 0
}

/**
 * Only the content counts: both texts are compared with the alignment padding of their tables removed.
 * A text that shrinks or is mostly rewritten, or a reference page that changes what it is, is not an edit to publish unattended. */
export function guardProblems(file: string, kind: 'guide' | 'reference' | 'skill', proposed: string, stored: string): string[] {
	const problems: string[] = []
	// The alignment padding of the tables is not content: a document the agent compacted would otherwise look emptied.
	const markdown = compactTables(proposed)
	const current = compactTables(stored)
	if (markdown.length < current.length * minKeptRatio) problems.push(`The text keeps only ${Math.round((markdown.length / current.length) * 100)}% of the current length; at least ${minKeptRatio * 100}% is required`)
	const replaced = replacedLineShare(current, markdown)
	if (replaced > maxChangedLineRatio) problems.push(`The edit replaces ${Math.round(replaced * 100)}% of the lines of the document; more than ${maxChangedLineRatio * 100}% needs a person's review`)
	if (kind === 'reference') {
		const before = guardedFrontmatter(current, file)
		const after = guardedFrontmatter(markdown, file)
		if (before && after) for (const key of guardedKeys) if (before[key] !== after[key]) problems.push(`The frontmatter key "${key}" changed; a person must change it`)
	}
	return problems
}

const linkParser = markdownIt({ html: true, linkify: false, typographer: false })
// Every link counts, also one the render would drop: the gate judges what a text tries to add.
linkParser.validateLink = () => true

/** The host of the site, and the owner of the project on GitHub: links to them are the documentation's own. */
const ownHost = new URL(siteOrigin).hostname
const projectOwner = new URL(repositoryUrl).pathname.split('/')[1]!.toLowerCase()

/** A tag of raw HTML that leads somewhere, and its URL attribute. */
const rawTag = /<(a|img)\b[^>]*>/gi
const rawUrl = /\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi

/**
 * The host outside the site that a URL leads to, as a browser reads it: a relative URL resolves to
 * the site, `//host` and `/\host` to `host`. `null` for the site, the project on GitHub and what is
 * not a web address (`mailto:`, or a scheme the policy refuses anyway).
 */
function externalHost(url: string): string | null {
	let parsed: URL
	try {
		parsed = new URL(url.replace(/[\x00-\x20\x7f]/g, ''), siteOrigin)
	} catch {
		return null
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
	const host = parsed.hostname.toLowerCase()
	if (host === ownHost || (host === 'github.com' && parsed.pathname.split('/')[1]?.toLowerCase() === projectOwner)) return null
	return host
}

/** A link or an image of a text that leads outside the site. */
interface ExternalReference {
	readonly url: string
	readonly host: string
	readonly image: boolean
}

/** The links and images of a Markdown text that lead outside the site, raw `<a>` and `<img>` included, outside code. */
function externalReferences(markdown: string): ExternalReference[] {
	const found: ExternalReference[] = []
	const add = (url: string, image: boolean): void => {
		const host = externalHost(url)
		if (host !== null) found.push({ url, host, image })
	}
	const visit = (tokens: readonly Token[]): void => {
		for (const token of tokens) {
			if (token.type === 'link_open') add(String(token.attrGet('href') ?? ''), false)
			else if (token.type === 'image') add(String(token.attrGet('src') ?? ''), true)
			else if (token.type === 'html_inline' || token.type === 'html_block') {
				for (const [tag, name] of token.content.matchAll(rawTag)) {
					// A character reference is what the browser reads; a backslash is no escape in HTML.
					for (const [, double, single, bare] of tag.matchAll(rawUrl)) add(linkParser.utils.unescapeAll((double ?? single ?? bare ?? '').replaceAll('\\', '\\\\')), name!.toLowerCase() === 'img')
				}
			}
			if (token.children) visit(token.children)
		}
	}
	visit(linkParser.parse(markdown, {}))
	return found
}

/**
 * What `markdown` adds outside the site that the `present` texts (the document now, and the original
 * of a translation) do not have: a link to another host, or an image from outside the site. A link
 * can lead readers anywhere and an image loads in every visit, so neither is added unattended.
 */
function externalLinkProblems(markdown: string, present: readonly string[]): string[] {
	const known = present.flatMap(externalReferences)
	const hosts = new Set(known.map((reference) => reference.host))
	const images = new Set(known.filter((reference) => reference.image).map((reference) => reference.url))
	const problems = new Set<string>()
	for (const reference of externalReferences(markdown)) {
		if (reference.image && !images.has(reference.url)) problems.add(`Adds an image from outside the site: ${clip(reference.url, maxQuoteLength)}`)
		else if (!reference.image && !hosts.has(reference.host)) problems.add(`Adds a link to a new external site: ${reference.host}`)
	}
	return [...problems]
}

/** The URL paths and files that a link to `file` can name in the current source context: its page, its file and its GitHub URL, those of its original too. */
function linkAddresses(file: string): Set<string> {
	const original = originalFile(file) ?? file
	const addresses = new Set<string>()
	for (const path of new Set([file, original])) addresses.add(path).add(`${repositoryUrl}/blob/main/${path}`)
	const page = pageOfSource(original)
	if (page) addresses.add(page)
	const written = writtenPages().find((candidate) => candidate.file === original)
	if (written) addresses.add(`${referenceHref}/${written.slug}`)
	return addresses
}

/** The page or file a broken link leads to, without its anchor and query: `/docs/guia#uso` gives `/docs/guia`. */
function linkTarget(target: string): string {
	return target.split('#')[0]!.split('?')[0]!
}

/** The broken links of the documents of `documents`, and the addresses of `files` in the same context. */
function brokenLinksOf(documents: SourceOverlay, files: readonly string[]): Promise<{ readonly links: readonly BrokenLink[]; readonly addresses: ReadonlyMap<string, ReadonlySet<string>> }> {
	return withSourceContext(createSourceContext(documents), async () => ({ links: (await contextBrokenLinks()).brokenLinks, addresses: new Map(files.map((file) => [file, linkAddresses(file)])) }))
}

/**
 * Adds to each existing candidate the links of other pages that its new text breaks: the broken links
 * of the whole documentation with the `passing` proposals applied that it did not have before, whose
 * target is the candidate. One pass before and one after, whatever the number of proposals.
 */
async function addInboundLinkProblems(candidates: readonly Candidate[], passing: readonly Candidate[], documents: SourceOverlay): Promise<void> {
	const after = new Map(documents)
	for (const candidate of passing) after.set(candidate.file, candidate.markdown)
	let before: readonly BrokenLink[]
	let now: Awaited<ReturnType<typeof brokenLinksOf>>
	try {
		before = (await brokenLinksOf(documents, [])).links
		now = await brokenLinksOf(
			after,
			candidates.map((candidate) => candidate.file),
		)
	} catch (error) {
		for (const candidate of candidates) candidate.problems.push(`The links of the other pages to it cannot be checked: ${internalError(error)}`)
		return
	}
	// Lines move when the linking page is proposed too: a link is the same by its page, its text and its reason.
	const fresh = added(now.links, before, (link) => `${link.file}\0${link.href}\0${link.reason}`)
	for (const link of fresh) {
		const target = linkTarget(link.target)
		if (!target) continue
		for (const candidate of candidates) {
			const problem = `Breaks a link from ${link.file}: ${link.href}`
			if (candidate.file !== link.file && now.addresses.get(candidate.file)?.has(target) && !candidate.problems.includes(problem)) candidate.problems.push(problem)
		}
	}
}

/** What a translation must declare: the hash of the Spanish text that the database shows now. */
function translationProblems(file: string, markdown: string, documents: SourceOverlay): string[] {
	const original = originalFile(file)
	if (original === null || !file.startsWith(`${translationsFolder}/`)) return []
	const { sourceHash } = readTranslation(markdown)
	if (sourceHash === null) return ['A translation must declare the source-hash of its Spanish original']
	const text = documents.get(original)
	if (text === undefined) return [`The Spanish original ${original} is not in the database`]
	const expected = contentHash(text)
	return sourceHash === expected ? [] : [`The source-hash does not match the Spanish original ${original} that the database has now (${expected})`]
}

/**
 * What a translation changes in the code blocks of the Spanish original that the database shows now.
 * An edit of a translation answers only for what it adds ({@link addedCodeBlockProblems}), when the
 * original that its current text was made from is known.
 */
async function translationCodeProblems(db: Queryable, { file, markdown, current, sourceId }: Candidate, documents: SourceOverlay): Promise<string[]> {
	const original = originalFile(file)
	const text = original === null || !file.startsWith(`${translationsFolder}/`) ? undefined : documents.get(original)
	if (text === undefined) return []
	const problems = codeBlockProblems(text, markdown)
	if (!problems.length || current === null || sourceId === undefined) return problems
	const translatedFrom = (await translationDetail(db, sourceId))?.translatedFrom
	return translatedFrom ? addedCodeBlockProblems({ original: translatedFrom.markdown, translation: current }, { original: text, translation: markdown }) : problems
}

/** A proposal on its way through {@link checkProposals}. */
interface Candidate {
	readonly file: string
	readonly markdown: string
	readonly problems: string[]
	readonly kind: 'guide' | 'reference' | 'skill' | null
	readonly current: string | null
	/** {@link contentHash} of `current` for an existing document. */
	readonly baseHash?: string
	/** The source of an existing document. */
	readonly sourceId?: number
	existing: boolean
	/** A document to create whose text may be kept as a draft, also with problems. */
	readonly creatable?: boolean
	unchanged: boolean
}

/** What {@link checkProposals} may be told apart from the database. */
export interface GateOptions {
	/** The repository whose `packages/meeko` the skill rules read (its version and its diagnostic codes); {@link repositoryRoot} by default. */
	readonly root?: string
}

/**
 * Adds to the skill candidates the problems of the skill rules: each file declares the version of the
 * core package, `SKILL.md` keeps its frontmatter, and the skill as a whole, with every skill proposal
 * applied over `current`, still mentions each diagnostic code it mentioned. A file is blamed for the
 * codes it stopped mentioning only when the skill as a whole lost them. When the package cannot be
 * read nothing is verified, so every candidate gets that problem.
 */
function addSkillProblems(candidates: readonly Candidate[], current: SourceOverlay, root: string): void {
	let coreVersion: string
	let defined: Set<string>
	try {
		coreVersion = readCoreVersion(root)
		defined = readDefinedDiagnosticCodes(root)
	} catch (error) {
		for (const candidate of candidates) candidate.problems.push(`The skill rules cannot read packages/meeko: ${internalError(error)}`)
		return
	}
	const after = new Map(current)
	for (const candidate of candidates) after.set(candidate.file, candidate.markdown)
	const lost = new Set(lostDiagnosticCodes(defined, current.values(), after.values()))
	for (const candidate of candidates) {
		candidate.problems.push(...skillProblems({ file: skillRelativeFile(candidate.file)!, markdown: candidate.markdown, current: candidate.current, coreVersion }))
		const own = lostDiagnosticCodes(defined, [candidate.current ?? ''], [candidate.markdown]).filter((code) => lost.has(code))
		if (own.length) candidate.problems.push(`The skill would no longer mention the diagnostic codes ${own.join(', ')}, which packages/meeko/src defines; skill:check requires them`)
	}
}

/**
 * Checks every proposal against the documents of the database with the proposals applied over them,
 * so a link from one proposed page to another resolves. A proposal enters that context only when it
 * passes the checks that need no render (it exists or can be created, its size and frontmatter are
 * valid, it is not the same text), because a page the render cannot read would break the render of
 * every other. Writes nothing.
 *
 * A problem is a short sentence. A page that already had a broken link, HTML that the policy
 * escapes, a link to a site or, in a translation, code that is not its original's is not blamed
 * for it: only what the new text adds counts, so an unrelated improvement is not blocked. At most {@link maxProposalsPerRun} proposals are checked.
 * Last, the documents that pass are applied together, and a link of another page that they break
 * is a problem of the document it leads to.
 */
export async function checkProposals(db: Queryable, proposals: readonly Proposal[], options: GateOptions = {}): Promise<GateCheck[]> {
	const root = options.root ?? repositoryRoot()
	const context = await creationContext(db)
	const skill = await skillDocuments(db)
	const sources = await sourcesByFile(db)
	const seen = new Set<string>()
	const candidates: Candidate[] = []
	for (const [index, proposal] of proposals.entries()) candidates.push(await firstChecks({ db, context, skill, sources, seen, root }, proposal, index))

	// Every proposal that reached this point is part of the documents the others render against; a skill file is not one of them.
	const documents = new Map(context.documents)
	for (const candidate of candidates) if (!candidate.problems.length && !candidate.unchanged && candidate.kind !== 'skill') documents.set(candidate.file, candidate.markdown)

	const skillCandidates = candidates.filter((candidate) => candidate.kind === 'skill' && !candidate.unchanged)
	if (skillCandidates.length) addSkillProblems(skillCandidates, skill, root)

	for (const candidate of candidates) {
		if (candidate.unchanged || candidate.kind === null) continue
		const original = originalFile(candidate.file)
		const present = [candidate.current ?? '', ...(original === null ? [] : [documents.get(original) ?? ''])]
		candidate.problems.push(...externalLinkProblems(candidate.markdown, present))
		if (candidate.kind === 'skill') continue
		const clean = !candidate.problems.length
		candidate.problems.push(...translationProblems(candidate.file, candidate.markdown, documents), ...(await translationCodeProblems(db, candidate, documents)), ...(await htmlProblems(candidate.kind, candidate.markdown, present)))
		// A render of a text that is already refused would only repeat the same reason.
		if (clean && !candidate.problems.length) candidate.problems.push(...(await previewProblems({ file: candidate.file, kind: candidate.kind, markdown: candidate.markdown, current: candidate.current, documents })))
	}

	// Only an existing page has headings that other pages may link to.
	const passing = candidates.filter((candidate) => !candidate.problems.length && !candidate.unchanged && candidate.kind !== null && candidate.kind !== 'skill')
	const existing = passing.filter((candidate) => candidate.existing)
	if (existing.length) await addInboundLinkProblems(existing, passing, context.documents)
	return candidates.map(({ file, problems, kind, current, markdown, existing, creatable, unchanged, baseHash }) => {
		const review = kind === 'skill' && !unchanged ? skillReviewNeed(current ?? '', markdown) : null
		return { file, problems, existing, ...(creatable ? { creatable } : {}), ...(unchanged ? { unchanged } : {}), ...(baseHash === undefined ? {} : { baseHash }), ...(review === null ? {} : { review }) }
	})
}

/** The current sources of the site and of the skill, by file. */
async function sourcesByFile(db: Queryable): Promise<Map<string, SourceRecord>> {
	const sources = [...(await listSources(db, { site: 'site' })), ...(await listSources(db, { site: 'site', kind: 'skill' }))]
	return new Map(sources.flatMap((source) => (source.file === null ? [] : [[source.file, source] as const])))
}

/** What every proposal of one {@link checkProposals} is checked against. */
interface CheckState {
	readonly db: Queryable
	readonly context: CreationContext
	readonly skill: SourceOverlay
	readonly sources: ReadonlyMap<string, SourceRecord>
	/** The files proposed so far. */
	readonly seen: Set<string>
	/** The repository root, left out of every message. */
	readonly root: string
}

/** The checks of one proposal that need no render. */
async function firstChecks(state: CheckState, proposal: Proposal, index: number): Promise<Candidate> {
	const { db, context, skill, sources, seen, root } = state
	const markdown = normalizeText(proposal.markdown)
	let file: string
	try {
		file = normalizeSourcePath(proposal.file)
	} catch (error) {
		return { file: proposal.file, markdown, problems: [withoutRoot(messageOf(error), root)], kind: null, current: null, existing: false, unchanged: false }
	}
	const failed = (...problems: string[]): Candidate => ({ file, markdown, problems, kind: null, current: null, existing: false, unchanged: false })
	if (index >= maxProposalsPerRun) return failed('The proposal is over the limit of proposals of a run')
	if (seen.has(file)) return failed('Another proposal of the run already covers this file')
	seen.add(file)
	if (markdown.length > maxRevisionLength) return failed(`The text is longer than ${maxRevisionLength} characters`)

	const source = sources.get(file)
	if (!source) {
		if (isInSkillFolder(file)) return failed('A new file of the skill cannot be created by the agent: propose its content in finish for a person to add')
		try {
			const plan = await planDocument(db, { file, markdown }, context)
			return { file, markdown, problems: [], kind: plan.kind, current: null, existing: false, creatable: true, unchanged: false }
		} catch (error) {
			// `invalid` is about the text, which can be fixed; any other reason is about the file.
			return { ...failed(publicMessage(error, root)), creatable: error instanceof DocumentError && error.code === 'invalid' && markdown.trim() !== '' }
		}
	}
	if (source.origin !== 'database') return failed(`${file} is not owned by the database, so it is not edited here`)
	const kind: 'guide' | 'reference' | 'skill' = source.kind === 'skill' ? 'skill' : source.kind === 'reference' ? 'reference' : 'guide'
	const current = (kind === 'skill' ? skill : context.documents).get(file) ?? null
	const base = { file, markdown, problems: [] as string[], kind, current, sourceId: source.id, existing: true, ...(current === null ? {} : { baseHash: contentHash(current) }) }
	if (current !== null && normalizeText(current) === markdown) return { ...base, unchanged: true }
	if (base.baseHash !== undefined && proposal.baseHash !== undefined && proposal.baseHash !== base.baseHash) base.problems.push(changedWhileWorkingReason)
	if (!markdown.trim()) base.problems.push('The text is empty')
	try {
		assertPublishable({ kind, file }, markdown)
	} catch (error) {
		// The frontmatter of the proposed text, read by the package: its message is about that text.
		base.problems.push(withoutRoot(messageOf(error), root))
	}
	if (current !== null) base.problems.push(...guardProblems(file, kind, markdown, current))
	return { ...base, unchanged: false }
}

/** What separates the note of a proposal from the reasons its draft was not published. */
const reasonsHeading = 'Not published automatically:'

/** The note of a proposal without the reasons that {@link withReasons} added to the one of its draft. */
export function withoutReasons(note: string): string {
	const index = note.indexOf(reasonsHeading)
	return (index < 0 ? note : note.slice(0, index)).trim()
}

/** A note followed by the reasons the text was not published, within the length a note holds. */
function withReasons(note: string, problems: readonly string[]): string {
	const reasons = `${reasonsHeading}\n${problems.map((problem) => `- ${problem}`).join('\n')}`
	return clip(note.trim() ? `${note.trim()}\n\n${reasons}` : reasons, maxNoteLength)
}

/** The draft that `author`, an agent, left for a document, if it is still its own. */
async function ownDraft(db: Queryable, sourceId: number, author: string): Promise<RevisionRecord | undefined> {
	return (await listRevisions(db, sourceId, { status: 'draft' })).find((draft) => draft.authorKind === 'agent' && draft.author === author)
}

/**
 * Saves `markdown` as a draft of `author`: the draft that author left before is updated instead of
 * piling up another one, unless `newDraft`. A draft of another agent, or one that a person took over
 * (it is `human` now), is never touched. With `resumeHash`, the next run takes it up again.
 */
async function saveDraft(db: Database, sourceId: number, markdown: string, { author, newDraft = false }: Pick<ApplyOptions, 'author' | 'newDraft'>, note: string, resumeHash?: string): Promise<RevisionRecord> {
	const previous = newDraft ? undefined : await ownDraft(db, sourceId, author)
	const draft = { markdown, author, authorKind: 'agent', note, ...(resumeHash === undefined ? {} : { resumeHash }) } as const
	if (previous) {
		try {
			return await updateDraft(db, previous.id, draft)
		} catch (error) {
			// Published or archived meanwhile: it is not a draft any more, so a new one is written.
			if (!(error instanceof RevisionError) || (error.code !== 'not-draft' && error.code !== 'not-found')) throw error
		}
	}
	return createRevision(db, { sourceId, ...draft })
}

/** Options of {@link applyProposals}. */
export interface ApplyOptions {
	/** The author of the revisions. */
	readonly author: string
	/** Why every proposal waits for a person as a draft, also one that passes; by default, what passes is published. */
	readonly hold?: string
	/** A person asked for these edits: a file of the skill that only gains a little text ({@link GateCheck.review}) is published like any other. */
	readonly publishSkillAdditions?: boolean
	/** Writes a draft of its own for each proposal instead of updating the one the author left before. */
	readonly newDraft?: boolean
	/** The run was cut before the model finished: what does not pass is continued by the next one, not left to a person. */
	readonly unfinished?: boolean
	/** Called with each outcome once it is stored, so a caller keeps what was done before a later proposal fails. */
	readonly onOutcome?: (outcome: ProposalOutcome) => Promise<void> | void
	/** Once aborted, no other proposal is stored: its reason is thrown before the next one. */
	readonly signal?: AbortSignal
}

/**
 * Stores the proposals as their checks decided, in the same order. A proposal without problems is
 * published (an existing document) or created (a new one), except a file of the skill (unless
 * `publishSkillAdditions` lets it through) and every one
 * after the first {@link maxAutoPublishedPerRun}, which are kept as drafts. The new documents count
 * first: readers have nothing in their place. One with problems is kept as a draft of the agent with
 * the reasons, also when its document does not exist yet, and rejected only when its file may not be
 * written at all. A document is published only over the text it was checked against: one that a
 * person changed in between is kept as a draft. A proposal that fails to store, such as one that
 * finds the documentation being published, does not stop the others.
 *
 * The next run of the agent takes up again the drafts that need no person ({@link ProposalOutcome.resumes}):
 * every new document, what was over the limit or found the documentation being published and, after an
 * `unfinished` run, what did not pass. The others wait for a person.
 */
export async function applyProposals(db: Database, proposals: readonly Proposal[], checks: readonly GateCheck[], options: ApplyOptions): Promise<ProposalOutcome[]> {
	if (proposals.length !== checks.length) throw new TypeError('Every proposal needs its check')
	const ids = new Map([...(await sourcesByFile(db))].map(([file, source]) => [file, source.id] as const))
	const outcomes: ProposalOutcome[] = []
	let published = 0
	let pendingNew = checks.filter((check) => !check.existing && !check.problems.length).length
	for (const [index, proposal] of proposals.entries()) {
		options.signal?.throwIfAborted()
		const check = checks[index]!
		if (!check.existing && !check.problems.length) pendingNew--
		const outcome = await applyOne(db, proposal, check, ids, options, published + (check.existing ? pendingNew : 0) >= maxAutoPublishedPerRun)
		if (outcome.action === 'published' || outcome.action === 'created') published++
		outcomes.push(outcome)
		await options.onOutcome?.(outcome)
	}
	return outcomes
}

/** Stores one proposal; `overLimit` when the run leaves no room to publish it. */
async function applyOne(db: Database, proposal: Proposal, check: GateCheck, ids: ReadonlyMap<string, number>, options: ApplyOptions, overLimit: boolean): Promise<ProposalOutcome> {
	const { file } = check
	const markdown = normalizeText(proposal.markdown)
	const outcome = (action: ProposalAction, details: Partial<Pick<ProposalOutcome, 'resumes' | 'revisionId' | 'sourceId'>> & { readonly problems?: readonly string[] } = {}): ProposalOutcome => ({ file, action, problems: details.problems ?? [], note: proposal.note, ...details })
	if (check.unchanged) {
		// The agent went back to the text of the site: what it had left to continue is not wanted any more.
		const sourceId = ids.get(file)
		const previous = sourceId === undefined ? undefined : await ownDraft(db, sourceId, options.author)
		if (previous?.resumeHash) await archiveRevision(db, previous.id)
		return outcome('unchanged')
	}
	// What passes the checks may still wait for a person: most edits of the skill, or one more than a run publishes alone.
	const reviewed = isSkillFile(file) && (check.review !== undefined || !options.publishSkillAdditions)
	const held = check.problems.length ? null : options.hold !== undefined ? options.hold : reviewed ? skillReview(check) : overLimit ? overPublishLimitReason : null
	const problems = held === null ? check.problems : [held]

	if (!check.existing) {
		const keep = async (reasons: readonly string[]): Promise<ProposalOutcome> => {
			await saveDocumentDraft(db, { file, markdown, author: options.author, note: clip(proposal.note.trim(), maxNoteLength), problems: reasons })
			return outcome('draft', { problems: reasons, resumes: true })
		}
		if (problems.length) return check.creatable ? keep(problems) : outcome('rejected', { problems })
		try {
			return outcome('created', { sourceId: (await createDocument(db, { file, markdown })).id })
		} catch (error) {
			if (!(error instanceof DocumentError)) throw error
			if (error.code !== 'exists') return outcome('rejected', { problems: [error.message] })
			// Someone wrote the page after the check: the text of the agent waits next to it.
			const created = (await sourcesByFile(db)).get(file)
			if (!created) return keep([error.message])
			const draft = await saveDraft(db, created.id, markdown, options, withReasons(proposal.note, [error.message]))
			return outcome('draft', { problems: [error.message], revisionId: draft.id, sourceId: created.id })
		}
	}

	const sourceId = ids.get(file)
	if (sourceId === undefined) return outcome('rejected', { problems: [`${file} does not exist any more`] })
	// A draft made from a text that the site no longer shows needs a person, who compares the two.
	const current = check.baseHash !== undefined && (proposal.baseHash === undefined || proposal.baseHash === check.baseHash)
	const resumes = current && (held === null ? options.unfinished === true && check.problems.length > 0 : held === overPublishLimitReason)
	let revision: RevisionRecord
	try {
		revision = await saveDraft(db, sourceId, markdown, options, problems.length ? withReasons(proposal.note, problems) : clip(proposal.note.trim(), maxNoteLength), resumes ? check.baseHash : undefined)
	} catch (error) {
		if (error instanceof RevisionError) return outcome('rejected', { problems: [...problems, error.message] })
		throw error
	}
	if (problems.length) return outcome('draft', { problems, revisionId: revision.id, sourceId, ...(resumes ? { resumes } : {}) })
	try {
		// The text it replaces must be the one it was checked against, read again under the lock of the publication.
		await publishRevision(db, revision.id, check.baseHash === undefined ? {} : { expectedHash: check.baseHash })
		return outcome('published', { revisionId: revision.id, sourceId })
	} catch (error) {
		if (!(error instanceof RevisionError)) throw error
		// `busy`: a publication of the documentation is rendering, so the next run tries again; `rejected`: the render would refuse it.
		const reason = error.code === 'changed' ? changedWhileWorkingReason : (error.reason ?? error.message)
		const retried = error.code === 'busy' && current
		try {
			await updateDraft(db, revision.id, { markdown, author: options.author, authorKind: 'agent', note: withReasons(proposal.note, [reason]), ...(retried ? { resumeHash: check.baseHash! } : {}) })
		} catch (failure) {
			// A person took the draft over meanwhile: it is theirs, and its note too.
			if (!(failure instanceof RevisionError)) throw failure
		}
		return outcome('draft', { problems: [reason], revisionId: revision.id, sourceId, ...(retried ? { resumes: true } : {}) })
	}
}

/**
 * Keeps the proposals of a run that failed or was interrupted before the gate stored them: each one
 * becomes a draft that the next run takes up again and checks. It renders nothing, so it fits in the
 * seconds that a process has to stop.
 */
export async function keepProposals(db: Database, proposals: readonly Proposal[], options: Pick<ApplyOptions, 'author'>): Promise<ProposalOutcome[]> {
	const sources = await sourcesByFile(db)
	const outcomes: ProposalOutcome[] = []
	for (const { file, markdown, note, baseHash } of proposals) {
		if (contentHash(markdown) === baseHash) continue
		const source = sources.get(file)
		const outcome = { file, action: 'draft', problems: [unfinishedReason], note, resumes: true } as const
		if (source) {
			try {
				const draft = await saveDraft(db, source.id, markdown, options, withReasons(note, [unfinishedReason]), baseHash)
				outcomes.push({ ...outcome, resumes: baseHash !== undefined, revisionId: draft.id, sourceId: source.id })
			} catch (error) {
				if (!(error instanceof RevisionError)) throw error
				outcomes.push({ file, action: 'rejected', problems: [error.message], note })
			}
		} else {
			await saveDocumentDraft(db, { file, markdown, author: options.author, note: clip(note.trim(), maxNoteLength), problems: [unfinishedReason] })
			outcomes.push(outcome)
		}
	}
	return outcomes
}
