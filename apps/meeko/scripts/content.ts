// Runs a task with the modules of meeko-docs-content. They are TypeScript with extensionless
// imports, so Vite loads them as `meeko build` does, without a server. DATABASE_URL comes from
// apps/meeko/.env when the environment does not set it.
import type * as agentBudget from 'meeko-docs-content/agent/budget'
import type * as agentClient from 'meeko-docs-content/agent/client'
import type * as agentFacts from 'meeko-docs-content/agent/facts'
import type * as agentRelease from 'meeko-docs-content/agent/release'
import type * as agentRequests from 'meeko-docs-content/agent/requests'
import type * as agentReview from 'meeko-docs-content/agent/review'
import type * as agentRun from 'meeko-docs-content/agent/run'
import type * as agentSkillCheck from 'meeko-docs-content/agent/skill-check'
import type * as api from 'meeko-docs-content/content/api'
import type * as apiGroups from 'meeko-docs-content/content/api-groups'
import type * as i18n from 'meeko-docs-content/content/i18n'
import type * as reference from 'meeko-docs-content/content/reference'
import type * as referenceTaxonomy from 'meeko-docs-content/content/reference-taxonomy'
import type * as docsDb from 'meeko-docs-content/db'

import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'

import type * as siteMcp from '../server/content/mcp.ts'

const site = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** The modules that the scripts and the tests load through Vite, by the identifier they ask for. */
export interface ContentModules {
	'meeko-docs-content/db': typeof docsDb
	'meeko-docs-content/content/api': typeof api
	'meeko-docs-content/content/api-groups': typeof apiGroups
	'meeko-docs-content/content/i18n': typeof i18n
	'meeko-docs-content/content/reference': typeof reference
	'meeko-docs-content/content/reference-taxonomy': typeof referenceTaxonomy
	'meeko-docs-content/agent/budget': typeof agentBudget
	'meeko-docs-content/agent/client': typeof agentClient
	'meeko-docs-content/agent/facts': typeof agentFacts
	'meeko-docs-content/agent/release': typeof agentRelease
	'meeko-docs-content/agent/requests': typeof agentRequests
	'meeko-docs-content/agent/review': typeof agentReview
	'meeko-docs-content/agent/run': typeof agentRun
	'meeko-docs-content/agent/skill-check': typeof agentSkillCheck
	'/server/content/mcp.ts': typeof siteMcp
}

export type LoadModule = <Id extends keyof ContentModules>(id: Id) => Promise<ContentModules[Id]>

/** The typed loader of the modules of a Vite server. */
export function moduleLoader(vite: ViteDevServer): LoadModule {
	// Vite types every module it loads as a record of `any`: ContentModules says which one each identifier is.
	return <Id extends keyof ContentModules>(id: Id) => vite.ssrLoadModule(id) as Promise<ContentModules[Id]>
}

/**
 * Calls `task` with a loader of modules such as `meeko-docs-content/db`, then drains the shared
 * database pool and closes Vite, also when the task fails.
 */
export async function withContent<T>(task: (load: LoadModule) => Promise<T>): Promise<T> {
	const envFile = join(site, '.env')
	if (existsSync(envFile) && !process.env.DATABASE_URL) process.loadEnvFile(envFile)
	const vite = await createServer({
		root: site,
		configFile: false,
		logLevel: 'error',
		appType: 'custom',
		// Sin WebSocket de HMR: con solo `hmr: false` Vite abre uno igualmente, en un puerto que otro servidor puede ocupar.
		server: { middlewareMode: true, hmr: false, ws: false, watch: null },
		optimizeDeps: { noDiscovery: true, include: [] },
	})
	const load = moduleLoader(vite)
	try {
		return await task(load)
	} finally {
		try {
			await (await load('meeko-docs-content/db')).closePool()
		} finally {
			await vite.close()
		}
	}
}
