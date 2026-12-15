import { defineRpc } from '@meekojs/meeko/server'

import { createFromDraftInput, sourceSchema } from '../../../shared/schemas/dashboard'
import { createFromDraft } from '../../dashboard/document-drafts'
import { databaseTask } from '../../dashboard/errors'

// Creates the page of a draft of the agent with the text that a person reviewed, as a source of the
// database: from then on it is edited like any other source and the next snapshot shows it.
export default defineRpc({
	auth: 'required',
	origin: 'required',
	input: createFromDraftInput,
	output: sourceSchema,
	handler: ({ input, context }) => {
		const { dashboard } = context.services
		return databaseTask(() => createFromDraft(dashboard.database(), input.file, input.markdown))
	},
})
