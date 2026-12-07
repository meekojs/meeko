// Loads apps/dashboard/.env when the environment has no DATABASE_URL. A test imports it before
// anything that reads the variable at load time, such as the support of meeko-docs-content.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = fileURLToPath(new URL('../../', import.meta.url))
if (!process.env.DATABASE_URL && existsSync(join(app, '.env'))) process.loadEnvFile(join(app, '.env'))
