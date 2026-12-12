import { defineRpc } from '@meekojs/meeko/server'

import { createGuideInput, sourceSchema } from '../../../shared/schemas/dashboard'
import { createGuide } from '../../dashboard/documents'
import { databaseTask } from '../../dashboard/errors'

// Writes a guide that the catalog declares, as a source of the database: from then on it is edited
// like any other source and the next snapshot shows it.
export default defineRpc({
	auth: 'required',
	origin: 'required',
	input: createGuideInput,
	output: sourceSchema,
	handler: ({ input, context }) => {
		const { dashboard } = context.services
		return databaseTask(() => createGuide(dashboard.database(), input.file, input.markdown))
	},
})
