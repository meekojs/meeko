import { defineApiRoute } from '@meekojs/meeko/server'

// The MCP server is stateless: no stream to open (GET) and no session to close (DELETE), which the
// Streamable HTTP transport expects as a `405`.
export default defineApiRoute({ auth: 'public', origin: 'none', contentType: 'response', handler: () => new Response(null, { status: 405, headers: { allow: 'POST' } }) })
