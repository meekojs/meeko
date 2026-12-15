import { defineRpc } from '@meekojs/meeko/server'

import { discardDraftInput, discardedDraftSchema } from '../../../shared/schemas/dashboard'
import { discardDocumentDraft } from '../../dashboard/document-drafts'
import { databaseTask } from '../../dashboard/errors'

// Discards a page that the agent wrote and nobody wants.
export default defineRpc({
	auth: 'required',
	origin: 'required',
	input: discardDraftInput,
	output: discardedDraftSchema,
	handler: async ({ input, context }) => {
		const { dashboard } = context.services
		await databaseTask(() => discardDocumentDraft(dashboard.database(), input.file, input.savedAt))
		return { file: input.file }
	},
})
