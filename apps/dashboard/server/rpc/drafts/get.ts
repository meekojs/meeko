import { defineRpc } from '@meekojs/meeko/server'

import { documentDraftInput, documentDraftSchema } from '../../../shared/schemas/dashboard'
import { readDocumentDraft } from '../../dashboard/document-drafts'
import { databaseTask } from '../../dashboard/errors'

// One of those pages with its text.
export default defineRpc({
	auth: 'required',
	input: documentDraftInput,
	output: documentDraftSchema,
	handler: ({ input, context }) => databaseTask(() => readDocumentDraft(context.services.dashboard.database(), input.file)),
})
