/** Texto que sustituye a cada dato personal que {@link redactPersonalData} elimina. */
export const REDACTED = '[removed]'

const CREDENTIAL_KEYS = 'access_token|api_?key|auth|client_secret|code|key|password|passwd|pwd|secret|sig|signature|token'

/** Patrones de datos personales o secretos que se sustituyen tal cual por {@link REDACTED}. */
const personalDataPatterns: readonly RegExp[] = [
	// URL con credenciales (`https://user:pass@host`) o con query: el resto de la URL va con ella.
	/[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@\S*/gi,
	/[a-z][a-z0-9+.-]*:\/\/[^\s?]*\?\S*/gi,
	// Una query con un secreto, aunque no venga en una URL completa (`?token=…`).
	new RegExp(String.raw`[?&](?:${CREDENTIAL_KEYS})=\S*`, 'gi'),
	// Correo, también ofuscado como `nombre [at] dominio [dot] com`. TLD de letras, así que `meeko@1.8.0` no lo es.
	/[^\s@]+@[^\s@]+\.[a-z]{2,}(?![\w-])/gi,
	/[\w.+-]+\s*[[(]\s*at\s*[\])]\s*[\w-]+(?:\s*(?:\.|[[(]\s*dot\s*[\])])\s*[\w-]+)+/gi,
	// Cabecera de autorización y tokens `Bearer`/`Basic`/`Token` con valor.
	/\bauthorization\s*:\s*\S+(?:\s+\S+)?/gi,
	/\bbearer\s+\S{8,}/gi,
	/\b(?:basic|token)\s+(?=[\w+/=.~-]*\d)[\w+/=.~-]{12,}/gi,
	// JSON Web Token: tres partes base64url, la primera un objeto JSON (`eyJ`).
	/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g,
	// Claves de proveedores conocidos.
	/\b(?:sk|pk|rk)[-_](?:(?:live|test|proj)[-_])?[A-Za-z0-9]{12,}/g,
	/\b(?:ghp|gho|ghu|ghs|ghr|github_pat|npm|hf)_[A-Za-z0-9_]{16,}/g,
	/\b(?:glpat|xox[abposr])-[\w-]{10,}/g,
	/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
	/\bAIza[\w-]{30,}/g,
	/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
]

/** Cantidad de dígitos a partir de la cual una secuencia se trata como teléfono, tarjeta o documento. */
const MIN_SENSITIVE_DIGITS = 9

/** Longitud mínima de una palabra para valorar si parece una clave. */
const MIN_KEY_LENGTH = 20

/** Entropía de Shannon, en bits por carácter, de `text`. */
function entropy(text: string): number {
	const counts = new Map<string, number>()
	for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1)
	let bits = 0
	for (const count of counts.values()) {
		const share = count / text.length
		bits -= share * Math.log2(share)
	}
	return bits
}

/** Si una palabra parece una clave: larga, con letras y dígitos mezclados y de entropía alta. */
function looksLikeKey(word: string): boolean {
	if (word.length < MIN_KEY_LENGTH || !/\d/.test(word) || !/[a-z]/i.test(word)) return false
	return entropy(word) >= (/^[\da-f-]+$/i.test(word) ? 3 : 3.5)
}

/**
 * Sustituye por `[removed]` los datos personales y secretos de un texto libre: correos (también
 * `nombre [at] dominio`), URLs con credenciales o con query, secuencias de 9 o más dígitos (teléfonos,
 * tarjetas, documentos), tokens y claves de API conocidos, JWT, claves privadas y palabras con aspecto
 * de clave (largas, con letras y dígitos y de entropía alta). Úsala antes de guardar texto libre o de
 * enviarlo a una IA.
 *
 * @example
 * ```ts
 * redactPersonalData('Escríbeme a ana@example.com') // 'Escríbeme a [removed]'
 * redactPersonalData('Llama al +591 7123 4567') // 'Llama al [removed]'
 * ```
 */
export function redactPersonalData(text: string): string {
	let result = text
	for (const pattern of personalDataPatterns) result = result.replace(pattern, REDACTED)
	// Teléfono o tarjeta: una racha de dígitos con separadores y al menos `MIN_SENSITIVE_DIGITS` dígitos.
	// Una fecha o una versión (`2026-10-31`, `1.8.0`) tiene menos.
	result = result.replace(/\+?\d[\d\s().-]{5,}\d/g, (run) => (run.replaceAll(/\D/g, '').length >= MIN_SENSITIVE_DIGITS ? REDACTED : run))
	return result.replace(/[\w+/=.~-]{20,}/g, (word) => (looksLikeKey(word) ? REDACTED : word))
}

const MAGNITUDE_UNITS: readonly [number, string][] = [
	[1e12, 'T'],
	[1e9, 'B'],
	[1e6, 'M'],
	[1e3, 'k'],
]

/** Escribe una potencia de diez (`1`, `10`, `100`, `1k`, `10k`…, `1000T`). */
function powerLabel(power: number): string {
	for (const [size, unit] of MAGNITUDE_UNITS) if (power >= size) return `${power / size}${unit}`
	return String(power)
}

/**
 * Devuelve el orden de magnitud de un número como un tramo de potencias de diez, para registrar
 * cuánto sin guardar el valor exacto. `0` es `'0'`, lo menor que 1 es `'<1'` y, desde `1000T`, el tramo
 * es `'1000T+'`. Los negativos llevan `-` delante del tramo de su valor absoluto.
 *
 * @throws {RangeError} Si `value` no es un número finito.
 *
 * @example
 * ```ts
 * magnitudeBucket(25_000) // '10k-100k'
 * magnitudeBucket(7) // '1-10'
 * magnitudeBucket(-250) // '-100-1k'
 * ```
 */
export function magnitudeBucket(value: number): string {
	if (!Number.isFinite(value)) throw new RangeError(`Invalid value ${value}: expected a finite number.`)
	const abs = Math.abs(value)
	if (abs === 0) return '0'
	const sign = value < 0 ? '-' : ''
	if (abs < 1) return `${sign}<1`
	let lower = 1
	while (lower * 10 <= abs && lower < 1e15) lower *= 10
	if (lower >= 1e15 && abs >= 1e15) return `${sign}${powerLabel(1e15)}+`
	return `${sign}${powerLabel(lower)}-${powerLabel(lower * 10)}`
}
