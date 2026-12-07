// What the tests of the dashboard share to work against PostgreSQL: the environment, an isolated
// schema that the test drops, and the fixtures of meeko-docs-content (the guides, the written
// reference and one translation as the database holds them: the repository has no `docs/` pages).
import './env'

import type { Database } from 'meeko-docs-content/db'

import { createDatabase, migrate } from 'meeko-docs-content/db'
import { randomBytes } from 'node:crypto'

import { databaseUrl } from '../../../../packages/docs-content/tests/support/database'

export { databaseUrl, fixtureDocuments, fixtureSources, guide, insertDocuments, reference, referencePage, skipWithoutDatabase, templateBody, translation } from '../../../../packages/docs-content/tests/support/database'

/** A schema of its own: the connection to its tables, its name for the child processes, and how to drop it. */
export interface IsolatedDatabase {
	readonly db: Database
	/** The name for `DASHBOARD_DATABASE_SCHEMA`, which the jobs and the preview worker open. */
	readonly schema: string
	drop(): Promise<void>
}

/**
 * Creates a schema named after `prefix`, migrated unless `migrated` is `false` (a test of what a
 * database without tables answers). Mirrors `createTestDatabase` of meeko-docs-content, which does
 * not say the schema it makes.
 */
export async function createIsolatedDatabase(prefix: string, options: { readonly migrated?: boolean } = {}): Promise<IsolatedDatabase> {
	const schema = `${prefix}_${process.pid}_${randomBytes(4).toString('hex')}`
	const admin = createDatabase({ connectionString: databaseUrl! })
	await admin.query(`CREATE SCHEMA ${schema}`)
	const db = createDatabase({ connectionString: databaseUrl!, searchPath: schema })
	if (options.migrated !== false) await migrate(db)
	return {
		db,
		schema,
		drop: async () => {
			await db.end()
			await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
			await admin.end()
		},
	}
}
