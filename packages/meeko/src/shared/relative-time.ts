const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const DEFAULT_ABSOLUTE_AFTER = 7 * DAY

/**
 * Opciones de {@link formatRelativeTime}.
 *
 * @since 2.11.0
 * @example
 * ```ts
 * import type { RelativeTimeOptions } from "@meekojs/meeko/framework";
 *
 * const options: RelativeTimeOptions = { locale: "es", numeric: "always" };
 * ```
 */
export interface RelativeTimeOptions {
	/** Idioma BCP 47. Por defecto `'en'`: no se lee del documento para que servidor y navegador den el mismo texto. */
	locale?: string
	/** Referencia «ahora». Por defecto `Date.now()`; pásala siempre que el texto deba coincidir entre servidor y navegador. */
	now?: Date | number
	/** Desde esta distancia en ms se escribe la fecha absoluta. Por defecto siete días. */
	absoluteAfter?: number
	/** Formato de la fecha absoluta. Por defecto `{ dateStyle: 'medium' }` en UTC; `timeZone` se puede cambiar aquí. */
	absoluteFormat?: Intl.DateTimeFormatOptions
	/** `numeric` de `Intl.RelativeTimeFormat`: `'auto'` da «ayer», `'always'` da «hace 1 día». */
	numeric?: 'auto' | 'always'
}

/**
 * Escribe una fecha como distancia a «ahora» («hace 5 minutos», «ayer», «dentro de 2 horas») y, pasado
 * `absoluteAfter`, como fecha absoluta. Es una función pura: el resultado sólo depende de sus argumentos
 * (la zona horaria del proceso no interviene; la fecha absoluta se escribe en UTC salvo que
 * `absoluteFormat.timeZone` diga otra), así que con el mismo `now` da el mismo texto en servidor y navegador.
 * Un valor que no es una fecha da una cadena vacía.
 *
 * @param value Fecha, como `Date`, milisegundos o texto que entienda `Date`.
 * @param options Idioma, referencia «ahora» y formato.
 * @returns El texto, o una cadena vacía.
 * @since 2.11.0
 * @example
 * ```ts
 * import { formatRelativeTime } from "@meekojs/meeko/framework";
 *
 * const now = new Date('2026-12-17T12:00:00Z')
 * formatRelativeTime('2026-12-17T11:55:00Z', { locale: 'es', now }) // 'hace 5 minutos'
 * formatRelativeTime('2026-12-16T12:00:00Z', { locale: 'es', now }) // 'ayer'
 * formatRelativeTime('2026-11-01T12:00:00Z', { locale: 'es', now }) // '1 nov 2026'
 * ```
 */
export function formatRelativeTime(value: Date | string | number, options: RelativeTimeOptions = {}): string {
	const { absoluteAfter = DEFAULT_ABSOLUTE_AFTER, absoluteFormat, locale = 'en', now = Date.now(), numeric = 'auto' } = options
	const time = new Date(value).getTime()
	const reference = new Date(now).getTime()
	if (Number.isNaN(time) || Number.isNaN(reference)) return ''

	const distance = time - reference
	const size = Math.abs(distance)
	if (size >= absoluteAfter) return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC', ...absoluteFormat }).format(time)

	const relative = new Intl.RelativeTimeFormat(locale, { numeric })
	if (size < MINUTE) return relative.format(0, 'second')
	if (size < HOUR) return relative.format(Math.round(distance / MINUTE), 'minute')
	if (size < DAY) return relative.format(Math.round(distance / HOUR), 'hour')
	return relative.format(Math.round(distance / DAY), 'day')
}
