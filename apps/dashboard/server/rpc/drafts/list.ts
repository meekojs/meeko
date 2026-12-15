import { defineRpc } from '@meekojs/meeko/server'

import { documentDraftsSchema } from '../../../shared/schemas/dashboard'
import { readDocumentDrafts } from '../../dashboard/document-drafts'
import { databaseTask } from '../../dashboard/errors'

// The pages that the agent wrote, could not publish and do not exist yet.
export default defineRpc({
	auth: 'required',
	output: documentDraftsSchema,
	handler: ({ context }) => databaseTask(() => readDocumentDrafts(context.services.dashboard.database())),
})
