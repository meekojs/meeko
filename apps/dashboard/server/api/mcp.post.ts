import { defineApiRoute } from '@meekojs/meeko/server'

import { handleMcp, mcpTokenDigest } from '../dashboard/mcp'

/** Requests per minute and client IP: an agent fixing errors calls a few tools at a time. */
const mcpLimit = 120

// The same variable as server/runtime.ts, which refuses to start with a short token.
const token = mcpTokenDigest(process.env)

// `POST /api/mcp`: the MCP server for Claude Code (README, «Errores desde Claude Code»). Like the
// ingestion, it has no session and no `Origin`: the token of DASHBOARD_MCP_TOKEN is the proof.
export default defineApiRoute({
	origin: 'none',
	contentType: 'response',
	rateLimit: { limit: mcpLimit, window: '1m' },
	handler: ({ context }) => handleMcp(context.request, token, () => context.services.dashboard.database()),
})
