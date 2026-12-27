// The work of the documentation MCP server of the dashboard: one request at a time, where the
// unattended agent has a run. A request reads with the tools of the agent, or brings a whole set of
// changes that go through them and through the same gate, so an assistant that calls from outside can
// do nothing the agent cannot. Nothing is kept between requests but caches of the code and the documents.
import { readFileSync } from 'node:fs'

import type { SourceContext } from '../content/repository'
import type { Database, Queryable } from '../db/pool'
import type { GateCheck, Proposal, ProposalOutcome } from './gate'
import type { AgentTools } from './tools'
import type { DocumentationState } from './workspace'

import { translationFile } from '../content/i18n'
import { createSourceContext, withSourceContext } from '../content/repository'
import { lastCompletedFacts } from '../db/agent-runs'
import { archiveRevision, getRevision, listDrafts } from '../db/revisions'
import { getSource } from '../db/sources'
import { unifiedDiff } from '../diff'
import { contentHash } from '../sources/overlay'
import { isSkillFile } from '../sources/skill'
import { codeFacts, codeFactTexts, diffFacts } from './facts'
import { applyProposals, checkProposals, skillReviewReason } from './gate'
import { bounded, createAgentTools, documentFile, plainText } from './tools'
import { createWorkspace, readDocumentationState } from './workspace'

/** The tools of the agent that a request may run: they only read, and the caller has the code at hand. */
export const remoteReadTools = ['code_changes', 'describe_symbol', 'documentation_health', 'list_documents', 'read_document', 'search_documents', 'translation_diff'] as const
export type RemoteReadTool = (typeof remoteReadTools)[number]

/** The rules the agent writes by. */
export const writingGuides = ['glossary', 'reference-pages', 'skill', 'translating'] as const
export type WritingGuide = (typeof writingGuides)[number]

/** A change of one document: exact replacements, or its whole text. */
export interface DocumentChange {
	readonly file: string
	/** Why, in a line: it becomes the note of the revision. */
	readonly note: string
	/** Replacements applied in order; each `old_text` appears once. */
	readonly edits?: ReadonlyArray<{ readonly old_text: string; readonly new_text: string }> | undefined
	/** The whole text, for a new document or a rewrite. */
	readonly markdown?: string | undefined
	/** The `base_hash` that `read_document` gave, required to rewrite a document that exists. */
	readonly base_hash?: string | undefined
}

export type RemoteRequest = { readonly kind: 'read'; readonly tool: RemoteReadTool; readonly input: Readonly<Record<string, unknown>> } | { readonly kind: 'guide'; readonly name: WritingGuide } | { readonly kind: 'drafts' } | { readonly kind: 'draft'; readonly id: number } | { readonly kind: 'discard'; readonly id: number; readonly author: string } | { readonly kind: 'check'; readonly changes: readonly DocumentChange[] } | { readonly kind: 'save' | 'publish'; readonly changes: readonly DocumentChange[]; readonly author: string }

/** The answer for the model, and whether the site must be published to show what was stored. */
export interface RemoteReply {
	readonly content: string
	readonly isError: boolean
	readonly needsPublication: boolean
}

/** Why a draft saved on purpose is not published. */
export const savedAsDraftReason = 'Saved as a draft on request'
const newDraftReason = 'A new document cannot be kept as a draft: publish it with publish_changes'

/** Options of {@link createRemoteDocs}. */
export interface RemoteDocsOptions {
	/** The text of each code fact by id; {@link codeFactTexts} by default. */
	readonly factTexts?: () => Promise<ReadonlyMap<string, string>>
}

const reply = (content: string, options: { readonly isError?: boolean; readonly needsPublication?: boolean } = {}): RemoteReply => ({ content, isError: options.isError ?? false, needsPublication: options.needsPublication ?? false })

/** What happened with each document, one line each with its problems. */
function report(lines: ReadonlyArray<{ readonly file: string; readonly status: string; readonly problems: readonly string[] }>): string {
	return bounded(plainText(lines.map(({ file, status, problems }) => [`${file}: ${status}`, ...problems.map((problem) => `  - ${problem}`)].join('\n')).join('\n')))
}

/** The result of a check, with the hash that the translation of an original must declare: its text is not stored yet, so nothing else tells it. */
function checkLine(check: GateCheck, proposal: Proposal): { file: string; status: string; problems: readonly string[] } {
	const status = check.unchanged ? 'unchanged, the site already shows this text' : check.problems.length ? 'does not pass' : check.review === undefined ? 'passes' : `passes, but stays as a draft for a person's review: ${check.review}`
	const hash = translationFile(check.file, 'en') === null ? '' : `; source-hash for its English translation: ${contentHash(proposal.markdown)}`
	return { file: check.file, status: `${status}${hash}`, problems: check.problems }
}

const outcomeLine = (outcome: ProposalOutcome): { file: string; status: string; problems: readonly string[] } => ({ file: outcome.file, status: outcome.revisionId === undefined ? outcome.action : `${outcome.action} (revision ${outcome.revisionId})`, problems: outcome.problems })

/** Serves the requests over `db`, one after another: the caller queues them. */
export function createRemoteDocs(db: Database, options: RemoteDocsOptions = {}): (request: RemoteRequest) => Promise<RemoteReply> {
	let facts: Promise<ReadonlyMap<string, string>> | undefined
	/** The facts of the code, which does not change while the process lives. */
	const readFacts = (context: SourceContext): Promise<ReadonlyMap<string, string>> =>
		(facts ??= withSourceContext(context, options.factTexts ?? codeFactTexts).catch((error: unknown) => {
			facts = undefined
			throw error
		}))

	let cached: { readonly key: string; readonly context: SourceContext } | undefined
	/** A source context over the documents, kept while their texts are the same: its caches cost seconds. */
	const contextOf = (state: DocumentationState): SourceContext => {
		const key = contentHash(JSON.stringify([...state.documents]))
		if (cached?.key !== key) cached = { key, context: createSourceContext(state.documents, 'es') }
		return cached.context
	}

	const toolsFor = async (state: DocumentationState, tool?: RemoteReadTool): Promise<AgentTools> => {
		const context = contextOf(state)
		const texts = tool === 'describe_symbol' || tool === 'code_changes' ? await readFacts(context) : new Map<string, string>()
		const previous = tool === 'code_changes' ? await lastCompletedFacts(db) : null
		return createAgentTools(createWorkspace({ db, state, context, facts: texts, changes: previous && diffFacts(previous, await codeFacts(texts)) }))
	}

	const read = async (tool: RemoteReadTool, input: Readonly<Record<string, unknown>>): Promise<RemoteReply> => {
		const state = await readDocumentationState(db)
		const result = await (await toolsFor(state, tool)).run(tool, input)
		if (tool !== 'read_document' || result.isError) return reply(result.content, result)
		const file = documentFile(String(input.file))
		return reply(`${result.content}\nbase_hash: ${contentHash(textOf(state, file)!)}`)
	}

	/** The proposals of `changes`, built with the editor rules of the agent, or the problems that stop them all. */
	const propose = async (changes: readonly DocumentChange[]): Promise<{ readonly proposals: readonly Proposal[]; readonly failures: ReadonlyArray<{ file: string; status: string; problems: string[] }> }> => {
		const state = await readDocumentationState(db)
		const tools = await toolsFor(state)
		const failures: Array<{ file: string; status: string; problems: string[] }> = []
		const seen = new Set<string>()
		for (const change of changes) {
			const problem = await applyChange(tools, state, change, seen)
			if (problem !== null) failures.push({ file: change.file, status: 'not applied', problems: [problem] })
		}
		return { proposals: [...tools.state.proposals.values()], failures }
	}

	const write = async (request: Extract<RemoteRequest, { readonly changes: readonly DocumentChange[] }>): Promise<RemoteReply> => {
		const { proposals, failures } = await propose(request.changes)
		if (failures.length) return reply(`Nothing was stored.\n${report(failures)}`, { isError: true })
		const checks = await checkProposals(db, proposals)
		const lines = checks.map((check, index) => checkLine(check, proposals[index]!))
		if (request.kind === 'check') return reply(report(lines))
		const blocked = request.kind === 'publish' ? checks.some((check) => check.problems.length) : checks.some((check) => !check.existing)
		if (blocked) {
			const blockers = lines.map((line, index) => (request.kind === 'save' && !checks[index]!.existing ? { ...line, problems: [...line.problems, newDraftReason] } : line))
			return reply(`Nothing was stored: fix the problems and send every change again.\n${report(blockers)}`, { isError: true })
		}
		const outcomes = await applyProposals(db, proposals, checks, { author: request.author, newDraft: true, ...(request.kind === 'save' ? { hold: savedAsDraftReason } : { publishSkillAdditions: true }) })
		// The site does not show the skill: the agents read it from the database, so it needs no publication.
		const shown = outcomes.some((outcome) => (outcome.action === 'published' || outcome.action === 'created') && !isSkillFile(outcome.file))
		// A skill file and a requested draft wait for a person, as expected; anything else that did not get through is a failure.
		const failed = outcomes.some((outcome) => outcome.problems.some((problem) => problem !== savedAsDraftReason && !problem.startsWith(skillReviewReason))) && request.kind === 'publish'
		return reply(report(outcomes.map(outcomeLine)), { isError: failed, needsPublication: shown })
	}

	return async (request) => {
		switch (request.kind) {
			case 'read':
				return read(request.tool, request.input)
			case 'guide':
				return reply(readFileSync(new URL(`./guides/${request.name}.md`, import.meta.url), 'utf8').trim())
			case 'drafts': {
				const drafts = await listDrafts(db)
				return reply(bounded(drafts.length ? drafts.map((draft) => `${draft.id} | ${draft.file} | ${draft.authorKind} ${draft.author} | ${draft.createdAt.toISOString()} | ${plainText(draft.note ?? '').split('\n')[0]}`).join('\n') : 'There are no drafts.'))
			}
			case 'draft':
				return readDraft(db, request.id)
			case 'discard':
				return discardDraft(db, request.id, request.author)
			case 'check':
			case 'save':
			case 'publish':
				return write(request)
		}
	}
}

const textOf = (state: DocumentationState, file: string): string | undefined => state.documents.get(file) ?? state.skill.get(file)

/** Applies one change to the proposals of `tools`, or gives why it cannot be applied. */
async function applyChange(tools: AgentTools, state: DocumentationState, change: DocumentChange, seen: Set<string>): Promise<string | null> {
	const { edits, markdown, note } = change
	if ((edits === undefined) === (markdown === undefined)) return 'Give either edits or markdown'
	let file: string
	try {
		file = documentFile(change.file)
	} catch (error) {
		return error instanceof Error ? error.message : 'Invalid path'
	}
	if (seen.has(file)) return 'Another change of the request already covers this file'
	seen.add(file)
	const current = textOf(state, file)
	if (current !== undefined && change.base_hash !== undefined && change.base_hash !== contentHash(current)) return 'The document changed since you read it: read it again'
	if (markdown !== undefined) {
		if (current !== undefined && change.base_hash === undefined) return 'base_hash is required to rewrite a document that exists: read_document gives it'
		const result = await tools.run('write_document', { file, markdown, note })
		return result.isError ? result.content : null
	}
	for (const [index, edit] of edits!.entries()) {
		const result = await tools.run('edit_document', { file, note, ...edit })
		if (result.isError) return `edit ${index + 1}: ${result.content}`
	}
	return null
}

/** A draft as what it changes in the text the site shows. */
async function readDraft(db: Queryable, id: number): Promise<RemoteReply> {
	const draft = await getRevision(db, id)
	const source = draft && (await getSource(db, draft.sourceId))
	if (draft?.status !== 'draft' || !source?.file) return reply(`${id} is not a draft; list_drafts lists them`, { isError: true })
	const current = textOf(await readDocumentationState(db), source.file) ?? ''
	let changes: string
	try {
		changes = unifiedDiff(current, draft.markdown, { from: 'site', to: `draft-${id}` }) || 'It is the text the site shows.'
	} catch (error) {
		if (!(error instanceof RangeError)) throw error
		changes = draft.markdown
	}
	return reply(bounded(`${source.file} | ${draft.authorKind} ${draft.author}\n${plainText(draft.note ?? '')}\n<draft id="${id}">\n${changes}\n</draft>`))
}

/** Archives a draft that `author` wrote: those of other people and agents are theirs. */
async function discardDraft(db: Database, id: number, author: string): Promise<RemoteReply> {
	const draft = await getRevision(db, id)
	if (draft?.status !== 'draft' || draft.authorKind !== 'agent' || draft.author !== author) return reply(`${id} is not a draft of yours`, { isError: true })
	await archiveRevision(db, id)
	return reply(`Draft ${id} discarded.`)
}
