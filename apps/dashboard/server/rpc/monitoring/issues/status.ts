import { defineRpc } from '@meekojs/meeko/server'

import { issueDetailSchema, issueStatusInput } from '../../../../shared/schemas/monitoring'
import { databaseTask } from '../../../dashboard/errors'
import { changeIssueStatus } from '../../../dashboard/monitoring'

// Opens, resolves or ignores an issue, with the reason of the change. A resolved issue that happens again opens by itself.
export default defineRpc({
	auth: 'required',
	origin: 'required',
	input: issueStatusInput,
	output: issueDetailSchema,
	handler: ({ input, context }) => databaseTask(() => changeIssueStatus(context.services.dashboard.database(), input.id, input.status, input.note || null)),
})
