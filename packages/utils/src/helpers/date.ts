const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Convierte un día `YYYY-MM-DD` en la medianoche UTC de ese día.
 *
 * @throws {RangeError} Si el texto no es un día real del calendario.
 */
function parseDay(day: string): Date {
	const match = DAY_PATTERN.exec(day)
	if (match) {
		const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])]
		const parsed = new Date(Date.UTC(year, month - 1, date))
		if (parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === date) return parsed
	}
	throw new RangeError(`Invalid day "${day}": expected a real date as YYYY-MM-DD.`)
}

/**
 * Formatea un día `YYYY-MM-DD` sin que la zona horaria lo desplace: lo lee como medianoche UTC y lo
 * formatea con `timeZone: 'UTC'`. Sirve para columnas de solo fecha (`date`, `@db.Date`).
 *
 * @param day Día en formato `YYYY-MM-DD`.
 * @param locale Código de idioma de `Intl` (por ejemplo `'es'`).
 * @param options Opciones de `Intl.DateTimeFormat`; `timeZone` siempre se fuerza a `'UTC'`.
 * @throws {RangeError} Si `day` no es un día real del calendario.
 *
 * @example
 * ```ts
 * formatDay('2026-12-08', 'es', { day: 'numeric', month: 'short' }) // '8 dic'
 * ```
 */
export function formatDay(day: string, locale: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions): string {
	return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(parseDay(day))
}

/**
 * Devuelve el día actual en una zona horaria, como `YYYY-MM-DD`.
 *
 * @param timeZone Zona IANA (por ejemplo `'America/La_Paz'`).
 * @param now Instante de referencia; por defecto, ahora.
 *
 * @example
 * ```ts
 * todayIn('America/La_Paz') // '2026-12-08'
 * ```
 */
export function todayIn(timeZone: string, now: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-CA', { day: '2-digit', month: '2-digit', timeZone, year: 'numeric' }).format(now)
}
