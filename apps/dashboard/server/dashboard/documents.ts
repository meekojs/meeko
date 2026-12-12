// Creating documents of the database (meeko-docs-content `createDocument`) with public errors, and
// the guides that the catalog of the site declares and nobody has written yet.
import type { Database, NewDocument, Queryable } from 'meeko-docs-content/db'

import { ApiError } from '@meekojs/meeko/server'
import { createDocument, DocumentError, listPendingGuides } from 'meeko-docs-content/db'

import type { PendingGuide, SourceRow } from '../../shared/schemas/dashboard'

import { readSourceRow } from './reads'

/**
 * Stores a new document as a source of the database. A document that is already there is a `409`
 * with `existsCode`; a text that cannot be stored is `422 INVALID_REVISION`, with the reason of the
 * package, and a file that may not be created is `409 SOURCE_NOT_EDITABLE`.
 */
export async function storeDocument(db: Database, document: NewDocument, existsCode: string): Promise<SourceRow> {
	try {
		return await readSourceRow(db, await createDocument(db, document))
	} catch (error) {
		if (!(error instanceof DocumentError)) throw error
		if (error.code === 'exists') throw new ApiError(existsCode, 409, error.message)
		throw new ApiError(error.code === 'invalid' ? 'INVALID_REVISION' : 'SOURCE_NOT_EDITABLE', error.code === 'invalid' ? 422 : 409, { message: error.message, issues: [{ path: '', message: error.message }] })
	}
}

/** The guides of the catalog without a document, in the reading order of the site. */
export async function readPendingGuides(db: Queryable): Promise<PendingGuide[]> {
	return (await listPendingGuides(db)).map(({ source, href, label, section }) => ({ file: source, href, label, section }))
}

/** Creates the pending guide `file`; any other file is `409 GUIDE_NOT_PENDING`, also one that somebody has just written. */
export async function createGuide(db: Database, file: string, markdown: string): Promise<SourceRow> {
	if (!(await listPendingGuides(db)).some((entry) => entry.source === file)) throw new ApiError('GUIDE_NOT_PENDING', 409, `${file} is not a guide that the catalog waits for`)
	return storeDocument(db, { file, markdown }, 'GUIDE_NOT_PENDING')
}
