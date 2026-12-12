import { defineRpc } from '@meekojs/meeko/server'

import { performanceInput, performanceSchema } from '../../../shared/schemas/monitoring'
import { databaseTask } from '../../dashboard/errors'
import { readProjectPerformance } from '../../dashboard/monitoring'

export default defineRpc({
	auth: 'required',
	input: performanceInput,
	output: performanceSchema,
	handler: ({ input, context }) => databaseTask(() => readProjectPerformance(context.services.dashboard.database(), input)),
})
