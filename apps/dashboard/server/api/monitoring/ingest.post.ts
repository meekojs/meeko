import { defineApiRoute } from '@meekojs/meeko/server'

import { errorBatchSchema, ingestResult } from '../../../shared/schemas/monitoring'
import { bearerKey, ingestErrors } from '../../dashboard/monitoring'

/** Batches per minute and client IP: an application sends at most one every two seconds per instance. */
const ingestLimit = 120

// `POST /api/monitoring/ingest`: the batches of `MEEKO_MONITORING_URL` from the servers of the Meeko
// applications. It is the only route open without the administrator session: a server sends no
// `Origin` and no cookie, so the key of its project (`Authorization: Bearer mk_…`) is the proof.
export default defineApiRoute({
	auth: 'public',
	body: errorBatchSchema,
	response: ingestResult,
	status: 202,
	// No session and no browser: the Bearer key authenticates instead of Origin.
	origin: 'none',
	rateLimit: { limit: ingestLimit, window: '1m' },
	handler: ({ body, context }) => ingestErrors(context.services.dashboard.database(), bearerKey(context.request.headers.get('authorization')), body, context.services.dashboard.alert),
})
