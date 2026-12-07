import { defineRpc } from '@meekojs/meeko/server'

import { agentListSchema, emptyInput } from '../../../shared/schemas/dashboard'
import { readAgentRuns } from '../../dashboard/agent'
import { databaseTask } from '../../dashboard/errors'

// The history of the documentation agent and whether this dashboard can start a run.
export default defineRpc({
	auth: 'required',
	input: emptyInput,
	output: agentListSchema,
	handler: ({ context }) => {
		const { dashboard } = context.services
		return databaseTask(() => readAgentRuns(dashboard.database(), dashboard.agentConfigured))
	},
})
