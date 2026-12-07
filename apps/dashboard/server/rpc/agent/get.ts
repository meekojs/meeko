import { defineRpc } from '@meekojs/meeko/server'

import { agentRunDetailSchema, idInput } from '../../../shared/schemas/dashboard'
import { readAgentRun } from '../../dashboard/agent'
import { databaseTask } from '../../dashboard/errors'

// One run of the documentation agent with what the gate did with each proposal.
export default defineRpc({
	auth: 'required',
	input: idInput,
	output: agentRunDetailSchema,
	handler: ({ input, context }) => databaseTask(() => readAgentRun(context.services.dashboard.database(), input.id)),
})
