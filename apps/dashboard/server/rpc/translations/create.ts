import { defineRpc } from '@meekojs/meeko/server'

import { createTranslationInput, sourceSchema } from '../../../shared/schemas/dashboard'
import { databaseTask } from '../../dashboard/errors'
import { createTranslation } from '../../dashboard/translations'

// Creates the English translation of a page that has none, as a source of the database: from then
// on it is edited like any other source. The file is decided by the server, never the client.
export default defineRpc({
	auth: 'required',
	origin: 'required',
	input: createTranslationInput,
	output: sourceSchema,
	handler: ({ input, context }) => {
		const { dashboard } = context.services
		return databaseTask(() => createTranslation(dashboard.database(), input.id, input.markdown))
	},
})
