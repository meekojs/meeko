import type { EventParams } from '../../shared/analytics'
import type { Schema } from '../../shared/schema'

import { analyticsLimits, analyticsName } from '../../shared/analytics'

/**
 * Lo que envía el navegador: la vista de una página, un evento o una respuesta de «¿Te ha sido útil?».
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { AnalyticsInput } from "@meekojs/meeko/analytics/server";
 *
 * const view: AnalyticsInput = { kind: "view", path: "/pricing" };
 * ```
 */
export type AnalyticsInput =
	| {
			/** La vista de una página. */
			readonly kind: 'view'
			/** Ruta de la página, sin query ni fragmento. */
			readonly path: string
	  }
	| {
			/** Un evento de `trackEvent`. */
			readonly kind: 'event'
			/** Nombre del evento. */
			readonly name: string
			/** Parámetros del evento; vacío si no tiene. */
			readonly params: EventParams
	  }
	| {
			/** Una respuesta de `sendFeedback`. */
			readonly kind: 'feedback'
			/** Ruta de la página, sin query ni fragmento. */
			readonly path: string
			/** Si la página ayudó. */
			readonly helpful: boolean
			/** Comentario, o una cadena vacía. */
			readonly comment: string
	  }

type Fields = Readonly<Record<string, unknown>>

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A path of the application, without its query and its fragment, which may carry personal data. */
function pathOf(value: unknown): string | undefined {
	if (typeof value !== 'string' || !value.startsWith('/') || value.length > analyticsLimits.path) return undefined
	return /[?#\s\p{Cc}]/u.test(value) ? undefined : value
}

/** A control character other than a tab or a line break. PostgreSQL refuses a NUL, and JSON makes the rest six times longer. */
const hasControls = (text: string): boolean => /[^\P{Cc}\t\n\r]/u.test(text)

const validParam = ([key, value]: [string, unknown]): boolean => key.length <= analyticsLimits.paramKey && analyticsName.test(key) && (typeof value === 'boolean' || (typeof value === 'string' && value !== '' && value.length <= analyticsLimits.paramValue && !hasControls(value)))

/** The input with only its known fields, or the name of the field that is wrong. */
function parse(value: unknown): AnalyticsInput | string {
	if (!isRecord(value)) return 'kind'
	if (value.kind === 'event') {
		const params = value.params ?? {}
		if (typeof value.name !== 'string' || !analyticsName.test(value.name)) return 'name'
		if (!isRecord(params) || Object.keys(params).length > analyticsLimits.params || !Object.entries(params).every(validParam)) return 'params'
		return { kind: 'event', name: value.name, params: params as EventParams }
	}
	if (value.kind !== 'view' && value.kind !== 'feedback') return 'kind'
	const path = pathOf(value.path)
	if (path === undefined) return 'path'
	if (value.kind === 'view') return { kind: 'view', path }
	const comment = value.comment ?? ''
	if (typeof value.helpful !== 'boolean') return 'helpful'
	if (typeof comment !== 'string' || comment.length > analyticsLimits.comment || hasControls(comment)) return 'comment'
	return { kind: 'feedback', path, helpful: value.helpful, comment: comment.trim() }
}

/**
 * Esquema del cuerpo del endpoint de la analítica: descarta los campos que no conoce y rechaza una
 * ruta con query, un nombre mal formado o un texto demasiado largo.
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
export const analyticsInput: Schema<unknown, AnalyticsInput> = {
	'~standard': {
		version: 1,
		validate: (value) => {
			const input = parse(value)
			return typeof input === 'string' ? { issues: [{ message: `Invalid ${input}`, path: [input] }] } : { value: input }
		},
	},
}
