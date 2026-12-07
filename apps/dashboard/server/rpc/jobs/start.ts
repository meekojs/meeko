import { defineRpc } from '@meekojs/meeko/server'

import { jobSchema, startJobInput } from '../../../shared/schemas/dashboard'
import { assertAgentCanStart } from '../../dashboard/agent'
import { sessionUser } from '../../dashboard/auth'
import { databaseTask } from '../../dashboard/errors'

// Starts the update of the changelog and the pages, a publication of a snapshot, a health check or a
// run of the documentation agent in a child process. A publication is signed by the user of the session. The agent needs the
// key of the Claude API in the environment of the dashboard.
export default defineRpc({
	auth: 'required',
	origin: 'required',
	input: startJobInput,
	output: jobSchema,
	handler: async ({ input, context }) => {
		const { dashboard } = context.services
		// Every job reads the documents from the database: fail here instead of in the child.
		const db = dashboard.database()
		if (input.kind === 'agent') await databaseTask(() => assertAgentCanStart(db, dashboard.agentConfigured))
		return dashboard.jobs.start(input.kind === 'publish' ? { ...input, publishedBy: sessionUser(context) } : input)
	},
})
