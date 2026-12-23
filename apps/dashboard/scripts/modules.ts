// The modules that the scripts and the tests of the dashboard load through Vite, with their types:
// `ssrLoadModule` does not know what it returns.
import type * as AgentRemote from 'meeko-docs-content/agent/remote'
import type * as AgentRun from 'meeko-docs-content/agent/run'
import type * as Repository from 'meeko-docs-content/content/repository'
import type * as Db from 'meeko-docs-content/db'
import type * as Health from 'meeko-docs-content/health'
import type * as Preview from 'meeko-docs-content/preview'
import type * as Snapshots from 'meeko-docs-content/snapshots'
import type { ViteDevServer } from 'vite'

interface ServerModules {
	'meeko-docs-content/agent/remote': typeof AgentRemote
	'meeko-docs-content/agent/run': typeof AgentRun
	'meeko-docs-content/content/repository': typeof Repository
	'meeko-docs-content/db': typeof Db
	'meeko-docs-content/health': typeof Health
	'meeko-docs-content/preview': typeof Preview
	'meeko-docs-content/snapshots': typeof Snapshots
}

export type LoadModule = <Id extends keyof ServerModules>(id: Id) => Promise<ServerModules[Id]>

/** Loads a module of the workspace with `vite`. */
export function moduleLoader(vite: ViteDevServer): LoadModule {
	return <Id extends keyof ServerModules>(id: Id) => vite.ssrLoadModule(id) as Promise<ServerModules[Id]>
}
