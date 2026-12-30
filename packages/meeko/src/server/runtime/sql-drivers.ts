import type { SqlAccountChanges, SqlAccountDriver, SqlAccountRow } from '../../auth/account-store'
import type { SqlOneTimeTokenDriver, SqlOneTimeTokenRow } from '../../auth/one-time-tokens'
import type { ApiKeyRecord, ApiKeyStore } from '../api-key-store'
import type { McpOAuthClient, McpOAuthGrant, McpOAuthStore } from '../mcp/oauth-store'
import type { SqlRateLimitRow, SqlSessionDriver, SqlSessionRow } from './session-stores'

import { encodeBase64Url } from './base64url'

/**
 * Resultado mínimo de una consulta SQL: las filas, con las columnas por nombre. `pg`, `postgres.js`
 * o un `Pool` de `@neondatabase/serverless` lo cumplen devolviendo `{ rows }`.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import type { SqlQueryResult } from "@meekojs/meeko/server";
 *
 * const result: SqlQueryResult = { rows: [{ id: "s1", subject_id: "u1" }] };
 * ```
 */
export interface SqlQueryResult {
	/** Filas devueltas, con las columnas por nombre; vacío si la sentencia no devuelve filas. */
	readonly rows: readonly Record<string, unknown>[]
}

/**
 * Cliente SQL mínimo de {@link createSqlDrivers}: ejecuta una sentencia con parámetros posicionales
 * (`$1`, `$2`…) en un dialecto PostgreSQL. Nunca se concatenan valores en `text`.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import type { SqlQuery } from "@meekojs/meeko/server";
 * import { Pool } from "pg";
 *
 * const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 * const query: SqlQuery = (text, params) => pool.query(text, params);
 * ```
 */
export type SqlQuery = (text: string, params: unknown[]) => Promise<SqlQueryResult>

/**
 * Opciones de {@link createSqlDrivers}. Un `Pool` de `pg` las cumple tal cual: `createSqlDrivers(pool)`.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import { createSqlDrivers } from "@meekojs/meeko/server";
 * import { Pool } from "pg";
 *
 * const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 * const sql = createSqlDrivers({ query: (text, params) => pool.query(text, params), close: () => pool.end() });
 * ```
 */
export interface SqlDriversOptions {
	/** Ejecuta una sentencia con sus parámetros y devuelve las filas. */
	readonly query: SqlQuery
	/** Se llama al cerrar un store con `closeDriver`, normalmente para `pool.end()`. */
	readonly close?: () => Promise<void>
}

/**
 * Los drivers que devuelve {@link createSqlDrivers}.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import { SessionManager, SqlSessionStore, createSqlDrivers } from "@meekojs/meeko/server";
 * import type { SqlDrivers } from "@meekojs/meeko/server";
 *
 * const sql: SqlDrivers = createSqlDrivers({ query: (text, params) => pool.query(text, params) });
 * const sessions = new SessionManager({ store: new SqlSessionStore(sql.sessions) });
 * setInterval(() => void sql.deleteExpired(), 60_000);
 * ```
 */
export interface SqlDrivers {
	/**
	 * Driver de {@link SqlSessionStore} con sesiones de usuario (`listBySubject`, `revokeSubject`,
	 * `trimSubject`, `touch`) y `rateLimit`, que comparte el contador de `rateLimit` y de
	 * `enforceRateLimit` entre instancias.
	 */
	readonly sessions: SqlSessionDriver & Required<Pick<SqlSessionDriver, 'rateLimit'>>
	/** Driver de `SqlOneTimeTokenStore`, de `@meekojs/meeko/auth`. */
	readonly oneTimeTokens: SqlOneTimeTokenDriver
	/**
	 * Claves de API de los clientes, en la tabla `meeko_api_keys`, para `apiKeyAuth` y `createApiKey`.
	 * @since 2.0.0
	 */
	readonly apiKeys: ApiKeyStore
	/**
	 * Clientes y accesos de `mcpOAuthServer`, en las tablas `meeko_mcp_clients` y `meeko_mcp_grants`. Cada
	 * acceso nuevo borra los caducados.
	 * @since 2.0.0
	 */
	readonly mcpOAuth: McpOAuthStore
	/**
	 * Driver de `SqlAccountStore`, de `@meekojs/meeko/auth`, en la tabla `meeko_accounts`. Las cuentas no
	 * caducan: `deleteExpired` no las toca.
	 * @since 2.4.0
	 */
	readonly accounts: SqlAccountDriver
	/**
	 * Borra las sesiones caducadas o inactivas, los contadores de `rateLimit` cuya ventana terminó y
	 * los tokens caducados, y devuelve cuántas filas borró en total. Llámelo periódicamente.
	 *
	 * @param now Instante de referencia, en milisegundos desde la época.
	 * @param idleMs Inactividad máxima por defecto de las sesiones (`SessionManager.idleMs`), si la hay.
	 * @throws {RangeError} Si `idleMs` no es un entero positivo.
	 */
	deleteExpired(now?: number, idleMs?: number): Promise<number>
}

/**
 * Esquema de PostgreSQL de las tablas que usan los drivers de {@link createSqlDrivers}
 * (`meeko_sessions`, `meeko_rate_limits`, `meeko_one_time_tokens`; desde `2.0`, `meeko_api_keys`,
 * `meeko_mcp_clients` y `meeko_mcp_grants`, y desde `2.4`, `meeko_accounts`).
 * Cópielo en una migración antes de desplegar, como un archivo `NNN_nombre.sql` de `migrate`
 * (`@meekojs/meeko/postgres`); es idempotente.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import { sqlAuthSchema } from "@meekojs/meeko/server";
 *
 * await pool.query(sqlAuthSchema); // o cópielo en el archivo de migración
 * ```
 */
export const sqlAuthSchema = `CREATE TABLE IF NOT EXISTS meeko_sessions (
  id text PRIMARY KEY,
  family_id text NOT NULL UNIQUE,
  csrf_token text NOT NULL,
  data_json text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  subject_id text,
  last_seen_at bigint,
  idle_ms bigint,
  user_agent text,
  signed_in_at bigint
);
CREATE INDEX IF NOT EXISTS meeko_sessions_expires_at ON meeko_sessions (expires_at);
CREATE INDEX IF NOT EXISTS meeko_sessions_subject_id ON meeko_sessions (subject_id);

CREATE TABLE IF NOT EXISTS meeko_rate_limits (
  key text PRIMARY KEY,
  window_ends_at bigint NOT NULL,
  count integer NOT NULL
);
CREATE INDEX IF NOT EXISTS meeko_rate_limits_window_ends_at ON meeko_rate_limits (window_ends_at);

CREATE TABLE IF NOT EXISTS meeko_one_time_tokens (
  digest text PRIMARY KEY,
  purpose text NOT NULL,
  subject text NOT NULL,
  data_json text,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS meeko_one_time_tokens_subject ON meeko_one_time_tokens (subject, purpose, created_at);
CREATE INDEX IF NOT EXISTS meeko_one_time_tokens_expires_at ON meeko_one_time_tokens (expires_at);

CREATE TABLE IF NOT EXISTS meeko_api_keys (
  id text PRIMARY KEY,
  client text NOT NULL,
  digest text NOT NULL UNIQUE,
  permissions_json text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint,
  last_used_at bigint,
  revoked_at bigint
);
CREATE INDEX IF NOT EXISTS meeko_api_keys_client ON meeko_api_keys (client, created_at);

CREATE TABLE IF NOT EXISTS meeko_mcp_clients (
  id text PRIMARY KEY,
  name text,
  redirect_uris_json text NOT NULL,
  created_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS meeko_mcp_grants (
  id text PRIMARY KEY,
  client_id text NOT NULL,
  user_id text NOT NULL,
  scopes_json text NOT NULL,
  resource text NOT NULL,
  digest text NOT NULL,
  expires_at bigint NOT NULL,
  redirect_uri text,
  code_challenge text,
  access_digest text,
  access_expires_at bigint,
  created_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS meeko_mcp_grants_client_id ON meeko_mcp_grants (client_id);
CREATE INDEX IF NOT EXISTS meeko_mcp_grants_expires_at ON meeko_mcp_grants (expires_at);

CREATE TABLE IF NOT EXISTS meeko_accounts (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text,
  email_verified_at bigint,
  disabled_at bigint,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  extra_json text NOT NULL,
  totp_secret text,
  totp_enabled_at bigint,
  totp_last_used_step bigint,
  recovery_codes_json text
);
`

const SESSION_COLUMNS = 'id, family_id, csrf_token, data_json, created_at, expires_at, subject_id, last_seen_at, idle_ms, user_agent, signed_in_at'
const TOKEN_COLUMNS = 'digest, purpose, subject, data_json, created_at, expires_at'
const API_KEY_COLUMNS = 'id, client, digest, permissions_json, created_at, expires_at, last_used_at, revoked_at'

const ACCOUNT_COLUMNS = 'id, email, password_hash, email_verified_at, disabled_at, created_at, updated_at, extra_json, totp_secret, totp_enabled_at, totp_last_used_step, recovery_codes_json'
/** The column of each field that `SqlAccountDriver.update` may change: the only names that reach its SET. */
const ACCOUNT_CHANGE_COLUMNS: { readonly [K in keyof SqlAccountChanges]-?: string } = {
	passwordHash: 'password_hash',
	emailVerifiedAt: 'email_verified_at',
	disabledAt: 'disabled_at',
	extraJson: 'extra_json',
	totpSecret: 'totp_secret',
	totpEnabledAt: 'totp_enabled_at',
	totpLastUsedStep: 'totp_last_used_step',
	recoveryCodesJson: 'recovery_codes_json',
}

const MCP_GRANT_COLUMNS = 'id, client_id, user_id, scopes_json, resource, digest, expires_at, redirect_uri, code_challenge, access_digest, access_expires_at, created_at'

type Row = Record<string, unknown>

/** `bigint` columns arrive as text from `pg`: a safe integer, or an error. */
function integer(value: unknown, column: string): number {
	const number = Number(value)
	if (!Number.isSafeInteger(number)) throw new TypeError(`SQL column ${column} must be a safe integer`)
	return number
}

function optionalInteger(value: unknown, column: string): number | null {
	return value === null || value === undefined ? null : integer(value, column)
}

function text(value: unknown, column: string): string {
	if (typeof value !== 'string') throw new TypeError(`SQL column ${column} must be text`)
	return value
}

function optionalText(value: unknown, column: string): string | null {
	return value === null || value === undefined ? null : text(value, column)
}

function sessionRow(row: Row): SqlSessionRow {
	return {
		id: text(row.id, 'id'),
		familyId: text(row.family_id, 'family_id'),
		csrfToken: text(row.csrf_token, 'csrf_token'),
		dataJson: text(row.data_json, 'data_json'),
		createdAt: integer(row.created_at, 'created_at'),
		expiresAt: integer(row.expires_at, 'expires_at'),
		subjectId: optionalText(row.subject_id, 'subject_id'),
		lastSeenAt: optionalInteger(row.last_seen_at, 'last_seen_at'),
		idleMs: optionalInteger(row.idle_ms, 'idle_ms'),
		userAgent: optionalText(row.user_agent, 'user_agent'),
		signedInAt: optionalInteger(row.signed_in_at, 'signed_in_at'),
	}
}

function tokenRow(row: Row | undefined): SqlOneTimeTokenRow | undefined {
	if (row === undefined) return undefined
	return {
		digest: text(row.digest, 'digest'),
		purpose: text(row.purpose, 'purpose'),
		subject: text(row.subject, 'subject'),
		dataJson: optionalText(row.data_json, 'data_json'),
		createdAt: integer(row.created_at, 'created_at'),
		expiresAt: integer(row.expires_at, 'expires_at'),
	}
}

function accountRow(row: Row | undefined): SqlAccountRow | undefined {
	if (row === undefined) return undefined
	return {
		id: text(row.id, 'id'),
		email: text(row.email, 'email'),
		passwordHash: optionalText(row.password_hash, 'password_hash'),
		emailVerifiedAt: optionalInteger(row.email_verified_at, 'email_verified_at'),
		disabledAt: optionalInteger(row.disabled_at, 'disabled_at'),
		createdAt: integer(row.created_at, 'created_at'),
		updatedAt: integer(row.updated_at, 'updated_at'),
		extraJson: text(row.extra_json, 'extra_json'),
		totpSecret: optionalText(row.totp_secret, 'totp_secret'),
		totpEnabledAt: optionalInteger(row.totp_enabled_at, 'totp_enabled_at'),
		totpLastUsedStep: optionalInteger(row.totp_last_used_step, 'totp_last_used_step'),
		recoveryCodesJson: optionalText(row.recovery_codes_json, 'recovery_codes_json'),
	}
}

/** A list of texts stored as JSON. A malformed one must not be read as other permissions. */
function textList(value: unknown, column: string): readonly string[] {
	const list: unknown = JSON.parse(text(value, column))
	if (!Array.isArray(list) || !list.every((item) => typeof item === 'string')) throw new TypeError(`SQL column ${column} must be a JSON array of text`)
	return list
}

function apiKeyRecord(row: Row): ApiKeyRecord {
	return {
		id: text(row.id, 'id'),
		client: text(row.client, 'client'),
		digest: text(row.digest, 'digest'),
		permissions: textList(row.permissions_json, 'permissions_json'),
		createdAt: integer(row.created_at, 'created_at'),
		expiresAt: optionalInteger(row.expires_at, 'expires_at') ?? undefined,
		lastUsedAt: optionalInteger(row.last_used_at, 'last_used_at') ?? undefined,
		revokedAt: optionalInteger(row.revoked_at, 'revoked_at') ?? undefined,
	}
}

function mcpClient(row: Row): McpOAuthClient {
	return { id: text(row.id, 'id'), name: optionalText(row.name, 'name') ?? undefined, redirectUris: textList(row.redirect_uris_json, 'redirect_uris_json'), createdAt: integer(row.created_at, 'created_at') }
}

function mcpGrant(row: Row): McpOAuthGrant {
	return {
		id: text(row.id, 'id'),
		clientId: text(row.client_id, 'client_id'),
		userId: text(row.user_id, 'user_id'),
		scopes: textList(row.scopes_json, 'scopes_json'),
		resource: text(row.resource, 'resource'),
		digest: text(row.digest, 'digest'),
		expiresAt: integer(row.expires_at, 'expires_at'),
		redirectUri: optionalText(row.redirect_uri, 'redirect_uri') ?? undefined,
		codeChallenge: optionalText(row.code_challenge, 'code_challenge') ?? undefined,
		accessDigest: optionalText(row.access_digest, 'access_digest') ?? undefined,
		accessExpiresAt: optionalInteger(row.access_expires_at, 'access_expires_at') ?? undefined,
		createdAt: integer(row.created_at, 'created_at'),
	}
}

/** The values of a session row in the column order of `SESSION_COLUMNS`. */
function sessionValues(row: SqlSessionRow): unknown[] {
	return [row.id, row.familyId, row.csrfToken, row.dataJson, row.createdAt, row.expiresAt, row.subjectId ?? null, row.lastSeenAt ?? null, row.idleMs ?? null, row.userAgent ?? null, row.signedInAt ?? null]
}

function sessionsDriver(query: SqlQuery, close: SqlDriversOptions['close']): SqlDrivers['sessions'] {
	const familiesOf = (rows: readonly Row[]) => rows.map((row) => text(row.family_id, 'family_id'))
	return {
		async read(id) {
			const { rows } = await query(`SELECT ${SESSION_COLUMNS} FROM meeko_sessions WHERE id = $1`, [id])
			return rows[0] === undefined ? undefined : sessionRow(rows[0])
		},
		async write(row) {
			// A second id in an active family violates UNIQUE (family_id) and fails; the WHERE stops an id from changing family.
			const { rows } = await query(`INSERT INTO meeko_sessions (${SESSION_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (id) DO UPDATE SET csrf_token = EXCLUDED.csrf_token, data_json = EXCLUDED.data_json, expires_at = EXCLUDED.expires_at, subject_id = EXCLUDED.subject_id, last_seen_at = EXCLUDED.last_seen_at, idle_ms = EXCLUDED.idle_ms, user_agent = EXCLUDED.user_agent, signed_in_at = EXCLUDED.signed_in_at WHERE meeko_sessions.family_id = EXCLUDED.family_id RETURNING id`, sessionValues(row))
			if (rows.length !== 1) throw new Error('Session id cannot change family')
		},
		async remove(id) {
			await query('DELETE FROM meeko_sessions WHERE id = $1', [id])
		},
		async replace(previousId, row, now) {
			// One statement, so it is atomic. A family takes a subject only when it has none.
			const { rows } = await query('UPDATE meeko_sessions SET id = $1, csrf_token = $2, data_json = $3, created_at = $4, expires_at = $5, subject_id = $6, last_seen_at = $7, idle_ms = $8, user_agent = $9, signed_in_at = $10 WHERE id = $11 AND family_id = $12 AND expires_at > $13 AND (subject_id IS NULL OR subject_id IS NOT DISTINCT FROM $6) RETURNING id', [row.id, row.csrfToken, row.dataJson, row.createdAt, row.expiresAt, row.subjectId ?? null, row.lastSeenAt ?? null, row.idleMs ?? null, row.userAgent ?? null, row.signedInAt ?? null, previousId, row.familyId, now])
			return rows.length === 1
		},
		async revokeFamily(familyId) {
			await query('DELETE FROM meeko_sessions WHERE family_id = $1', [familyId])
		},
		async rateLimit(key, windowMs, now): Promise<SqlRateLimitRow> {
			// One statement: a new or ended window restarts at 1; otherwise the count grows and the end stays.
			// The key is the 32-byte digest in base64url, as text, so every client binds it the same way.
			const { rows } = await query('INSERT INTO meeko_rate_limits AS r (key, window_ends_at, count) VALUES ($1, $2::bigint + $3::bigint, 1) ON CONFLICT (key) DO UPDATE SET count = CASE WHEN r.window_ends_at <= $2 THEN 1 ELSE r.count + 1 END, window_ends_at = CASE WHEN r.window_ends_at <= $2 THEN EXCLUDED.window_ends_at ELSE r.window_ends_at END RETURNING count, window_ends_at', [encodeBase64Url(key), now, windowMs])
			const row = rows[0]
			if (row === undefined) throw new Error('SQL rate limit returned no row')
			return { count: integer(row.count, 'count'), windowEndsAt: integer(row.window_ends_at, 'window_ends_at') }
		},
		async listBySubject(subjectId, now) {
			const { rows } = await query(`SELECT ${SESSION_COLUMNS} FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $2`, [subjectId, now])
			return rows.map(sessionRow)
		},
		async revokeSubject(subjectId, exceptFamilyId) {
			// Without an exception, `IS DISTINCT FROM NULL` is true for every row.
			const { rows } = await query('DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id IS DISTINCT FROM $2 RETURNING family_id', [subjectId, exceptFamilyId ?? null])
			return familiesOf(rows)
		},
		async trimSubject(subjectId, max, keepFamilyId, now) {
			// The kept family sorts first, so it counts toward `max` and is never among the deleted rows.
			const { rows } = await query('DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id <> $2 AND family_id IN (SELECT family_id FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $4 ORDER BY (family_id = $2) DESC, COALESCE(last_seen_at, created_at) DESC, created_at DESC OFFSET $3) RETURNING family_id', [subjectId, keepFamilyId, max, now])
			return familiesOf(rows)
		},
		async touch(id, lastSeenAt, now) {
			const { rows } = await query('UPDATE meeko_sessions SET last_seen_at = GREATEST(COALESCE(last_seen_at, 0), $2) WHERE id = $1 AND expires_at > $3 RETURNING id', [id, lastSeenAt, now])
			return rows.length === 1
		},
		...(close === undefined ? {} : { close }),
	}
}

function oneTimeTokensDriver(query: SqlQuery, close: SqlDriversOptions['close']): Required<Pick<SqlOneTimeTokenDriver, 'deleteExpired'>> & SqlOneTimeTokenDriver {
	const matching = 'digest = $1 AND purpose = $2 AND expires_at > $3 AND ($4::text IS NULL OR subject = $4)'
	return {
		async insert(row, maxPending) {
			if (!Number.isSafeInteger(maxPending) || maxPending < 1) throw new RangeError('maxPending must be a positive integer')
			// One statement, so insert and trim are atomic: the DELETE sees the table before the INSERT, so it
			// keeps the `maxPending - 1` newest rows that were already there next to the new one.
			await query('WITH inserted AS (INSERT INTO meeko_one_time_tokens (digest, purpose, subject, data_json, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6)) DELETE FROM meeko_one_time_tokens WHERE subject = $3 AND purpose = $2 AND digest IN (SELECT digest FROM meeko_one_time_tokens WHERE subject = $3 AND purpose = $2 ORDER BY created_at DESC, digest DESC OFFSET $7)', [row.digest, row.purpose, row.subject, row.dataJson, row.createdAt, row.expiresAt, maxPending - 1])
		},
		async consume(digest: string, purpose: string, subject: string | null, now: number) {
			const { rows } = await query(`DELETE FROM meeko_one_time_tokens WHERE ${matching} RETURNING ${TOKEN_COLUMNS}`, [digest, purpose, now, subject])
			return tokenRow(rows[0])
		},
		async find(digest: string, purpose: string, subject: string | null, now: number) {
			const { rows } = await query(`SELECT ${TOKEN_COLUMNS} FROM meeko_one_time_tokens WHERE ${matching}`, [digest, purpose, now, subject])
			return tokenRow(rows[0])
		},
		async revokeSubject(subject, purpose) {
			const { rows } = await query('DELETE FROM meeko_one_time_tokens WHERE subject = $1 AND ($2::text IS NULL OR purpose = $2) RETURNING digest', [subject, purpose])
			return rows.length
		},
		async deleteExpired(now) {
			const { rows } = await query('DELETE FROM meeko_one_time_tokens WHERE expires_at <= $1 RETURNING digest', [now])
			return rows.length
		},
		...(close === undefined ? {} : { close }),
	}
}

function accountsDriver(query: SqlQuery, close: SqlDriversOptions['close']): SqlAccountDriver {
	return {
		async insert(row) {
			// A taken email inserts nothing and returns no row; a repeated id violates the primary key and rejects.
			const { rows } = await query(`INSERT INTO meeko_accounts (${ACCOUNT_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (email) DO NOTHING RETURNING ${ACCOUNT_COLUMNS}`, [row.id, row.email, row.passwordHash, row.emailVerifiedAt, row.disabledAt, row.createdAt, row.updatedAt, row.extraJson, row.totpSecret, row.totpEnabledAt, row.totpLastUsedStep, row.recoveryCodesJson])
			return accountRow(rows[0])
		},
		async findById(id) {
			const { rows } = await query(`SELECT ${ACCOUNT_COLUMNS} FROM meeko_accounts WHERE id = $1`, [id])
			return accountRow(rows[0])
		},
		async findByEmail(email) {
			const { rows } = await query(`SELECT ${ACCOUNT_COLUMNS} FROM meeko_accounts WHERE email = $1`, [email])
			return accountRow(rows[0])
		},
		async update(id, changes, expectedUpdatedAt, now) {
			// One statement, so the comparison with `expectedUpdatedAt` and the change are atomic. The column
			// names come from ACCOUNT_CHANGE_COLUMNS, never from the input; the values are parameters.
			const params: unknown[] = [id, expectedUpdatedAt, now]
			const assignments = ['updated_at = GREATEST($3::bigint, updated_at + 1)']
			for (const [field, column] of Object.entries(ACCOUNT_CHANGE_COLUMNS)) {
				const value = changes[field as keyof SqlAccountChanges]
				if (value === undefined) continue
				params.push(value)
				assignments.push(`${column} = $${params.length}`)
			}
			const { rows } = await query(`UPDATE meeko_accounts SET ${assignments.join(', ')} WHERE id = $1 AND ($2::bigint IS NULL OR updated_at = $2) RETURNING ${ACCOUNT_COLUMNS}`, params)
			return accountRow(rows[0])
		},
		async delete(id) {
			const { rows } = await query('DELETE FROM meeko_accounts WHERE id = $1 RETURNING id', [id])
			return rows.length === 1
		},
		...(close === undefined ? {} : { close }),
	}
}

function apiKeysStore(query: SqlQuery): ApiKeyStore {
	return {
		async insert(record) {
			// A repeated id or digest violates its constraint and rejects.
			await query(`INSERT INTO meeko_api_keys (${API_KEY_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [record.id, record.client, record.digest, JSON.stringify(record.permissions), record.createdAt, record.expiresAt ?? null, record.lastUsedAt ?? null, record.revokedAt ?? null])
		},
		async find(digest) {
			const { rows } = await query(`SELECT ${API_KEY_COLUMNS} FROM meeko_api_keys WHERE digest = $1`, [digest])
			return rows[0] === undefined ? undefined : apiKeyRecord(rows[0])
		},
		async list(client) {
			const { rows } = await query(`SELECT ${API_KEY_COLUMNS} FROM meeko_api_keys WHERE ($1::text IS NULL OR client = $1) ORDER BY created_at, id`, [client ?? null])
			return rows.map(apiKeyRecord)
		},
		async touch(id, at) {
			await query('UPDATE meeko_api_keys SET last_used_at = GREATEST(COALESCE(last_used_at, 0), $2) WHERE id = $1', [id, at])
		},
		async revoke(id, at = Date.now()) {
			const { rows } = await query('UPDATE meeko_api_keys SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL RETURNING id', [id, at])
			return rows.length === 1
		},
	}
}

function mcpOAuthStore(query: SqlQuery): McpOAuthStore {
	return {
		async insertClient(client, maxIdle) {
			await query('INSERT INTO meeko_mcp_clients (id, name, redirect_uris_json, created_at) VALUES ($1, $2, $3, $4)', [client.id, client.name ?? null, JSON.stringify(client.redirectUris), client.createdAt])
			await query('DELETE FROM meeko_mcp_clients WHERE id IN (SELECT c.id FROM meeko_mcp_clients c WHERE NOT EXISTS (SELECT 1 FROM meeko_mcp_grants g WHERE g.client_id = c.id) ORDER BY c.created_at DESC, c.id DESC OFFSET $1)', [maxIdle])
		},
		async findClient(id) {
			const { rows } = await query('SELECT id, name, redirect_uris_json, created_at FROM meeko_mcp_clients WHERE id = $1', [id])
			return rows[0] === undefined ? undefined : mcpClient(rows[0])
		},
		async insertGrant(grant) {
			// Here and not in deleteExpired(), which also runs in applications without this table.
			await query('DELETE FROM meeko_mcp_grants WHERE expires_at <= $1', [grant.createdAt])
			await query(`INSERT INTO meeko_mcp_grants (${MCP_GRANT_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`, [grant.id, grant.clientId, grant.userId, JSON.stringify(grant.scopes), grant.resource, grant.digest, grant.expiresAt, grant.redirectUri ?? null, grant.codeChallenge ?? null, grant.accessDigest ?? null, grant.accessExpiresAt ?? null, grant.createdAt])
		},
		async findGrant(id) {
			const { rows } = await query(`SELECT ${MCP_GRANT_COLUMNS} FROM meeko_mcp_grants WHERE id = $1`, [id])
			return rows[0] === undefined ? undefined : mcpGrant(rows[0])
		},
		async replaceGrant(grant, previousDigest) {
			// One statement: of several exchanges of the same credential, the row lock lets one see its digest.
			const { rows } = await query('UPDATE meeko_mcp_grants SET client_id = $1, user_id = $2, scopes_json = $3, resource = $4, digest = $5, expires_at = $6, redirect_uri = $7, code_challenge = $8, access_digest = $9, access_expires_at = $10 WHERE id = $11 AND digest = $12 RETURNING id', [grant.clientId, grant.userId, JSON.stringify(grant.scopes), grant.resource, grant.digest, grant.expiresAt, grant.redirectUri ?? null, grant.codeChallenge ?? null, grant.accessDigest ?? null, grant.accessExpiresAt ?? null, grant.id, previousDigest])
			return rows.length === 1
		},
		async deleteGrant(id) {
			await query('DELETE FROM meeko_mcp_grants WHERE id = $1', [id])
		},
		async findGrantsByUser(userId) {
			const { rows } = await query(`SELECT ${MCP_GRANT_COLUMNS} FROM meeko_mcp_grants WHERE user_id = $1 ORDER BY created_at DESC, id DESC`, [userId])
			return rows.map(mcpGrant)
		},
	}
}

/**
 * Crea los drivers SQL de las sesiones, los límites de intentos, los tokens de un solo uso, las
 * claves de API, los accesos MCP y, desde `2.4`, las cuentas sobre un cliente mínimo `query(text, params)` de PostgreSQL, sin Redis ni ORM. Las tablas son las de
 * {@link sqlAuthSchema}. Todas las sentencias son parametrizadas y las operaciones que deben ser
 * atómicas (rotar, revocar, contar, canjear) son una sola sentencia.
 *
 * @param options El cliente `query` y, opcionalmente, `close`. Desde `2.0`, también el propio `Pool` de
 * `pg`, que cierras tú.
 * @returns El driver de sesiones, el de tokens, el almacén de claves de API, el de accesos MCP, el de cuentas y `deleteExpired`.
 * @throws {TypeError} Si `query` no es una función.
 * @since 1.18.0
 * @example
 * ```ts
 * // server/runtime.ts
 * import { OneTimeTokens, SqlOneTimeTokenStore } from "@meekojs/meeko/auth";
 * import { SessionManager, SqlSessionStore, createSqlDrivers, defineServerRuntime } from "@meekojs/meeko/server";
 * import { Pool } from "pg";
 *
 * const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 * const sql = createSqlDrivers({ query: (text, params) => pool.query(text, params), close: () => pool.end() });
 *
 * export default defineServerRuntime(({ production, prerendering }) => ({
 *   sessions: new SessionManager({ store: new SqlSessionStore(sql.sessions, { closeDriver: true }), production: production && !prerendering }),
 *   services: { tokens: new OneTimeTokens({ store: new SqlOneTimeTokenStore(sql.oneTimeTokens), production }) },
 * }));
 * ```
 */
export function createSqlDrivers(options: SqlDriversOptions): SqlDrivers {
	const { close } = options
	if (typeof options.query !== 'function') throw new TypeError('createSqlDrivers requires a query function')
	// Called on `options`, so a `pg` pool, whose `query` needs its `this`, works as it is.
	const query: SqlQuery = (text, params) => options.query(text, params)
	const sessions = sessionsDriver(query, close)
	const oneTimeTokens = oneTimeTokensDriver(query, close)
	return {
		sessions,
		oneTimeTokens,
		apiKeys: apiKeysStore(query),
		mcpOAuth: mcpOAuthStore(query),
		accounts: accountsDriver(query, close),
		async deleteExpired(now = Date.now(), idleMs) {
			if (idleMs !== undefined && (!Number.isSafeInteger(idleMs) || idleMs <= 0)) throw new RangeError('Invalid session idle timeout')
			const expired = await query('DELETE FROM meeko_sessions WHERE expires_at <= $1 OR (COALESCE(idle_ms, $2::bigint) IS NOT NULL AND COALESCE(last_seen_at, created_at) + COALESCE(idle_ms, $2::bigint) <= $1) RETURNING id', [now, idleMs ?? null])
			const windows = await query('DELETE FROM meeko_rate_limits WHERE window_ends_at <= $1 RETURNING key', [now])
			const tokens = await oneTimeTokens.deleteExpired(now)
			return expired.rows.length + windows.rows.length + tokens
		},
	}
}
