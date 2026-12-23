// `bun run --filter meeko-dashboard monitoring:project <name>`: registers an application that reports
// its errors and prints, once, the two variables to set in its environment. Only the SHA-256 of the
// key is stored, so a lost key means a new project.
import { createDatabase, createMonitoringProject } from 'meeko-docs-content/db'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('../', import.meta.url))
if (existsSync(join(app, '.env'))) process.loadEnvFile(join(app, '.env'))

const name = process.argv[2]?.trim().toLowerCase()
if (!name || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(name)) {
	console.error('Uso: bun run --filter meeko-dashboard monitoring:project <nombre>  (minúsculas, números, «.», «_» o «-»; el name de su package.json)')
	process.exit(1)
}
const schema = process.env.DASHBOARD_DATABASE_SCHEMA?.trim()
const db = createDatabase(schema ? { searchPath: schema } : {})
try {
	const project = await createMonitoringProject(db, name)
	const origin = process.env.MEEKO_PUBLIC_ORIGIN?.trim() || 'https://<dashboard>'
	console.log(`Proyecto «${project.name}» creado. Añade a su entorno (la clave no se volverá a mostrar):\n`)
	console.log(`MEEKO_MONITORING_URL=${origin}/api/monitoring/ingest`)
	console.log(`MEEKO_MONITORING_KEY=${project.key}`)
} catch (error) {
	const code = typeof error === 'object' && error !== null && 'code' in error ? (error as { code: unknown }).code : undefined
	console.error(code === '23505' ? `Ya existe un proyecto «${name}».` : code === '42P01' ? 'Faltan las tablas: ejecuta bun run --filter meeko-site db:migrate.' : error)
	process.exitCode = 1
} finally {
	await db.end()
}
