// The pages that the documentation agent wrote and could not publish, and that do not exist yet: they
// wait in `docs_document_drafts` (meeko-docs-content/db) for a person, who creates or discards them, or
// for the next run of the agent.
import type { Database, DocumentDraftRecord, Queryable } from 'meeko-docs-content/db'

import { ApiError } from '@meekojs/meeko/server'
import { deleteDocumentDraft, getDocumentDraft, listDocumentDrafts } from 'meeko-docs-content/db'

import type { DocumentDraftRow, DocumentDraftView, SourceRow } from '../../shared/schemas/dashboard'

import { agentDraftIsOverdue } from './agent'
import { storeDocument } from './documents'

const draftNotFound = (file: string) => new ApiError('DOCUMENT_DRAFT_NOT_FOUND', 404, `There is no draft of ${file}`)

const draftRow = (draft: DocumentDraftRecord): DocumentDraftRow => ({
	file: draft.file,
	note: draft.note,
	problems: [...draft.problems],
	since: draft.createdAt.toISOString(),
	savedAt: draft.updatedAt.toISOString(),
	overdue: agentDraftIsOverdue(draft.createdAt),
})

/** The drafts of pages that do not exist yet, the one that has waited longest first. */
export async function readDocumentDrafts(db: Queryable): Promise<DocumentDraftRow[]> {
	return (await listDocumentDrafts(db)).map(draftRow)
}

/** One draft with its text, or `404 DOCUMENT_DRAFT_NOT_FOUND`: somebody created the page or discarded it. */
export async function readDocumentDraft(db: Queryable, file: string): Promise<DocumentDraftView> {
	const draft = await getDocumentDraft(db, file)
	if (!draft) throw draftNotFound(file)
	return { ...draftRow(draft), markdown: draft.markdown }
}

/** Creates the page of a draft with the text a person reviewed, which takes the draft away. Only a file with a draft: the client chooses none. */
export async function createFromDraft(db: Database, file: string, markdown: string): Promise<SourceRow> {
	if (!(await getDocumentDraft(db, file))) throw draftNotFound(file)
	return storeDocument(db, { file, markdown }, 'DOCUMENT_DRAFT_NOT_FOUND')
}

/** Discards the draft saved at `savedAt`; `409 DRAFT_CHANGED` when the agent saved another text since. */
export async function discardDocumentDraft(db: Queryable, file: string, savedAt: string): Promise<void> {
	if (await deleteDocumentDraft(db, file, new Date(savedAt))) return
	throw (await getDocumentDraft(db, file)) ? new ApiError('DRAFT_CHANGED', 409, `The draft of ${file} changed since it was read`) : draftNotFound(file)
}
