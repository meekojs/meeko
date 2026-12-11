// The `env` schema of `defineServerRuntime`: the variables are checked once, before the factory runs,
// so a missing or malformed one stops startup instead of failing the first request that reads it.
// Reports name each variable and never its value, which is often a secret.

import type { Schema } from '../schema'

import { publicIssues } from '../errors'
import { warnOnce } from './env'

/** What a schema message becomes when it would show the received value. */
const maskedMessage = 'invalid value (the schema message is hidden because it contains the value)'

/** Whether `schema` implements Standard Schema v1, so that it can validate the environment. */
export function isEnvSchema(schema: unknown): schema is Schema {
	return typeof (schema as Schema | undefined)?.['~standard']?.validate === 'function'
}

/** The string values a message about `variable` could echo: that variable's, or every one without a path. */
function exposableValues(env: unknown, variable: string): string[] {
	if (!env || typeof env !== 'object') return []
	const record = env as Record<string, unknown>
	const values = variable === '' ? Object.values(record) : [record[variable]]
	return values.flatMap((value) => (typeof value === 'string' && value.trim() !== '' ? [value, value.trim()] : []))
}

/** One line per issue: the variable and the schema message, masked when it contains a value. */
function describeIssues(issues: readonly unknown[], env: unknown): string[] {
	return publicIssues(issues).map(({ path, message }) => {
		const variable = path.split('.')[0] ?? ''
		const safe = exposableValues(env, variable).some((value) => message.includes(value)) ? maskedMessage : message
		return `  - ${variable || '(environment)'}: ${safe}`
	})
}

/**
 * Validates `env` with the `env` schema of `server/runtime.ts` and returns its output. Without the
 * variables, a build that prerenders warns once and keeps the raw environment: its machine rarely
 * holds the production secrets, and it serves no traffic.
 * @throws {Error} Naming each invalid variable, never its value, when not prerendering.
 */
export async function validateServerEnv(schema: Schema, env: unknown, prerendering: boolean): Promise<unknown> {
	const result = await schema['~standard'].validate(env)
	if (!result.issues) return result.value
	const lines = describeIssues(result.issues, env)
	if (prerendering) {
		warnOnce('env:schema:prerender', `[meeko] Las variables de entorno no cumplen el esquema env de server/runtime.ts mientras se prerenderiza; la fábrica recibe el entorno sin validar:\n${lines.join('\n')}`)
		return env
	}
	// Only the lines: the issues keep the received values in `input`, so they are never attached.
	throw new Error(`server/runtime.ts: the environment does not match its env schema:\n${lines.join('\n')}`)
}
