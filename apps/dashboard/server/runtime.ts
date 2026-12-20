import { LoginGuard } from '@meekojs/meeko/auth'
import { defineServerRuntime } from '@meekojs/meeko/server'
import { dashboardSessionSchemaProblem } from 'meeko-docs-content/db'

import { assertProductionAuth, authConfig } from './dashboard/auth'
import { createMcpOAuth, mcpResource } from './dashboard/mcp'
import { createDashboard } from './dashboard/services'
import { createDashboardSessions } from './dashboard/sessions'

/** How long the start waits for the check of the session tables. */
const schemaCheckMs = 15_000

// F5: one administrator account (ADMIN_USERNAME, ADMIN_PASSWORD_HASH) whose sessions live in
// PostgreSQL, in the same database as the documentation. Production refuses to start without it, or
// without the columns of migration 007 in `dashboard_sessions`.
// The pool and the jobs live once per process. `root` is the project's folder in `meeko dev`, in the
// build (the folder three levels above `.meeko/output/node`) and with `MEEKO_ROOT`, so the scripts of
// the jobs are found from any cwd.
export default defineServerRuntime(async ({ env, production, prerendering, root }) => {
	const serving = production && !prerendering
	const auth = authConfig(env)
	if (serving) assertProductionAuth(auth, env)
	const resource = mcpResource(env, serving)
	const dashboard = createDashboard(env, root === undefined ? {} : { root })
	// Without DATABASE_URL (development only) the sessions live in memory; the pages say why the
	// data is missing.
	const database = env.DATABASE_URL?.trim() ? dashboard.database() : null
	if (serving && database) {
		// A database without migration 007 would fail every login with a database error: say it at
		// the start instead, and do not leave the pool open. A database that cannot be reached yet
		// does not stop the start (the pages and the login say it, as before).
		const checked = dashboardSessionSchemaProblem(database).catch((error: unknown) => {
			console.error('[dashboard] could not check the session tables:', error instanceof Error ? error.message : error)
			return undefined
		})
		// A database that does not answer must not hold the start for the time of a TCP timeout.
		const problem = await Promise.race([
			checked,
			new Promise<undefined>((done) => {
				// The timer of `AbortSignal.timeout` does not keep the process alive.
				AbortSignal.timeout(schemaCheckMs).addEventListener('abort', () => done(undefined), { once: true })
			}),
		])
		if (problem) {
			await dashboard.close()
			throw new Error(`El dashboard no arranca: ${problem}`)
		}
	}
	const sessions = createDashboardSessions(auth, database, serving)
	// The OAuth server of `POST /api/mcp`: Meeko serves its endpoints, and the route checks its tokens.
	const mcpOAuth = createMcpOAuth(auth, database, resource)
	return {
		sessions: sessions.manager,
		mcpOAuth,
		services: {
			dashboard,
			mcpOAuth,
			// The guard of the login counts in the same store as the route's `rateLimit`: the failures
			// of a user name and of a client (`DASHBOARD_LOGIN_USER_LIMIT`, `DASHBOARD_LOGIN_WINDOW`).
			auth: { config: auth, sessions: sessions.manager, login: new LoginGuard({ counter: sessions.manager, limit: auth.userLimit, window: auth.windowMs }) },
		},
		close: async () => {
			sessions.stop()
			await dashboard.close()
		},
	}
})
