import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { nodeCommand } from './helpers/node-command.ts'
import { repositoryRoot } from './helpers/temp-project.ts'
import { workersSuite } from './helpers/workers-suite.ts'

// `server.workers` of the Bun and Deno outputs: the real build output and its processes, with the
// few globals of each runtime replaced by Node's, because neither runtime is a dependency of the
// repository. tests/conformance runs the same suite in the real ones.

const globals = pathToFileURL(join(repositoryRoot, 'tests', 'fixtures', 'runtime-globals.mjs')).href

for (const adapter of ['bun', 'deno'] as const) {
	// The forked workers inherit NODE_OPTIONS, and so the globals.
	workersSuite(adapter, { command: nodeCommand, env: { NODE_OPTIONS: `--import=${globals}`, MEEKO_TEST_RUNTIME: adapter } })
}
