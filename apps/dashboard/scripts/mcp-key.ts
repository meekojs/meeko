// `pnpm -F meeko-dashboard run mcp:key create <name> [read|propose|publish|errors]`, `list` or
// `revoke <id>`: the keys of the MCP servers, the one of the documentation and the one of the errors.
// A key is printed once: only its SHA-256 is stored.
import { createApiKey } from '@meekojs/meeko/server'
import { createDatabase } from 'meeko-docs-content/db'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { docsKeyPrefix, docsLevels } from '../server/dashboard/docs-mcp'
import { errorsKeyPrefix, errorsPermission } from '../server/dashboard/errors-mcp'
import { mcpKeys } from '../server/dashboard/mcp-shared'

interface Access {
	readonly permissions: readonly string[]
	readonly prefix: string
	/** The name of the server in Claude Code. */
	readonly server: string
	readonly path: string
}

const docsAccess = { prefix: docsKeyPrefix, server: 'meeko-docs-admin', path: '/api/docs/mcp' } as const
/** What each level opens: the documentation ones never open the errors, nor the other way round. */
const levels: Readonly<Record<string, Access>> = {
	...Object.fromEntries(Object.entries(docsLevels).map(([level, permissions]) => [level, { ...docsAccess, permissions }])),
	errors: { prefix: errorsKeyPrefix, server: 'meeko-errors', path: '/api/mcp', permissions: [errorsPermission] },
}

const app = fileURLToPath(new URL('../', import.meta.url))
if (existsSync(join(app, '.env'))) process.loadEnvFile(join(app, '.env'))

const [action, value = '', level = 'read'] = process.argv.slice(2)
const access = Object.hasOwn(levels, level) ? levels[level] : undefined
if (!(action === 'list' || (action === 'revoke' && value) || (action === 'create' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value) && access))) {
	console.error(`Uso: pnpm -F meeko-dashboard run mcp:key create <nombre> [${Object.keys(levels).join('|')}] | list | revoke <id>`)
	process.exit(1)
}
const schema = process.env.DASHBOARD_DATABASE_SCHEMA?.trim()
const db = createDatabase(schema ? { searchPath: schema } : {})
const keys = mcpKeys(db)
try {
	if (action === 'list') {
		for (const key of await keys.list()) console.log([key.id, key.client, key.permissions.join(' '), key.revokedAt ? 'revocada' : 'activa', key.lastUsedAt ? `último uso ${new Date(key.lastUsedAt).toISOString()}` : 'sin usar'].join(' | '))
	} else if (action === 'revoke') {
		console.log((await keys.revoke(value)) ? 'Clave revocada.' : 'No hay ninguna clave activa con ese id.')
	} else if (access) {
		const { key, record } = await createApiKey(keys, { client: value, prefix: access.prefix, permissions: access.permissions })
		const origin = process.env.MEEKO_PUBLIC_ORIGIN?.trim() || 'https://<dashboard>'
		console.log(`Clave de «${value}» creada (id ${record.id}, ${record.permissions.join(' ')}). No se volverá a mostrar:\n`)
		console.log(`claude mcp add --scope user --transport http ${access.server} ${origin}${access.path} --header "Authorization: Bearer ${key}"`)
	}
} catch (error) {
	const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
	console.error(code === '42P01' ? 'Falta la tabla de claves: ejecuta pnpm -F meeko-site run db:migrate.' : error)
	process.exitCode = 1
} finally {
	await db.end()
}
