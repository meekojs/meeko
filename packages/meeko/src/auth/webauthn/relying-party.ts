/**
 * Configuración de la parte confiante (_relying party_) de WebAuthn (desde `1.15`): el dominio al
 * que quedan ligadas las passkeys y los orígenes exactos que pueden usarlas.
 *
 * `id` (el RP ID) es un dominio sin esquema ni puerto, como `example.com`. El host de cada origen de
 * `origins` debe ser `id` o un subdominio suyo: así una passkey de `example.com` sirve en
 * `https://example.com` y en `https://admin.example.com`, pero nunca en otro sitio. Es la base de
 * la resistencia al _phishing_: el navegador firma el origen real y el autenticador sólo usa la
 * credencial para su RP ID.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnRelyingPartyOptions } from "@meekojs/meeko/auth";
 *
 * const options: WebAuthnRelyingPartyOptions = {
 *   id: "example.com",
 *   name: "Example",
 *   origins: ["https://example.com", "https://admin.example.com"],
 * };
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export interface WebAuthnRelyingPartyOptions {
	/**
	 * RP ID: un dominio en minúsculas y ASCII (punycode para los IDN), sin esquema, puerto ni punto
	 * final; `localhost` en desarrollo. No puede ser una IP. No lo cambie después de registrar
	 * passkeys: quedan ligadas a él.
	 */
	readonly id: string
	/** Nombre que el navegador y el gestor de passkeys muestran al usuario, como `"Example"`. */
	readonly name: string
	/**
	 * Orígenes exactos (esquema, host y puerto, sin ruta ni barra final) donde se completan las
	 * ceremonias. Su host es `id` o un subdominio suyo. Deben ser `https:`, salvo `http://localhost`
	 * y `http://*.localhost` en desarrollo. Admite también orígenes de apps Android
	 * (`android:apk-key-hash:…`), que se comparan tal cual.
	 */
	readonly origins: readonly string[]
	/**
	 * Orígenes `https:` de otros dominios registrables que usan las mismas passkeys mediante
	 * _related origin requests_ (WebAuthn nivel 3), como `https://example.de`. Se aceptan sin la
	 * regla de sufijo, así que el navegador sólo los permite si `https://<id>/.well-known/webauthn`
	 * los lista. Por defecto, ninguno.
	 */
	readonly relatedOrigins?: readonly string[] | undefined
	/**
	 * Orígenes de nivel superior que pueden incrustar la ceremonia en un `iframe` de otro origen
	 * (`crossOrigin: true` en `clientDataJSON`). Por defecto, ninguno: una ceremonia en un iframe de
	 * otro origen se rechaza con `WEBAUTHN_CROSS_ORIGIN`.
	 */
	readonly topOrigins?: readonly string[] | undefined
}

/**
 * Parte confiante ya validada por {@link defineWebAuthnRelyingParty}: los mismos campos, congelados
 * y normalizados.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";
 * import type { WebAuthnRelyingParty } from "@meekojs/meeko/auth";
 *
 * export const relyingParty: WebAuthnRelyingParty = defineWebAuthnRelyingParty({
 *   id: "example.com",
 *   name: "Example",
 *   origins: ["https://example.com"],
 * });
 * ```
 */
export interface WebAuthnRelyingParty {
	/** RP ID validado. */
	readonly id: string
	/** Nombre visible. */
	readonly name: string
	/** Orígenes exactos permitidos, con su host bajo `id`. */
	readonly origins: readonly string[]
	/** Orígenes relacionados de otros dominios. */
	readonly relatedOrigins: readonly string[]
	/** Orígenes de nivel superior que pueden incrustar la ceremonia. */
	readonly topOrigins: readonly string[]
}

const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const androidOriginPattern = /^android:apk-key-hash:[A-Za-z0-9_-]{43}$/
const maxNameLength = 256

const normalized = new WeakMap<object, WebAuthnRelyingParty>()

function isIpLike(host: string): boolean {
	return /^[0-9.]+$/.test(host) || host.includes(':')
}

function checkRpId(id: unknown): string {
	if (typeof id !== 'string' || id.length === 0 || id.length > 253) throw new TypeError('WebAuthn RP ID must be a domain name')
	if (id !== id.toLowerCase() || id.endsWith('.') || isIpLike(id)) throw new TypeError('WebAuthn RP ID must be a lowercase domain name without a trailing dot, not an IP address')
	if (!id.split('.').every((label) => labelPattern.test(label))) throw new TypeError('WebAuthn RP ID must be an ASCII domain name (use punycode for IDNs)')
	// A bare TLD can never be an RP ID; the browser also refuses public suffixes such as `co.uk`.
	if (id !== 'localhost' && !id.includes('.')) throw new TypeError('WebAuthn RP ID must be a registrable domain or localhost')
	return id
}

function isLocalhost(host: string): boolean {
	return host === 'localhost' || host.endsWith('.localhost')
}

function parseWebOrigin(origin: unknown, kind: string): URL {
	if (typeof origin !== 'string') throw new TypeError(`WebAuthn ${kind} must be strings`)
	let url: URL
	try {
		url = new URL(origin)
	} catch {
		throw new TypeError(`Invalid WebAuthn ${kind.replace(/s$/, '')}: ${origin}`)
	}
	if (url.origin !== origin) throw new TypeError(`WebAuthn ${kind} must be exact origins such as https://example.com, without a path or trailing slash: ${origin}`)
	if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalhost(url.hostname))) throw new TypeError(`WebAuthn ${kind} must use https (http only for localhost): ${origin}`)
	return url
}

function hostUnder(host: string, rpId: string): boolean {
	return host === rpId || host.endsWith(`.${rpId}`)
}

function originList(value: unknown, kind: string): readonly string[] {
	if (value === undefined) return Object.freeze([])
	if (!Array.isArray(value)) throw new TypeError(`WebAuthn ${kind} must be an array`)
	return Object.freeze([...new Set(value as unknown[])] as string[])
}

/**
 * Valida y congela la configuración de la parte confiante (desde `1.15`). Las funciones de WebAuthn
 * también aceptan el objeto sin pasar por aquí y lo validan la primera vez, pero declararla en un
 * módulo compartido detiene el arranque ante un error en lugar de fallar en la primera ceremonia.
 *
 * @param options RP ID, nombre y orígenes permitidos.
 * @returns La configuración validada, congelada.
 * @throws {TypeError} Si el RP ID no es un dominio válido, si un origen no es exacto, no es HTTPS
 * (salvo `localhost`) o su host no es el RP ID ni un subdominio suyo, o si un origen relacionado o
 * de nivel superior no es un origen HTTPS exacto.
 * @since 1.15.0
 * @example
 * ```ts
 * // server/lib/passkeys.ts
 * import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";
 *
 * export const relyingParty = defineWebAuthnRelyingParty({
 *   id: process.env.PASSKEY_RP_ID ?? "localhost",
 *   name: "Example",
 *   origins: (process.env.PASSKEY_ORIGINS ?? "http://localhost:4173").split(","),
 * });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export function defineWebAuthnRelyingParty(options: WebAuthnRelyingPartyOptions): WebAuthnRelyingParty {
	return relyingPartyOf(options)
}

/** The validated relying party of `options`, cached per object. */
export function relyingPartyOf(options: WebAuthnRelyingPartyOptions): WebAuthnRelyingParty {
	if (typeof options !== 'object' || options === null) throw new TypeError('WebAuthn relying party options must be an object')
	const cached = normalized.get(options)
	if (cached) return cached
	const id = checkRpId(options.id)
	if (typeof options.name !== 'string' || options.name.trim().length === 0 || options.name.length > maxNameLength) throw new TypeError(`WebAuthn relying party name must be a nonempty string of at most ${maxNameLength} characters`)
	const origins = originList(options.origins, 'origins')
	if (origins.length === 0) throw new TypeError('WebAuthn relying party needs at least one origin')
	for (const origin of origins) {
		if (typeof origin === 'string' && origin.startsWith('android:')) {
			if (!androidOriginPattern.test(origin)) throw new TypeError(`Invalid Android WebAuthn origin: ${origin}`)
			continue
		}
		const url = parseWebOrigin(origin, 'origins')
		if (!hostUnder(url.hostname, id)) throw new TypeError(`WebAuthn origin ${origin} is not on the RP ID ${id} or one of its subdomains`)
	}
	const relatedOrigins = originList(options.relatedOrigins, 'related origins')
	for (const origin of relatedOrigins) if (parseWebOrigin(origin, 'related origins').protocol !== 'https:') throw new TypeError(`WebAuthn related origins must use https: ${origin}`)
	const topOrigins = originList(options.topOrigins, 'top origins')
	for (const origin of topOrigins) parseWebOrigin(origin, 'top origins')
	const relyingParty: WebAuthnRelyingParty = Object.freeze({ id, name: options.name, origins, relatedOrigins, topOrigins })
	normalized.set(options, relyingParty)
	normalized.set(relyingParty, relyingParty)
	return relyingParty
}
