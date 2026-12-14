import { version } from '@meekojs/meeko/package.json' with { type: 'json' }
import { defineMcpServer } from '@meekojs/meeko/server'

import { mcpJsonSchema, mcpTools } from '../content/mcp'

/** An argument is a query or a path: nothing needs a larger body. */
const maxRequestBytes = 16 * 1024

/** What every client gives its model about this server: the rules that fail silently without it. */
const instructions = `Documentation of Meeko, a full-stack TypeScript framework (@meekojs/* packages, .meeko files, meeko.config.ts). Use it only in projects that use Meeko.
Meeko is not Vue, Svelte or React: their syntax compiles silently into wrong output. Before you write or fix Meeko code, call read_guide with name "SKILL", then read the guide it names for the area. Do not write its API from memory.
Pass the installed version of @meekojs/meeko as "version". Before you write a UI component or add a UI dependency, look in read_guide "ui-components". Before you create or redesign a screen or a form, read read_guide "design" and follow it unless the user or the project says otherwise. Look up a MEEK diagnostic code with search_docs.`

// Public on purpose: it only reads what the site already publishes. `defineMcpServer` limits the
// requests per address and refuses those of a web page.
export default defineMcpServer({
	name: 'meeko-docs',
	title: 'Meeko documentation',
	version,
	instructions,
	icons: [{ src: 'https://meekojs.com/brand/favicon-64.png', mimeType: 'image/png', sizes: ['64x64'] }],
	authorize: () => true,
	maxBytes: maxRequestBytes,
	toJsonSchema: mcpJsonSchema,
	tools: mcpTools,
})
