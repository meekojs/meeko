import type { RequestContext } from '../runtime/request-context'
import type { SqlQueryResult } from '../runtime/sql-drivers'
import type { AnalyticsInput } from './input'
import type { AnalyticsRange, AnalyticsSummary } from './summary'

import { activeRouteManifest, matchRoute } from '../../app/runtime/router'
import { analyticsLimits, isBotRequest, isSensitiveText } from '../../shared/analytics'
import { readSummary } from './summary'

const DEFAULT_RETENTION_DAYS = 90
const DEFAULT_MAX_PER_DAY = 2000
const MAX_COMMENTS_PER_DAY = 200

/**
 * Cliente de PostgreSQL de {@link createAnalytics}. El `Pool` de `pg` lo cumple tal cual.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { AnalyticsDatabase } from "@meekojs/meeko/analytics/server";
 * import { Pool } from "pg";
 *
 * const db: AnalyticsDatabase = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
 * ```
 */
export interface AnalyticsDatabase {
	/** Ejecuta una sentencia con sus parámetros posicionales (`$1`, `$2`…). */
	query(text: string, params?: unknown[]): Promise<SqlQueryResult>
}

/**
 * Opciones de {@link createAnalytics}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { AnalyticsOptions } from "@meekojs/meeko/analytics/server";
 *
 * const options: AnalyticsOptions = { events: ["image_resize", "csv_import"], retentionDays: 30 };
 * ```
 */
export interface AnalyticsOptions {
	/**
	 * Página con la que cuenta una ruta, o `null` para no contarla. Sin esta opción es el patrón de la
	 * ruta que la sirve (`/blog/[slug]`), así que ni un identificador de la URL ni una ruta inventada
	 * llegan a la base. Para contar cada artículo, devuelve la ruta sólo si existe y es pública.
	 */
	readonly page?: (path: string) => string | null | Promise<string | null>
	/** Eventos que se aceptan. Sin esta opción, todos, hasta `maxPerDay` combinaciones. */
	readonly events?: readonly string[]
	/**
	 * Días que se guardan los totales diarios y los comentarios. Después, los totales pasan a su mes y
	 * los comentarios se borran. El corte va por meses enteros.
	 *
	 * @defaultValue `90`
	 */
	readonly retentionDays?: number
	/**
	 * Combinaciones distintas de evento y parámetros que se anotan en un día y, aparte, de página y
	 * respuesta. Pasado el tope sólo suman las que ya están: cualquiera puede enviar datos inventados, y
	 * así un evento inventado no quita el sitio a una página. El total de un mes guarda como mucho este
	 * número de eventos, los más frecuentes.
	 *
	 * @defaultValue `2000`
	 */
	readonly maxPerDay?: number
	/** Dónde se avisa de un fallo de la base, una vez hasta que vuelva a responder. Por defecto, `console.warn`. */
	readonly log?: (message: string) => void
}

/**
 * Analítica de una aplicación, creada con {@link createAnalytics}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { Analytics } from "@meekojs/meeko/analytics/server";
 *
 * const thisWeek = (analytics: Analytics) => analytics.summary({ from: "2026-12-07", to: "2026-12-13" });
 * ```
 */
export interface Analytics {
	/**
	 * Handler del endpoint que recibe los datos del navegador. No cuenta los bots ni las precargas, no
	 * guarda nada de quien visita y nunca lanza: si la base falla, se pierde la medida y no la página.
	 */
	readonly collect: (args: { readonly body: AnalyticsInput; readonly context: Pick<RequestContext, 'request'> }) => Promise<void>
	/**
	 * Resume un rango de días.
	 *
	 * @throws {RangeError} Si el rango no es válido o pasa de 400 días.
	 */
	summary(range: AnalyticsRange): Promise<AnalyticsSummary>
	/** Pasa a totales mensuales los días caducados. `collect` ya lo hace una vez al día. */
	compact(): Promise<void>
}

/**
 * Límite de peticiones recomendado para el endpoint de la analítica, por cliente: 120 por minuto.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * // server/api/analytics.post.ts
 * import { analyticsInput, analyticsRateLimit } from "@meekojs/meeko/analytics/server";
 *
 * export default defineApiRoute({ body: analyticsInput, status: 204, rateLimit: analyticsRateLimit, handler: analytics.collect });
 * ```
 */
export const analyticsRateLimit = Object.freeze({ limit: 120, window: '1m' })

/** The pattern of the page that serves `path`, or `null` when no route of the application does. */
const routeOf = (path: string): string | null => matchRoute(activeRouteManifest(), path)?.route.id ?? null

/** The parameters with their keys in order, so the same ones are always the same row. */
const canonical = (params: Readonly<Record<string, string | boolean>>): string => {
	const entries = Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1))
	return entries.length ? JSON.stringify(Object.fromEntries(entries)) : ''
}

function positiveInteger(value: number, name: string): number {
	if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`createAnalytics: ${name} must be a positive integer`)
	return value
}

/**
 * Crea la analítica de una aplicación sobre las tablas de `migrateAnalytics`. Sólo guarda totales por
 * día de páginas, eventos y respuestas, y los comentarios: ni cookies, ni IP, ni agente de usuario, ni
 * identificadores.
 *
 * @param db El cliente de PostgreSQL, como un `Pool` de `pg`.
 * @param options Qué se cuenta y cuánto se guarda.
 * @returns El handler del endpoint y el resumen.
 * @throws {RangeError} Si `retentionDays` o `maxPerDay` no es un entero positivo.
 * @since 2.0.0
 * @example
 * ```ts
 * // server/utils/analytics.ts
 * import { createAnalytics } from "@meekojs/meeko/analytics/server";
 * import { Pool } from "pg";
 *
 * const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
 * export const analytics = createAnalytics(pool, { events: ["image_resize"] });
 * ```
 */
export function createAnalytics(db: AnalyticsDatabase, options: AnalyticsOptions = {}): Analytics {
	const pageOf = options.page ?? routeOf
	const events = options.events && new Set(options.events)
	const retentionDays = positiveInteger(options.retentionDays ?? DEFAULT_RETENTION_DAYS, 'retentionDays')
	const maxPerDay = positiveInteger(options.maxPerDay ?? DEFAULT_MAX_PER_DAY, 'maxPerDay')
	const log = options.log ?? ((message: string) => console.warn(message))
	let failing = false
	let compactedOn = ''

	// Events apart from pages: a visitor makes up events, but not the pages of the application.
	const add = async (kind: 'view' | 'event' | 'helpful' | 'unhelpful', name: string, params = ''): Promise<void> => {
		await db.query(
			`WITH today AS (SELECT (now() AT TIME ZONE 'UTC')::date AS day)
			INSERT INTO meeko_analytics_days AS days (day, kind, name, params, total)
			SELECT day, $1, $2, $3, 1 FROM today
			WHERE EXISTS (SELECT 1 FROM meeko_analytics_days AS known WHERE known.day = today.day AND known.kind = $1 AND known.name = $2 AND known.params = $3)
				OR (SELECT count(*) FROM meeko_analytics_days AS stored WHERE stored.day = today.day AND (stored.kind = 'event') = ($1 = 'event')) < $4
			ON CONFLICT (day, kind, name, params) DO UPDATE SET total = days.total + 1`,
			[kind, name, params, maxPerDay],
		)
	}

	const addComment = async (page: string, helpful: boolean, comment: string): Promise<void> => {
		await db.query(
			`WITH today AS (SELECT (now() AT TIME ZONE 'UTC')::date AS day)
			INSERT INTO meeko_analytics_comments (day, page, helpful, comment) SELECT day, $1, $2, $3 FROM today
			WHERE (SELECT count(*) FROM meeko_analytics_comments AS stored WHERE stored.day = today.day) < $4`,
			[page, helpful, comment, MAX_COMMENTS_PER_DAY],
		)
	}

	const compact = async (): Promise<void> => {
		// Whole months, so a month is either in the days or in the months, never in both. The months are
		// kept for good, so the made-up events of each day must not add up in them.
		const expired = "date_trunc('month', (now() AT TIME ZONE 'UTC')::date - $1::integer)::date"
		await db.query(
			`WITH moved AS (
				DELETE FROM meeko_analytics_days WHERE day < ${expired} RETURNING *
			), totals AS (
				SELECT date_trunc('month', day)::date AS month, kind, name, params, sum(total) AS total FROM moved GROUP BY 1, 2, 3, 4
			), ranked AS (
				SELECT *, row_number() OVER (PARTITION BY month, kind ORDER BY total DESC, name, params) AS place FROM totals
			)
			INSERT INTO meeko_analytics_months AS months (month, kind, name, params, total)
			SELECT month, kind, name, params, total FROM ranked WHERE kind <> 'event' OR place <= $2 ORDER BY month, kind, name, params
			ON CONFLICT (month, kind, name, params) DO UPDATE SET total = months.total + excluded.total`,
			[retentionDays, maxPerDay],
		)
		await db.query(`DELETE FROM meeko_analytics_comments WHERE day < ${expired}`, [retentionDays])
	}

	const store = async (input: AnalyticsInput): Promise<void> => {
		if (input.kind === 'event') {
			const sensitive = Object.values(input.params).some((value) => typeof value === 'string' && isSensitiveText(value))
			if (!sensitive && (!events || events.has(input.name))) await add('event', input.name, canonical(input.params))
			return
		}
		const page = await pageOf(input.path)
		if (page === null || page.length > analyticsLimits.path) return
		if (input.kind === 'view') return add('view', page)
		await add(input.helpful ? 'helpful' : 'unhelpful', page)
		if (input.comment && !isSensitiveText(input.comment)) await addComment(page, input.helpful, input.comment)
	}

	return {
		async collect({ body, context }) {
			if (isBotRequest(context.request.headers)) return
			try {
				await store(body)
				const today = new Date().toISOString().slice(0, 10)
				if (compactedOn !== today) {
					compactedOn = today
					await compact()
				}
				if (failing) log('[meeko] La base de la analítica vuelve a responder.')
				failing = false
			} catch (error) {
				// Only the name: the message of a driver may carry the values of the statement.
				if (!failing) log(`[meeko] No se pudo guardar una medida de la analítica (${error instanceof Error ? error.name : typeof error}); se ignora.`)
				failing = true
			}
		},
		summary: (range) => readSummary(db, range),
		compact,
	}
}
