import { defineRpc } from '@meekojs/meeko/server'

import { pendingGuidesSchema } from '../../../shared/schemas/dashboard'
import { readPendingGuides } from '../../dashboard/documents'
import { databaseTask } from '../../dashboard/errors'

// The guides that the catalog of the site declares and the database does not have yet.
export default defineRpc({
	auth: 'required',
	output: pendingGuidesSchema,
	handler: ({ context }) => databaseTask(() => readPendingGuides(context.services.dashboard.database())),
})
