// What the browser and the server share of the analytics without cookies: the limits, what counts as a
// bot or as personal data, and the ranges that keep a number from being an identifier.

/** Where the browser sends its analytics unless the application says otherwise. */
export const ANALYTICS_PATH = '/api/analytics'

/** Limits of what is accepted and stored. */
export const analyticsLimits = Object.freeze({ path: 512, comment: 2000, params: 8, paramKey: 40, paramValue: 60 })

/** Name of an event or of a parameter: `image_resize`, `cart.add`. */
export const analyticsName = /^[a-z][\w.:-]{0,63}$/

/**
 * Parámetros de un evento. Sólo admite textos y booleanos: un número exacto, como un tamaño en bytes,
 * puede distinguir a una persona, así que se envía su tramo con {@link valueRange}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { valueRange } from "@meekojs/meeko/analytics";
 * import type { EventParams } from "@meekojs/meeko/analytics";
 *
 * const params: EventParams = { format: "webp", lossless: true, width: valueRange(1280, [640, 1920]) };
 * ```
 */
export type EventParams = Readonly<Record<string, string | boolean>>

/**
 * Tramo en el que cae un número, para enviarlo como parámetro de un evento sin su valor exacto.
 *
 * @param value El número.
 * @param limits Los límites entre tramos, de menor a mayor.
 * @returns `"<10"`, `"10-100"` (incluye el 10 y no el 100) o `">=100"`.
 * @throws {RangeError} Sin límites, o si no van de menor a mayor.
 * @since 2.0.0
 * @example
 * ```ts
 * import { trackEvent, valueRange } from "@meekojs/meeko/analytics";
 *
 * trackEvent("csv_import", { rows: valueRange(340, [100, 1000]) }); // rows: "100-1000"
 * ```
 */
export function valueRange(value: number, limits: readonly number[]): string {
	if (!limits.length || limits.some((limit, index) => index > 0 && !(limit > limits[index - 1]!))) throw new RangeError('valueRange needs its limits in ascending order')
	const next = limits.findIndex((limit) => value < limit)
	if (next === 0) return `<${limits[0]}`
	return next === -1 ? `>=${limits.at(-1)}` : `${limits[next - 1]}-${limits[next]}`
}

/**
 * User agents that are evidently not a visitor: crawlers, link previews, monitors and HTTP clients.
 * A browser driven by a test (Playwright's Chrome) is a visitor for this purpose.
 */
const botAgent = /bot\b|bot\/|crawl|spider|slurp|scrap|archiver|facebookexternalhit|embedly|preview|lighthouse|pingdom|uptime|monitor|curl\/|wget\/|python-|httpclient|go-http-client|node-fetch|axios\/|okhttp|java\//i

/**
 * Si una petición no viene, evidentemente, de una persona: sin agente de usuario, con el de un bot,
 * o una precarga o un prerenderizado que quizá nadie vea (`Sec-Purpose`, `Purpose`, `X-Moz`).
 *
 * @param headers Las cabeceras de la petición.
 * @returns `true` si no debe contar.
 * @since 2.0.0
 * @example
 * ```ts
 * import { isBotRequest } from "@meekojs/meeko/analytics";
 *
 * isBotRequest(new Headers({ "user-agent": "Googlebot/2.1" })); // true
 * ```
 */
export function isBotRequest(headers: { get(name: string): string | null }): boolean {
	const agent = headers.get('user-agent')?.trim() ?? ''
	if (!agent || botAgent.test(agent)) return true
	const purpose = `${headers.get('sec-purpose') ?? ''} ${headers.get('purpose') ?? ''} ${headers.get('x-moz') ?? ''}`.toLowerCase()
	return /prefetch|prerender/.test(purpose)
}

/** Things a visitor may write by mistake that are personal data or secrets. */
const sensitivePatterns: readonly RegExp[] = [
	// An email address (a top-level domain of letters, so `meeko@1.8.0` is not one), also as `[at]`.
	/[^\s@]+@[^\s@]+\.[a-z]{2,}(?![\w-])/i,
	/[\w.+-]+\s*[[(]\s*at\s*[\])]\s*[\w-]+\s*(?:\.|[[(]\s*dot\s*[\])])/i,
	// A URL with credentials (`https://user:pass@host`) or with a secret in its query.
	/[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@/i,
	/[?&](?:access_token|api_?key|auth|client_secret|code|key|password|passwd|pwd|secret|sig|signature|token)=/i,
	// An authorization header or its value: `Bearer …`, or `Basic`/`Token` with a key that has digits.
	/\bauthorization\s*:/i,
	/\bbearer\s+\S{8,}/i,
	/\b(?:basic|token)\s+(?=[\w+/=.~-]*\d)[\w+/=.~-]{12,}/i,
	// A JSON Web Token: three base64url parts, the first one a JSON object (`eyJ`).
	/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/,
	// Keys of well-known providers.
	/\b(?:sk|pk|rk)[-_](?:(?:live|test|proj)[-_])?[A-Za-z0-9]{12,}/,
	/\b(?:ghp|gho|ghu|ghs|ghr|github_pat|npm|hf)_[A-Za-z0-9_]{16,}/,
	/\b(?:glpat|xox[abposr])-[\w-]{10,}/,
	/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
	/\bAIza[\w-]{30,}/,
	/-----BEGIN [A-Z ]*PRIVATE KEY-----/,
]

/** Shannon entropy, in bits per character, of `text`. */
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

/**
 * Whether a word looks like a secret: at least 20 characters of a key alphabet (letters, digits and
 * `_-+/=.`), with letters and digits mixed and a high entropy. Names of the API (`createMetricsWriter`)
 * have no digits; a version or a date is short.
 */
function randomLooking(word: string): boolean {
	if (word.length < 20 || !/^[\w+/=.~-]+$/.test(word) || !/\d/.test(word) || !/[a-z]/i.test(word)) return false
	return entropy(word) >= (/^[\da-f-]+$/i.test(word) ? 3 : 3.5)
}

/**
 * Si un texto que escribió una persona parece un dato personal o un secreto pegado por error, y no
 * debe guardarse: un correo, un teléfono, una URL con credenciales, un token, una clave de API, un JWT
 * o cualquier cadena larga de mucha entropía. Es una heurística: reduce el riesgo, no lo elimina.
 *
 * @param text El texto entero, antes de recortarlo.
 * @returns `true` si no debe guardarse.
 * @since 2.0.0
 * @example
 * ```ts
 * import { isSensitiveText } from "@meekojs/meeko/analytics";
 *
 * isSensitiveText("define model"); // false
 * isSensitiveText("ana@example.com"); // true
 * ```
 */
export function isSensitiveText(text: string): boolean {
	if (sensitivePatterns.some((pattern) => pattern.test(text))) return true
	// A phone or card number: a run of digits, spaces, dots, dashes and parentheses with nine digits
	// or more, or seven with a `+` or the spaces and parentheses of a phone. A date or a version
	// (`2026-10-31`, `1.8.0`) is not one.
	for (const run of text.match(/\+?[\d(][\d\s().-]{5,}\d/g) ?? []) {
		const digits = run.replace(/\D/g, '').length
		if (digits >= 9 || (digits >= 7 && /^\+|[\s()]/.test(run))) return true
	}
	return text.split(/[\s"'`,;:<>()[\]{}]+/).some(randomLooking)
}
