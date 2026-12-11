/**
 * Política `Content-Security-Policy` por directiva: cada clave es el nombre de una directiva
 * (`"script-src"`) y su valor, la lista de fuentes tal como se escriben en la cabecera
 * (`"'self'"`, `"https://cdn.example"`). Una lista vacía escribe la directiva sin fuentes, como
 * `upgrade-insecure-requests`.
 *
 * @since 1.3.0
 * @example
 * ```ts
 * import type { ContentSecurityPolicy } from "@meekojs/meeko/server";
 *
 * const policy: ContentSecurityPolicy = {
 *   "default-src": ["'self'"],
 *   "script-src": ["'self'"],
 *   "object-src": ["'none'"],
 *   "base-uri": ["'none'"],
 * };
 * ```
 * @see https://meekojs.com/docs/framework#csp-con-hashes
 */
export type ContentSecurityPolicy = Readonly<Record<string, readonly string[]>>

const directiveName = /^[a-z][a-z0-9-]*$/
/** A source is one token: no whitespace, no `;` (directive separator) or `,` (policy separator). */
const sourceToken = /^[^\s;,]+$/
/** `'sha256-<base64>'`, `'sha384-…'` or `'sha512-…'`. */
export const hashSource = /^'sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}'$/

/**
 * Construye el valor de la cabecera `Content-Security-Policy` a partir de una política y de los
 * hashes de los scripts en línea que ejecutan las páginas (como los de
 * `PrerenderIndex.pages[ruta].scriptHashes`). Los hashes se añaden a `script-src`, sin repetir
 * fuentes; si la política no tiene `script-src`, se crea con las fuentes de `default-src`, para
 * que los hashes no restrinjan más que la política. Sin `script-src` ni `default-src`, los
 * scripts ya están permitidos y los hashes no se añaden.
 *
 * Con hashes en `script-src`, el navegador ignora `'unsafe-inline'` de esa directiva. Desde `1.7`,
 * si la política tiene `script-src-elem`, los hashes van a esa directiva, que es la que rige los
 * elementos `<script>`.
 *
 * Desde `1.4`, `styleHashes` (como `PrerenderIndex.pages[ruta].styleHashes`) permite igual los
 * `<style>` en línea, como el del tema de `<MeekoThemeToggle>` y los de los componentes: van a
 * `style-src-elem` si la política la tiene, si no a `style-src`, o a una copia de `default-src`.
 * Si esa directiva ya admite `'unsafe-inline'` no se añaden, porque con un hash el navegador
 * ignoraría `'unsafe-inline'` y bloquearía los atributos `style="…"`, que ningún hash permite.
 *
 * @param policy Directivas y fuentes de la política.
 * @param scriptHashes Fuentes `'sha256-…'` (o `sha384`/`sha512`) de los scripts en línea.
 * @param styleHashes Fuentes `'sha256-…'` (o `sha384`/`sha512`) de los `<style>` en línea; desde `1.4`.
 * @returns El valor de la cabecera, con las directivas en el orden de `policy`.
 * @throws {TypeError} Si un nombre de directiva, una fuente o un hash no son válidos.
 * @since 1.3.0
 * @example
 * ```ts
 * import { contentSecurityPolicy } from "@meekojs/meeko/server";
 *
 * const header = contentSecurityPolicy(
 *   { "default-src": ["'self'"], "object-src": ["'none'"] },
 *   ["'sha256-B2yPHKaXnvFWtRChIbabYmUBFZdVfKKXHbWtWidDVF8='"],
 * );
 * // "default-src 'self'; object-src 'none'; script-src 'self' 'sha256-B2yP…'"
 * ```
 * @see https://meekojs.com/docs/framework#csp-con-hashes
 */
export function contentSecurityPolicy(policy: ContentSecurityPolicy, scriptHashes: readonly string[] = [], styleHashes: readonly string[] = []): string {
	if (!policy || typeof policy !== 'object' || Array.isArray(policy)) throw new TypeError('contentSecurityPolicy: the policy must be an object of directives')
	for (const hash of scriptHashes) {
		if (typeof hash !== 'string' || !hashSource.test(hash)) throw new TypeError(`contentSecurityPolicy: invalid script hash ${JSON.stringify(hash)}`)
	}
	for (const hash of styleHashes) {
		if (typeof hash !== 'string' || !hashSource.test(hash)) throw new TypeError(`contentSecurityPolicy: invalid style hash ${JSON.stringify(hash)}`)
	}
	const directives = new Map<string, string[]>()
	for (const [name, sources] of Object.entries(policy)) {
		if (!directiveName.test(name)) throw new TypeError(`contentSecurityPolicy: invalid directive name ${JSON.stringify(name)}`)
		if (!Array.isArray(sources)) throw new TypeError(`contentSecurityPolicy: ${name} must be an array of sources`)
		for (const source of sources as readonly unknown[]) {
			if (typeof source !== 'string' || !sourceToken.test(source)) throw new TypeError(`contentSecurityPolicy: invalid source ${JSON.stringify(source)} in ${name}`)
		}
		directives.set(name, [...sources])
	}
	if (scriptHashes.length) {
		// `<script>` elements follow script-src-elem when the policy has it, else script-src, else default-src.
		const name = directives.has('script-src-elem') ? 'script-src-elem' : 'script-src'
		const base = directives.get(name) ?? directives.get('default-src')
		if (base) {
			// The hashes allow inline scripts; a directive copied from default-src keeps what it allowed.
			directives.set(name, [...new Set([...base, ...scriptHashes])])
		}
	}
	if (styleHashes.length) {
		// `<style>` elements follow style-src-elem when the policy has it, else style-src, else default-src.
		const name = directives.has('style-src-elem') ? 'style-src-elem' : 'style-src'
		const base = directives.get(name) ?? directives.get('default-src')
		// With a hash the browser ignores 'unsafe-inline', which also allows the style attributes.
		if (base && !base.some((source) => source.toLowerCase() === "'unsafe-inline'")) {
			directives.set(name, [...new Set([...base, ...styleHashes])])
		}
	}
	return [...directives].map(([name, sources]) => [name, ...sources].join(' ')).join('; ')
}

/**
 * Cabeceras de seguridad de una página (`definePage({ headers })`), que se aplican a su documento
 * en `meeko dev`, en producción y al servir su HTML prerenderizado.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import { definePage } from "@meekojs/meeko/framework";
 *
 * export const route = definePage({
 *   headers: {
 *     frameAncestors: "none",
 *     contentSecurityPolicy: { "form-action": ["https://pay.example"] },
 *   },
 * });
 * ```
 * @see https://meekojs.com/docs/framework#csp-con-hashes
 */
export interface PageHeaders {
	/**
	 * Directivas que la página añade a `server.contentSecurityPolicy`: amplían la política global y
	 * nunca la sustituyen. Cada fuente se suma a las de su directiva; una directiva de carga (`*-src`)
	 * que la política global no tiene parte de las fuentes de la que la sustituiría en el navegador
	 * (`script-src` o `default-src`, por ejemplo), y otra directiva se añade tal cual. `'none'` deja
	 * paso a las fuentes añadidas. El nonce o los hashes de la página se siguen añadiendo después. Sin
	 * política global (como en `meeko dev`) no hay nada que ampliar y no se aplica. `frame-ancestors`
	 * se declara con `frameAncestors`.
	 */
	readonly contentSecurityPolicy?: ContentSecurityPolicy
	/**
	 * Quién puede mostrar la página en un `<iframe>`: `"none"` (nadie), `"self"` (el mismo origen) o la
	 * lista de fuentes de `frame-ancestors` tal como se escriben en la cabecera
	 * (`["'self'", "https://partner.example"]`). Sustituye la directiva `frame-ancestors` de la
	 * política global sólo en esta página, más estricta o más amplia, y se aplica también sin
	 * política global. `"none"` y `"self"` añaden además `X-Frame-Options: DENY` o `SAMEORIGIN`; una
	 * lista con otros orígenes no tiene equivalente y no lo añade (los navegadores que entienden
	 * `frame-ancestors` ignoran `X-Frame-Options`).
	 */
	readonly frameAncestors?: 'none' | 'self' | readonly string[]
}

/** `headers` of route options, validated: what the page handler applies to its documents. */
export interface ResolvedPageHeaders {
	readonly contentSecurityPolicy?: ContentSecurityPolicy
	readonly frameAncestors?: readonly string[]
	readonly frameOptions?: 'DENY' | 'SAMEORIGIN'
}

/**
 * Validates `headers` of route options, naming `label` in the errors; `undefined` without them.
 *
 * @throws {TypeError} If a field is unknown, a source is not valid, `frame-ancestors` is declared
 * in `contentSecurityPolicy` or `'none'` is combined with other frame ancestors.
 */
export function resolvePageHeaders(value: unknown, label: string): ResolvedPageHeaders | undefined {
	if (value === undefined) return undefined
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label}: headers must be an object like { frameAncestors, contentSecurityPolicy }`)
	const headers = value as Record<string, unknown>
	for (const key of Object.keys(headers)) {
		if (key !== 'frameAncestors' && key !== 'contentSecurityPolicy') throw new TypeError(`${label}: headers has an unknown field ${key}`)
	}
	const policy = headers.contentSecurityPolicy as ContentSecurityPolicy | undefined
	if (policy !== undefined) {
		// The same checks as the global policy, with the same messages.
		contentSecurityPolicy(policy)
		// One way to declare the framing: it replaces the global directive and sets X-Frame-Options.
		if (Object.hasOwn(policy, 'frame-ancestors')) throw new TypeError(`${label}: use headers.frameAncestors instead of frame-ancestors in headers.contentSecurityPolicy`)
	}
	const frame = headers.frameAncestors
	let frameAncestors: readonly string[] | undefined
	if (frame === 'none' || frame === 'self') frameAncestors = [`'${frame}'`]
	else if (frame !== undefined) {
		if (!Array.isArray(frame) || !frame.length) throw new TypeError(`${label}: headers.frameAncestors must be "none", "self" or a list of sources`)
		for (const source of frame as readonly unknown[]) {
			if (typeof source !== 'string' || !sourceToken.test(source)) throw new TypeError(`${label}: invalid source ${JSON.stringify(source)} in headers.frameAncestors`)
			// Unquoted, `self` is a host named self.
			if (source === 'none' || source === 'self') throw new TypeError(`${label}: write "'${source}'" with its quotes in headers.frameAncestors`)
		}
		if (frame.length > 1 && frame.some((source: string) => source.toLowerCase() === "'none'")) throw new TypeError(`${label}: 'none' cannot be combined with other sources in headers.frameAncestors`)
		frameAncestors = [...(frame as readonly string[])]
	}
	const only = frameAncestors?.length === 1 ? frameAncestors[0]!.toLowerCase() : undefined
	const frameOptions = only === "'none'" ? 'DENY' : only === "'self'" ? 'SAMEORIGIN' : undefined
	return {
		...(policy ? { contentSecurityPolicy: policy } : {}),
		...(frameAncestors ? { frameAncestors } : {}),
		...(frameOptions ? { frameOptions } : {}),
	}
}
