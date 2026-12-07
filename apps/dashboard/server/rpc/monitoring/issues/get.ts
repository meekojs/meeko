import { defineRpc } from '@meekojs/meeko/server'

import { issueDetailSchema, issueGetInput } from '../../../../shared/schemas/monitoring'
import { databaseTask } from '../../../dashboard/errors'
import { readIssue } from '../../../dashboard/monitoring'

export default defineRpc({
	auth: 'required',
	input: issueGetInput,
	output: issueDetailSchema,
	handler: ({ input, context }) => databaseTask(() => readIssue(context.services.dashboard.database(), input.id)),
})
