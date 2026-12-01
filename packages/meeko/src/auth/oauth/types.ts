/**
 * Tokens que devuelve el endpoint de tokens del proveedor. Son credenciales: no los registre, no los
 * envíe al navegador y, si los guarda (por ejemplo, el refresh token para llamar a la API del
 * proveedor sin el usuario delante), cífrelos en reposo. Ningún {@link OAuthError} los incluye.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthTokens } from "@meekojs/meeko/auth";
 *
 * export function needsRefresh(tokens: OAuthTokens, now = Date.now()): boolean {
 *   return tokens.expiresAt !== undefined && tokens.expiresAt - now < 60_000;
 * }
 * ```
 */
export interface OAuthTokens {
	/** Access token para la API del proveedor. */
	readonly accessToken: string
	/** Tipo del access token; siempre `"Bearer"` (los demás se rechazan). */
	readonly tokenType: 'Bearer'
	/** Caducidad del access token en milisegundos desde 1970, calculada con `expires_in`; `undefined` si el proveedor no la indica. */
	readonly expiresAt: number | undefined
	/** Refresh token, si el proveedor lo emitió (Google sólo con `offline: true`; Entra ID con el scope `offline_access`). */
	readonly refreshToken: string | undefined
	/** ID token (JWS compacto) de OpenID Connect, ya verificado; `undefined` en OAuth 2 sin OIDC. */
	readonly idToken: string | undefined
	/** Scopes concedidos según el proveedor, o `undefined` si no los indica (entonces son los pedidos). */
	readonly scope: readonly string[] | undefined
}

/**
 * Perfil normalizado del usuario que devuelve el callback, igual para todos los proveedores.
 *
 * **Identifique la cuenta por `(issuer, subject)`**, nunca por el correo ni por el nombre: `subject`
 * es estable y único dentro de su emisor, mientras que un correo cambia de dueño, se repite entre
 * proveedores y algunos proveedores no lo verifican. Use `email` para enlazar con una cuenta existente
 * sólo si `emailVerified` es `true`; si no, una persona que escribe el correo de otra en su cuenta del
 * proveedor entraría en la cuenta de la víctima.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthProfile } from "@meekojs/meeko/auth";
 *
 * export function linkableEmail(profile: OAuthProfile): string | undefined {
 *   return profile.emailVerified ? profile.email?.toLowerCase() : undefined;
 * }
 * ```
 */
export interface OAuthProfile {
	/** Emisor de la cuenta: el `iss` del ID token (en Entra ID, el del inquilino) o, en OAuth 2, el `issuer` del proveedor. */
	readonly issuer: string
	/** Identificador estable del usuario en `issuer`: el `sub` de OIDC o el id numérico de GitHub. */
	readonly subject: string
	/** Correo, si el proveedor lo entrega. */
	readonly email: string | undefined
	/** `true` sólo si el proveedor afirma haber verificado `email`; ante la duda, `false`. */
	readonly emailVerified: boolean
	/** Nombre para mostrar. */
	readonly name: string | undefined
	/** URL de la foto de perfil. */
	readonly picture: string | undefined
	/** Claims del ID token o respuesta del perfil del proveedor, sin validar más allá de lo anterior. */
	readonly raw: Readonly<Record<string, unknown>>
}

/**
 * Lo que devuelve la función `profile` de {@link oauth2}: un {@link OAuthProfile} sin `issuer`, que
 * pone el proveedor. Sólo `subject` es obligatorio.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthProfileInput } from "@meekojs/meeko/auth";
 *
 * export const profile: OAuthProfileInput = { subject: "42", email: "ada@example.com", emailVerified: true };
 * ```
 */
export interface OAuthProfileInput {
	/** Identificador estable del usuario en el proveedor (un id, nunca el correo ni el nombre de usuario si puede cambiar). */
	readonly subject: string
	/** Correo, si el proveedor lo entrega. */
	readonly email?: string | undefined
	/** Si el proveedor verificó `email`. Por defecto, `false`. */
	readonly emailVerified?: boolean | undefined
	/** Nombre para mostrar. */
	readonly name?: string | undefined
	/** URL de la foto de perfil. */
	readonly picture?: string | undefined
	/** Respuesta original del proveedor. */
	readonly raw?: Readonly<Record<string, unknown>> | undefined
}

/**
 * Lo que recibe la función `profile` de {@link oauth2} para leer el usuario con el access token recién
 * emitido.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthProfileContext, OAuthProfileInput } from "@meekojs/meeko/auth";
 *
 * export async function profile({ fetchJson }: OAuthProfileContext): Promise<OAuthProfileInput> {
 *   const user = (await fetchJson("https://api.example.com/me")) as { id: number; name?: string };
 *   return { subject: String(user.id), name: user.name };
 * }
 * ```
 */
export interface OAuthProfileContext {
	/** Tokens recién emitidos. */
	readonly tokens: OAuthTokens
	/**
	 * `GET` de una URL `https:` con `Authorization: Bearer <access token>`, el mismo límite de tiempo y
	 * de tamaño que el resto de peticiones y sin seguir redirecciones; devuelve el JSON. Un estado que no
	 * es `2xx` lanza `OAUTH_PROVIDER_UNAVAILABLE`.
	 */
	readonly fetchJson: (url: string, headers?: Readonly<Record<string, string>>) => Promise<unknown>
	/** Se aborta con el límite de tiempo o con `context.signal`. */
	readonly signal: AbortSignal | undefined
}
