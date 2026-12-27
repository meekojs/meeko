import type { Database } from 'meeko-docs-content/db'

import { ApiError } from '@meekojs/meeko/server'
import { createDatabase } from 'meeko-docs-content/db'
import { join } from 'node:path'

import type { ErrorAlert } from './error-alert'

import { hasAgentKey } from './agent'
import { DocsRunner } from './docs-mcp'
import { createErrorAlert } from './error-alert'
import { JobRunner } from './jobs'
import { PreviewRunner } from './preview'

/** The environment the dashboard reads. */
export interface DashboardEnv {
	readonly DATABASE_URL?: string | undefined
	/** Schema of the tables (`search_path`), such as the temporary schema of a test. */
	readonly DASHBOARD_DATABASE_SCHEMA?: string | undefined
	/** The key of the Claude API: only the agent's child process uses it, and the pages learn only whether it is set. */
	readonly ANTHROPIC_API_KEY?: string | undefined
	readonly [name: string]: string | undefined
}

/** The services of every request: the documentation database, the jobs and the preview. */
export interface Dashboard {
	/** The pool of the documentation database; `503 DATABASE_UNAVAILABLE` without `DATABASE_URL`. */
	database(): Database
	readonly jobs: JobRunner
	/** Whether the environment has the key of the Claude API, so a run of the documentation agent can start. */
	readonly agentConfigured: boolean
	/** The worker that renders the preview of a draft. */
	readonly preview: PreviewRunner
	/** The worker of the documentation MCP server. */
	readonly docs: DocsRunner
	/** Announces the errors that open to the scheduled task that fixes them. */
	readonly alert: ErrorAlert
	close(): Promise<void>
}

const schemaName = /^[a-z_][a-z0-9_]*$/

/**
 * Creates the dashboard's services from `env`. The pool opens on first use, so a missing or wrong
 * `DATABASE_URL` is an error state of the pages, not a server that cannot start.
 */
export function createDashboard(env: DashboardEnv, options: { readonly jobs?: JobRunner; readonly preview?: PreviewRunner; readonly docs?: DocsRunner; readonly root?: string } = {}): Dashboard {
	const schema = env.DASHBOARD_DATABASE_SCHEMA?.trim() || undefined
	if (schema !== undefined && !schemaName.test(schema)) throw new TypeError(`DASHBOARD_DATABASE_SCHEMA is not a schema name: ${schema}`)
	let pool: Database | undefined
	// The bundle of `meeko build` moves this module, so its scripts are found from the project's root
	// (`ServerRuntimeContext.root`, which `server/runtime.ts` passes), not import.meta.url. Without it
	// (a test, Cloudflare), the working directory, where `meeko dev` and `meeko start` run.
	const root = options.root ?? process.cwd()
	const jobs = options.jobs ?? new JobRunner({ script: join(root, 'scripts', 'content-job.ts'), cwd: root, env: { ...process.env, ...env } })
	const preview = options.preview ?? new PreviewRunner({ script: join(root, 'scripts', 'preview-worker.ts'), cwd: root, env: { ...process.env, ...env } })
	const docs = options.docs ?? new DocsRunner({ script: join(root, 'scripts', 'docs-worker.ts'), cwd: root, env: { ...process.env, ...env } })
	return {
		database() {
			const connectionString = env.DATABASE_URL?.trim()
			if (!connectionString) throw new ApiError('DATABASE_UNAVAILABLE', 503, 'DATABASE_URL is not set')
			if (!pool) {
				pool = createDatabase({ connectionString, ...(schema ? { searchPath: schema } : {}) })
				// An idle client that loses its connection must not take the process down.
				pool.on('error', (error) => console.error('[dashboard] database client error:', error.message))
			}
			return pool
		},
		jobs,
		// The key is read from the same environment that the child process receives.
		agentConfigured: hasAgentKey({ ...process.env, ...env }),
		preview,
		docs,
		alert: createErrorAlert(env),
		async close() {
			await Promise.all([jobs.close(), preview.close(), docs.close()])
			const current = pool
			pool = undefined
			await current?.end()
		},
	}
}
