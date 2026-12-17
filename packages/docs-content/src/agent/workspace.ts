// What the tools of the agent read, taken from the database when a run starts: the documents as the
// render reads them, their translation statuses, and a source context over them, so the
// health of the documentation is computed from the database and never from the `docs/` folder.
import type { SourceContext } from '../content/repository'
import type { Queryable } from '../db/pool'
import type { SourceOverlay } from '../sources/overlay'
import type { FactChanges } from './facts'
import type { GateCheck, Proposal } from './gate'
import type { AgentWorkspace, DocumentInfo, HealthReport } from './tools'

import { pendingGuides } from '../content/catalog'
import { translationCodeProblems } from '../content/code-blocks'
import { pendingEntries } from '../content/reference'
import { referenceProblems as checkReference } from '../content/reference-check'
import { currentOverlay, repositoryRoot, withSourceContext } from '../content/repository'
import { pendingDocumentFiles } from '../db/documents'
import { renderDocuments } from '../db/revisions'
import { skillDocuments } from '../db/skill'
import { listSources } from '../db/sources'
import { listTranslations, translationDetail } from '../db/translations'
import { contextBrokenLinks, undocumentedExports } from '../health'
import { internalError } from './gate'

/** The documents of the site as a run reads them when it starts. */
export interface DocumentationState {
	/** The text of every current Markdown source of the site, by file: what the render reads. */
	readonly documents: SourceOverlay
	/** The text of every hand-written file of the agent skill, by file. The render never reads them. */
	readonly skill: SourceOverlay
	readonly catalog: readonly DocumentInfo[]
	/** The URL path of each document, by file. */
	readonly paths: ReadonlyMap<string, string>
}

/** Reads the documents of the site and the files of the skill, their kinds and the status of their English translations. */
export async function readDocumentationState(db: Queryable): Promise<DocumentationState> {
	const [{ documents }, skill, sources, skillSources, translations] = await Promise.all([renderDocuments(db), skillDocuments(db), listSources(db, { site: 'site' }), listSources(db, { site: 'site', kind: 'skill' }), listTranslations(db)])
	const statuses = new Map(translations.map((entry) => [entry.original.file, entry.status]))
	const infos: DocumentInfo[] = []
	const paths = new Map<string, string>()
	for (const source of [...sources, ...skillSources]) {
		if (source.file === null || source.kind === 'page') continue
		paths.set(source.file, source.path)
		infos.push({ file: source.file, locale: source.locale, kind: source.kind, title: source.title, translation: source.locale === 'es' ? (statuses.get(source.file) ?? null) : null, editable: source.origin === 'database' })
	}
	infos.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
	return { documents, skill, catalog: infos, paths }
}

/**
 * The health of the documentation in the current source context, over the documents of the database: pending
 * guides and reference pages, undocumented exports, written pages that break the rules of the reference (without
 * compiling their examples, which the gate does for a proposal) and broken links, read from the
 * context's documents. What fails to be checked is reported in `unavailable` instead of failing the
 * whole report, with the kind of its error only: the model reads it, and a message may name a
 * connection or a local path.
 */
export async function contextHealth(): Promise<HealthReport> {
	const unavailable: string[] = []
	const attempt = async <T>(what: string, task: () => Promise<T>, fallback: T): Promise<T> => {
		try {
			return await task()
		} catch (error) {
			unavailable.push(`${what}: ${internalError(error)}`)
			return fallback
		}
	}
	const pendingReferences = await attempt('pending reference pages', async () => (await pendingEntries()).map((entry) => ({ name: entry.name, symbol: entry.symbols[0]!, file: entry.file })), [])
	const undocumented = await attempt('undocumented exports', async () => (await undocumentedExports()).map((entry) => entry.id), [])
	const referenceProblems = await attempt('rules of the reference pages', async () => (await checkReference({ examples: false })).map((problem) => ({ file: problem.file, message: problem.message })), [])
	const translationCode = await attempt('code blocks of the translations', async () => translationCodeProblems(currentOverlay()), [])
	const brokenLinks = await attempt('broken links', async () => (await contextBrokenLinks()).brokenLinks.map((link) => ({ file: link.file, line: link.line, href: link.href, reason: link.reason })), [])
	return { pendingGuides: pendingGuides().map((entry) => ({ label: entry.label, file: entry.source })), pendingReferences, undocumentedExports: undocumented, referenceProblems, translationCodeProblems: translationCode, brokenLinks, unavailable }
}

/** Options of {@link createWorkspace}. */
export interface WorkspaceOptions {
	readonly db: Queryable
	readonly state: DocumentationState
	/** A source context over `state.documents`, shared by every read of the run. */
	readonly context: SourceContext
	/** The text of every code fact, by id: what `describe_symbol` returns. */
	readonly facts: ReadonlyMap<string, string>
	readonly changes: FactChanges | null
	/** The repository root of the code tools; {@link repositoryRoot} by default. */
	readonly root?: string
	/** The pages of a review. */
	readonly reviewFiles?: ReadonlySet<string>
	readonly checkProposals?: (proposals: readonly Proposal[]) => Promise<readonly GateCheck[]>
}

/** The workspace of a run: the state read at its start, with the health and the pending pages computed once, on first use. */
export function createWorkspace(options: WorkspaceOptions): AgentWorkspace {
	const { db, state, context, facts } = options
	let health: Promise<HealthReport> | undefined
	let pending: Promise<ReadonlySet<string>> | undefined
	return {
		root: options.root ?? repositoryRoot(),
		documents: new Map([...state.documents, ...state.skill]),
		catalog: state.catalog,
		changes: options.changes,
		describeSymbol: async (id) => facts.get(id),
		health: () => (health ??= withSourceContext(context, contextHealth)),
		pendingFiles: () => (pending ??= withSourceContext(context, pendingDocumentFiles)),
		async translationChanges(file) {
			const path = state.paths.get(file)
			if (path === undefined) return `${file} is not a stored document.`
			const detail = await translationDetail(db, { path })
			if (!detail) return `${file} has no translation.`
			if (detail.status === 'missing') return `${detail.original.file} has no English translation yet: translate the whole original.`
			if (detail.status === 'translated') return `${detail.file} is up to date with ${detail.original.file}.`
			return detail.originalChanges || `The text ${detail.file} was translated from cannot be found: compare the whole original with the translation.`
		},
		...(options.reviewFiles ? { reviewFiles: options.reviewFiles } : {}),
		...(options.checkProposals ? { checkProposals: options.checkProposals } : {}),
	}
}
