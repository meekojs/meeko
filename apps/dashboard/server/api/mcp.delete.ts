import { defineApiRoute } from '@meekojs/meeko/server'

import { mcpMethodNotAllowed } from '../dashboard/mcp'

// The MCP server is stateless: no stream to open (GET) and no session to close (DELETE).
export default defineApiRoute({ origin: 'none', contentType: 'response', handler: mcpMethodNotAllowed })
