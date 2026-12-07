import { defineRpc } from '@meekojs/meeko/server'

import { issueListInput, issueListSchema } from '../../../../shared/schemas/monitoring'
import { databaseTask } from '../../../dashboard/errors'
import { readIssues } from '../../../dashboard/monitoring'

export default defineRpc({
	auth: 'required',
	input: issueListInput,
	output: issueListSchema,
	handler: ({ input, context }) => databaseTask(() => readIssues(context.services.dashboard.database(), input)),
})
