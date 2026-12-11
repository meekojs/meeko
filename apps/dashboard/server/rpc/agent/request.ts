import { defineRpc } from '@meekojs/meeko/server'

import { agentRunRequestSchema, emptyInput } from '../../../shared/schemas/dashboard'
import { requestRun } from '../../dashboard/agent'
import { sessionUser } from '../../dashboard/auth'
import { databaseTask } from '../../dashboard/errors'

// Requests a run of the documentation agent for the job that has the key of the Claude API (the next
// scheduled or manual run of `deliver.yml`), signed by the user of the session: the dashboard of production has no key
// and never runs the agent. Idempotent: while a request waits or runs, it gives that one back.
export default defineRpc({
	auth: 'required',
	origin: 'required',
	input: emptyInput,
	output: agentRunRequestSchema,
	handler: ({ context }) => {
		const { dashboard } = context.services
		return databaseTask(() => requestRun(dashboard.database(), sessionUser(context)))
	},
})
