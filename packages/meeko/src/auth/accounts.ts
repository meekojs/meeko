// Accounts service: the glue between the account store, the sessions and the login guard for the
// flows with a password (sign up, sign in, sign out, change password) and, with `mail`, for the ones
// by email (verify the address, reset the password). The second factor is in
// `account-second-factor.ts`. Hashing is injected so that this module stays
// portable (Web APIs only): `@meekojs/meeko/password` needs `node:crypto`.

import type { ServerPlatform } from '../server/runtime/platform'
import type { SessionHandle } from '../server/runtime/sessions'
import type { Schema } from '../shared/schema'
import type { AccountLinkPaths, AccountMailMessage, AccountMailTemplates } from './account-mail'
import type { SecondFactorAccounts, SecondFactorOptions, WithSecondFactor } from './account-second-factor'
import type { AccountExtra, AccountRecord, AccountStore, PublicAccount } from './account-store'
import type { LoginAttemptContext, LoginGuard, LoginGuardCounter } from './login-guard'
import type { OneTimeTokenGrant, OneTimeTokens } from './one-time-tokens'

import { ApiError } from '../server/errors'
import { addressBucket, parseDuration } from '../server/runtime/env'
import { rateLimitKey, retryAfterSeconds } from '../server/runtime/rate-limit'
import { isWellFormedText } from '../server/runtime/well-formed'
import { createAccountMailer } from './account-mail'
import { secondFactorFlows } from './account-second-factor'
import { publicAccount } from './account-store'
import { normalizeLoginIdentifier } from './login-guard'

/** RFC 5321: an address is at most 254 characters. The same cap as the account store. */
const maxEmailLength = 254
const emailPattern = /^[^\s@]+@[^\s@]+$/u
const defaultMinLength = 12
const defaultMaxBytes = 1024
/** Waits before each new try of a revocation that failed, once the answer is on its way. */
const revocationRetryMs = [0, 250, 1000]
const defaultMailWindowMs = 30 * 60 * 1000
const maxLinkTtlMs = 30 * 24 * 60 * 60 * 1000
/** What each link is for, as the purpose of its token and the kind of its mail. */
const verification = { purpose: 'email-verification', kind: 'verify-email' } as const
const passwordReset = { purpose: 'password-reset', kind: 'password-reset' } as const
type Link = typeof verification | typeof passwordReset
/** Methods that a mail scanner, a prefetch or another site can cause without the person. */
const safeMethods: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Lo que {@link createAccounts} usa del `RequestContext` de la petición: la IP del cliente, las
 * cabeceras de respuesta (para `Retry-After`) y la sesión. Un `RequestContext` lo cumple.
 *
 * @typeParam D Los datos de la sesión que devuelve `sessionData`.
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountsContext } from "@meekojs/meeko/auth";
 *
 * declare const context: import("@meekojs/meeko/server").RequestContext;
 * const accountsContext: AccountsContext<any> = context;
 * ```
 */
export interface AccountsContext<D = unknown> extends LoginAttemptContext {
	/** La sesión de la petición (`context.session`). */
	readonly session: Pick<SessionHandle<D>, 'create' | 'current' | 'revoke' | 'revokeAll' | 'revokeOthers'>
	/**
	 * La plataforma, `context.platform`: los correos se envían en su `waitUntil`. Obligatoria con `mail`.
	 * @since 2.18.0
	 */
	readonly platform?: Pick<ServerPlatform, 'waitUntil'> | undefined
	/**
	 * La petición, `context.request`: su método dice si puede cambiar algo.
	 * @since 2.18.0
	 */
	readonly request?: Request | undefined
}

/**
 * Lo que usan del `RequestContext` los flujos por correo de {@link createAccounts}: además de lo de
 * {@link AccountsContext}, la petición y la plataforma. Un `RequestContext` lo cumple.
 *
 * @typeParam D Los datos de la sesión que devuelve `sessionData`.
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountsMailContext } from "@meekojs/meeko/auth";
 *
 * declare const context: import("@meekojs/meeko/server").RequestContext;
 * const accountsContext: AccountsMailContext<any> = context;
 * ```
 */
export interface AccountsMailContext<D = unknown> extends AccountsContext<D> {
	/** La plataforma, `context.platform`. */
	readonly platform: Pick<ServerPlatform, 'waitUntil'>
	/** La petición, `context.request`. */
	readonly request: Request
}

/**
 * Cómo comprobar y guardar contraseñas: las funciones de `@meekojs/meeko/password` cumplen esta
 * forma (`{ hash: hashPassword, verify: verifyPassword, needsRehash }`), y en un Worker sirve una
 * propia basada en Web Crypto.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import { hashPassword, needsRehash, verifyPassword } from "@meekojs/meeko/password";
 * import type { PasswordHasher } from "@meekojs/meeko/auth";
 *
 * const hasher: PasswordHasher = { hash: hashPassword, verify: verifyPassword, needsRehash };
 * ```
 */
export interface PasswordHasher {
	/** Calcula el hash de una contraseña. */
	readonly hash: (password: string) => Promise<string>
	/** Comprueba una contraseña contra un hash guardado; `false` si no coincide. */
	readonly verify: (password: string, hash: string) => Promise<boolean>
	/** Si el hash debe recalcularse tras un inicio de sesión correcto; por defecto, nunca. */
	readonly needsRehash?: ((hash: string) => boolean) | undefined
}

/**
 * Reglas de las contraseñas nuevas de {@link createAccounts}. No hay reglas de composición
 * (mayúsculas, símbolos…): sólo longitud y, de forma opcional, contraseñas filtradas (NIST 800-63B).
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { PasswordPolicy } from "@meekojs/meeko/auth";
 *
 * const policy: PasswordPolicy = { minLength: 14, isBreached: async (password) => password === "correct horse battery staple" };
 * ```
 */
export interface PasswordPolicy {
	/** Caracteres (puntos de código) como mínimo; 12 por defecto. */
	readonly minLength?: number | undefined
	/** Bytes UTF-8 como máximo, comprobados antes de calcular ningún hash; 1024 por defecto. */
	readonly maxLength?: number | undefined
	/**
	 * Indica si una contraseña aparece en una filtración conocida; si devuelve `true`, se rechaza
	 * como `weak-password`. Un error rechaza el alta o el cambio (_fail closed_). No envíe la
	 * contraseña entera a un tercero: use un servicio de rangos de hash (_k-anonymity_).
	 */
	readonly isBreached?: ((password: string) => boolean | Promise<boolean>) | undefined
}

/**
 * Cuántos correos puede pedir una persona en {@link createAccounts}. Cada correo tiene dos cuentas
 * separadas, una para la verificación (con el alta) y otra para el restablecimiento: así, quien
 * registra una y otra vez el correo de otra persona no le impide restablecer su contraseña. Por
 * encima, la respuesta es `429 RATE_LIMITED`, exista o no la cuenta.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountMailRateLimit } from "@meekojs/meeko/auth";
 *
 * const mailRateLimit: AccountMailRateLimit = { perEmail: 3, perClient: 10, window: "15m" };
 * ```
 */
export interface AccountMailRateLimit {
	/** Peticiones por correo y tipo de envío en cada ventana, desde cualquier IP; 5 por defecto. */
	readonly perEmail?: number | undefined
	/**
	 * Peticiones por cliente (su IP, o su red /64 en IPv6) en cada ventana, de cualquier tipo; 30 por
	 * defecto. Detrás de un proxy sin `MEEKO_TRUST_PROXY`, la IP de todos es la del proxy: comparten este
	 * límite y, al agotarlo, nadie puede pedir correos. Lo mismo pasa si no se conoce la IP.
	 */
	readonly perClient?: number | undefined
	/**
	 * Ventana: milisegundos o un texto como `"15m"`; por defecto, 30 minutos o `linkTtl.passwordReset`
	 * si es menor. No puede pasar de `linkTtl.passwordReset`: así, quien agota el límite de otra persona
	 * le deja siempre un enlace que todavía vale.
	 */
	readonly window?: number | string | undefined
}

/**
 * Cuánto valen los enlaces de los correos de {@link createAccounts}, en milisegundos o como texto
 * (`"30m"`). Como mucho 30 días.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountLinkTtl } from "@meekojs/meeko/auth";
 *
 * const linkTtl: AccountLinkTtl = { passwordReset: "15m", verifyEmail: "7d" };
 * ```
 */
export interface AccountLinkTtl {
	/** Enlace que verifica el correo; 24 horas por defecto. */
	readonly verifyEmail?: number | string | undefined
	/** Enlace que restablece la contraseña; 30 minutos por defecto. */
	readonly passwordReset?: number | string | undefined
}

/**
 * Opciones de {@link createAccounts}.
 *
 * @typeParam X Los campos propios de la cuenta.
 * @typeParam D Los datos de la sesión.
 * @since 2.5.0
 * @example
 * ```ts
 * import { hashPassword, needsRehash, verifyPassword } from "@meekojs/meeko/password";
 * import { LoginGuard, MemoryAccountStore } from "@meekojs/meeko/auth";
 * import type { AccountsOptions } from "@meekojs/meeko/auth";
 *
 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
 * const options: AccountsOptions = {
 *   store: new MemoryAccountStore(),
 *   guard: new LoginGuard({ counter: sessions }),
 *   passwords: { hash: hashPassword, verify: verifyPassword, needsRehash },
 * };
 * ```
 */
export interface AccountsOptions<X extends AccountExtra = AccountExtra, D = { user: string }> {
	/** Dónde viven las cuentas. */
	readonly store: AccountStore<X>
	/**
	 * Guarda de los intentos de entrada. La contraseña actual de `changePassword` se cuenta con una
	 * copia suya de namespace `password`, así que un inicio de sesión no gasta sus intentos.
	 */
	readonly guard: LoginGuard
	/** Cómo calcular y comprobar los hashes. */
	readonly passwords: PasswordHasher
	/** Reglas de las contraseñas nuevas. */
	readonly password?: PasswordPolicy | undefined
	/** Esquema (Standard Schema) de `extra` en el alta; sin él, `extra` se ignora y la cuenta guarda `{}`. */
	readonly extra?: Schema<unknown, X> | undefined
	/** Datos de la sesión de una cuenta; por defecto, `{ user: account.id }`. */
	readonly sessionData?: ((account: PublicAccount<X>) => D) | undefined
	/**
	 * Las demás piezas que dejan un rastro de la cuenta, para revocarlo al cambiar la contraseña:
	 * `OneTimeTokens` cumple esta forma. Con `mail`, emite además los enlaces, así que debe ser un
	 * `OneTimeTokens` entero.
	 */
	readonly tokens?: (Pick<OneTimeTokens, 'revokeSubject'> & Partial<Pick<OneTimeTokens, 'issue' | 'consume' | 'peek'>>) | undefined
	/** Si `register` abre sesión en la cuenta nueva; `true` por defecto. Con `false`, el alta no toca la sesión. */
	readonly signInOnRegister?: boolean | undefined
	/**
	 * Exige un almacén persistente (`persistent: true`), como `SessionManager` y `OneTimeTokens`:
	 * con `MemoryAccountStore`, las cuentas se perderían al reiniciar.
	 *
	 * @since 2.6.0
	 */
	readonly production?: boolean | undefined
	/**
	 * Envía un correo de cuenta con el proveedor de la aplicación. Activa la verificación del correo, el
	 * restablecimiento de la contraseña y el aviso de que cambió, y exige `tokens`, `sessions` y
	 * `publicOrigin`. Se llama en `waitUntil`, después de responder: si rechaza, a `onError`
	 * sólo llegan el tipo de correo, el nombre del error y su `code` o `status`, porque su mensaje puede
	 * llevar el enlace. No escriba el mensaje en ningún registro.
	 *
	 * @since 2.18.0
	 */
	readonly mail?: ((message: AccountMailMessage) => Promise<unknown> | void) | undefined
	/**
	 * El gestor de sesiones: cierra todas las de la cuenta al restablecer la contraseña y cuenta las
	 * peticiones de correo. Obligatorio con `mail`.
	 *
	 * @since 2.18.0
	 */
	readonly sessions?: (LoginGuardCounter & { readonly revokeSubject: (subject: string) => Promise<number> }) | undefined
	/**
	 * Origen público de la aplicación, como `env.MEEKO_PUBLIC_ORIGIN`, sobre el que se construyen los
	 * enlaces: nunca con `Host` ni `X-Forwarded-Host`, que elige quien envía la petición. Obligatorio
	 * con `mail`.
	 *
	 * @since 2.18.0
	 */
	readonly publicOrigin?: string | undefined
	/**
	 * Páginas de los enlaces, que reciben el token en `?token=`; `/verify-email` y `/reset-password`
	 * por defecto.
	 *
	 * @since 2.18.0
	 */
	readonly paths?: AccountLinkPaths | undefined
	/**
	 * Cuánto valen los enlaces.
	 *
	 * @since 2.18.0
	 */
	readonly linkTtl?: AccountLinkTtl | undefined
	/**
	 * Límite de las peticiones que envían un correo.
	 *
	 * @since 2.18.0
	 */
	readonly mailRateLimit?: AccountMailRateLimit | undefined
	/**
	 * Textos propios de los correos.
	 *
	 * @since 2.18.0
	 */
	readonly templates?: AccountMailTemplates<X> | undefined
	/**
	 * Nombre de la aplicación en los correos; por defecto, el host de `publicOrigin`.
	 *
	 * @since 2.18.0
	 */
	readonly appName?: string | undefined
	/**
	 * Idioma de los correos de una petición, como `"es"` o `"en-US"`. Llega a las plantillas y a `mail`;
	 * los textos de Meeko están en español (por defecto) y en inglés (para cualquier otro idioma).
	 *
	 * @since 2.18.0
	 */
	readonly locale?: ((context: AccountsContext<D>) => string | undefined) | undefined
	/**
	 * Impide entrar sin haber verificado el correo; exige `mail`. El alta no abre sesión y responde lo
	 * mismo esté libre el correo o no: véase {@link VerifiedAccounts}.
	 *
	 * @since 2.18.0
	 */
	readonly requireVerifiedEmail?: false | undefined
	/**
	 * La verificación en dos pasos: el emisor y la clave que cifra los secretos. Cambia lo que devuelve
	 * `login`: véanse {@link SecondFactorOptions} y {@link SecondFactorAccounts}. Lea antes los tres
	 * avisos de {@link AccountTotpOptions}: instancias sin actualizar, servicios sin `totp` y sesiones de
	 * invitado.
	 *
	 * @since 2.19.0
	 */
	readonly totp?: undefined
	/**
	 * La guarda de los códigos del segundo factor; obligatoria con `totp`.
	 *
	 * @since 2.19.0
	 */
	readonly mfaGuard?: undefined
}

/**
 * Opciones de {@link createAccounts} cuando sólo se entra con el correo verificado.
 *
 * @typeParam X Los campos propios de la cuenta.
 * @typeParam D Los datos de la sesión.
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountsOptions, VerifiedAccountsOptions } from "@meekojs/meeko/auth";
 *
 * declare const base: Omit<AccountsOptions, "requireVerifiedEmail" | "signInOnRegister">;
 * const options: VerifiedAccountsOptions = { ...base, requireVerifiedEmail: true };
 * ```
 */
export interface VerifiedAccountsOptions<X extends AccountExtra = AccountExtra, D = { user: string }> extends Omit<AccountsOptions<X, D>, 'requireVerifiedEmail' | 'signInOnRegister'> {
	/** Impide entrar sin haber verificado el correo. */
	readonly requireVerifiedEmail: true
	/** El alta no abre sesión: hay que verificar antes el correo. */
	readonly signInOnRegister?: false | undefined
}

/**
 * Los datos de {@link Accounts.register}.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountRegistration } from "@meekojs/meeko/auth";
 *
 * const input: AccountRegistration = { email: "ada@example.com", password: "correct horse battery staple", extra: { name: "Ada" } };
 * ```
 */
export interface AccountRegistration {
	/** Correo tal como llegó. */
	readonly email: string
	/** Contraseña en texto. */
	readonly password: string
	/** Campos propios, validados con el esquema `extra` de las opciones. */
	readonly extra?: unknown
}

/**
 * Los datos de {@link Accounts.login}.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountCredentials } from "@meekojs/meeko/auth";
 *
 * const input: AccountCredentials = { email: "ada@example.com", password: "correct horse battery staple" };
 * ```
 */
export interface AccountCredentials {
	/** Correo tal como llegó. */
	readonly email: string
	/** Contraseña en texto. */
	readonly password: string
}

/**
 * Los datos de {@link Accounts.changePassword}.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountPasswordChange } from "@meekojs/meeko/auth";
 *
 * const input: AccountPasswordChange = { current: "correct horse battery staple", next: "a brand new long password" };
 * ```
 */
export interface AccountPasswordChange {
	/** La contraseña actual. */
	readonly current: string
	/** La contraseña nueva. */
	readonly next: string
}

/**
 * Los datos de {@link Accounts.verifyEmail}.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountEmailVerification } from "@meekojs/meeko/auth";
 *
 * declare const token: string; // el de `?token=` de la página del enlace
 * const input: AccountEmailVerification = { token, password: "correct horse battery staple" };
 * ```
 */
export interface AccountEmailVerification {
	/** El token del enlace. */
	readonly token: string
	/** La contraseña de la cuenta, también si hay una sesión abierta. */
	readonly password: string
}

/**
 * Los datos de {@link Accounts.resetPassword}.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountPasswordReset } from "@meekojs/meeko/auth";
 *
 * declare const token: string; // el de `?token=` de la página del enlace
 * const input: AccountPasswordReset = { token, password: "a brand new long password" };
 * ```
 */
export interface AccountPasswordReset {
	/** El token del enlace. */
	readonly token: string
	/** La contraseña nueva. */
	readonly password: string
}

/**
 * Por qué {@link Accounts.register} no creó la cuenta.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountsFailure } from "@meekojs/meeko/auth";
 *
 * const messages: Record<AccountsFailure, string> = {
 *   "email-taken": "Ese correo ya tiene cuenta",
 *   "invalid-email": "El correo no es válido",
 *   "weak-password": "La contraseña es demasiado corta o está filtrada",
 *   "invalid-extra": "Faltan datos de la cuenta",
 * };
 * ```
 */
export type AccountsFailure = 'email-taken' | 'invalid-email' | 'weak-password' | 'invalid-extra'

/**
 * El servicio que devuelve {@link createAccounts}. Un resultado `{ error }` es un fallo esperado
 * (se muestra al usuario); una `ApiError` es un rechazo de seguridad (`401` credenciales, `429`
 * demasiados intentos, `401` sin sesión, `409` sesión sin `subject`).
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { Accounts } from "@meekojs/meeko/auth";
 *
 * declare const accounts: Accounts;
 * declare const context: import("@meekojs/meeko/auth").AccountsContext<{ user: string }>;
 * const result = await accounts.register(context, { email: "ada@example.com", password: "correct horse battery staple" });
 * if ("error" in result) console.log(result.error);
 * ```
 */
export interface Accounts<X extends AccountExtra = AccountExtra, D = { user: string }> {
	/**
	 * Crea una cuenta y, salvo `signInOnRegister: false`, abre sesión en ella. El hash se calcula
	 * antes de buscar el correo, así que un correo ya usado cuesta lo mismo que uno nuevo.
	 * Devuelve `email-taken` si ya existe: sin verificación de correo, eso delata qué cuentas existen.
	 * Limite la ruta con `rateLimit`. Con `mail`, envía además el enlace que verifica el correo.
	 * @throws {ApiError} Con `mail`, `RATE_LIMITED` (`429`) por encima de `mailRateLimit`.
	 */
	register(context: AccountsContext<D>, input: AccountRegistration): Promise<{ readonly account: PublicAccount<X> } | { readonly error: AccountsFailure }>
	/**
	 * Comprueba las credenciales con la guarda y abre una sesión nueva (otro ID y otro token CSRF)
	 * para la cuenta. Una cuenta que no existe, desactivada o sin contraseña responde igual que una
	 * contraseña incorrecta, tras comparar con un hash ficticio. Si la contraseña cambia o la cuenta
	 * se desactiva mientras se comprueba, la sesión recién abierta se cierra y responde `401`.
	 * Con `requireVerifiedEmail`, una cuenta sin verificar también responde como una contraseña
	 * incorrecta: decir que falta verificarla delataría, tras registrar un correo, si estaba libre. Para
	 * recibir otro enlace se repite el alta.
	 * @throws {ApiError} `INVALID_CREDENTIALS` (`401`) o `RATE_LIMITED` (`429`, con `Retry-After`).
	 */
	login(context: AccountsContext<D>, input: AccountCredentials): Promise<{ readonly account: PublicAccount<X> }>
	/**
	 * Cierra la sesión: `current` (por defecto) la de la petición, `others` las demás del usuario y
	 * `all` todas, también la de la petición. Devuelve cuántas revocó cuando `scope` es `others` o `all`.
	 * @throws {ApiError} `UNAUTHENTICATED` (`401`) o `SESSION_SUBJECT_REQUIRED` (`409`) con `others` o `all`.
	 */
	logout(context: AccountsContext<D>, options?: { readonly scope?: 'current' | 'others' | 'all' | undefined }): Promise<{ readonly revoked?: number }>
	/**
	 * Cambia la contraseña de la cuenta de la sesión: exige la actual (contada por la guarda), guarda
	 * el hash nuevo, revoca las demás sesiones, rota la de la petición y revoca los tokens pendientes
	 * de `tokens`. Si falla una de esas revocaciones, la otra se intenta igual y el error llega después
	 * de guardar el hash: la contraseña ya es la nueva. Con `mail`, avisa del cambio a la cuenta.
	 * @throws {ApiError} `UNAUTHENTICATED` (`401`), `INVALID_CREDENTIALS` (`401`), `RATE_LIMITED` (`429`) o `CONFLICT` (`409`) si la cuenta cambió a la vez.
	 */
	changePassword(context: AccountsContext<D>, input: AccountPasswordChange): Promise<{ readonly account: PublicAccount<X> } | { readonly error: 'weak-password' }>
	/**
	 * Envía a la cuenta de la sesión otro enlace para verificar su correo; los anteriores dejan de valer.
	 * Exige `mail`, como los demás flujos por correo.
	 * @throws {ApiError} `UNAUTHENTICATED` (`401`), `SESSION_SUBJECT_REQUIRED` (`409`), `RATE_LIMITED` (`429`) o `METHOD_NOT_ALLOWED` (`405`) en un `GET`.
	 * @since 2.18.0
	 */
	requestEmailVerification(context: AccountsMailContext<D>): Promise<{ readonly requested: true } | { readonly error: 'already-verified' }>
	/**
	 * Canjea el enlace de verificación y marca el correo como verificado. Pide la contraseña de la cuenta,
	 * también con una sesión abierta: quien recibe el enlace es el dueño del correo, pero pudo crear la
	 * cuenta otra persona con ese correo y su propia contraseña, y sin pedirla el dueño se la verificaría.
	 * Si no coincide, responde `INVALID_CREDENTIALS` y no gasta el enlace: ofrezca restablecer la
	 * contraseña, que también verifica el correo. Los intentos los cuenta la guarda. Una cuenta sin
	 * contraseña (sólo OAuth o passkeys) nunca coincide: sólo verifica su correo restableciéndola.
	 *
	 * Al verificar cierra las demás sesiones de la cuenta; no abre ninguna. `invalid-token` no distingue
	 * un enlace desconocido, caducado, usado o de un correo que ya no es el de la cuenta. Llámelo sólo
	 * desde un `POST` de la página del enlace: en un `GET`, que también piden los escáneres de correo,
	 * responde `405`. Si falla el cierre de las sesiones, el error llega con el correo ya verificado y se
	 * reintenta en `waitUntil`. Un `CONFLICT` sí gasta el enlace: ofrezca pedir otro.
	 * @throws {ApiError} `INVALID_CREDENTIALS` (`401`), `RATE_LIMITED` (`429`), `CONFLICT` (`409`) si la cuenta cambió a la vez o `METHOD_NOT_ALLOWED` (`405`) en un `GET`, `HEAD` u `OPTIONS`.
	 * @since 2.18.0
	 */
	verifyEmail(context: AccountsMailContext<D>, input: AccountEmailVerification): Promise<{ readonly account: PublicAccount<X> } | { readonly error: 'invalid-token' }>
	/**
	 * Envía el enlace para restablecer la contraseña si hay una cuenta activa con ese correo. Responde
	 * lo mismo, y sin esperar a buscarla, exista o no: no diga «ese correo no existe». Una cuenta sin
	 * contraseña también lo recibe, y podrá ponerse una.
	 *
	 * Los enlaces anteriores siguen valiendo hasta que caducan (30 minutos) o se usa uno, que revoca los
	 * demás. La incidencia #624 pedía revocarlos aquí, pero cualquiera puede pedir enlaces con el correo
	 * de otra persona: dejaría sin valor el que ella acaba de recibir. Todos llegan al mismo buzón.
	 * @throws {ApiError} `RATE_LIMITED` (`429`, con `Retry-After`) o `METHOD_NOT_ALLOWED` (`405`) en un `GET`.
	 * @since 2.18.0
	 */
	requestPasswordReset(context: AccountsMailContext<D>, input: { readonly email: string }): Promise<{ readonly requested: true } | { readonly error: 'invalid-email' }>
	/**
	 * Dice si un enlace de restablecimiento sigue valiendo, sin gastarlo, para la página del enlace
	 * (`GET`). Pone en su respuesta `Referrer-Policy: same-origin` y `Cache-Control: no-store`, para que
	 * la dirección con el token no salga de la aplicación. No autoriza nada: lo hace `resetPassword`.
	 * @since 2.18.0
	 */
	peekPasswordReset(context: Pick<AccountsMailContext<D>, 'responseHeaders'>, token: string): Promise<{ readonly expiresAt: number } | undefined>
	/**
	 * Canjea el enlace y guarda la contraseña nueva. Después revoca los demás tokens de la cuenta y
	 * cierra todas sus sesiones, y avisa por correo. No abre sesión ni toca el segundo factor. El correo
	 * queda verificado, porque el enlace llegó a él. Una contraseña que no cumple las reglas no gasta el
	 * enlace. Si falla una revocación, el error llega con la contraseña nueva ya guardada y se
	 * reintenta en `waitUntil`; si tampoco puede, llega a `onError`.
	 * @throws {ApiError} `METHOD_NOT_ALLOWED` (`405`) en un `GET`, `HEAD` u `OPTIONS`.
	 * @since 2.18.0
	 */
	resetPassword(context: AccountsMailContext<D>, input: AccountPasswordReset): Promise<{ readonly account: PublicAccount<X> } | { readonly error: 'invalid-token' | 'weak-password' }>
}

/**
 * El servicio que devuelve {@link createAccounts} con `requireVerifiedEmail: true`: el alta responde
 * lo mismo esté libre el correo o no, para no revelar quién tiene cuenta.
 *
 * @typeParam X Los campos propios de la cuenta.
 * @typeParam D Los datos de la sesión.
 * @since 2.18.0
 * @example
 * ```ts
 * import type { AccountsContext, VerifiedAccounts } from "@meekojs/meeko/auth";
 *
 * declare const accounts: VerifiedAccounts;
 * declare const context: AccountsContext<{ user: string }>;
 * const result = await accounts.register(context, { email: "ada@example.com", password: "correct horse battery staple" });
 * const message = "error" in result ? "Revisa los datos" : "Te hemos enviado un correo para terminar";
 * ```
 */
export interface VerifiedAccounts<X extends AccountExtra = AccountExtra, D = { user: string }> extends Omit<Accounts<X, D>, 'register'> {
	/**
	 * Registra una cuenta que no puede entrar hasta verificar su correo. Responde antes de buscarlo:
	 * la cuenta se crea en `waitUntil`. Un correo libre recibe el enlace; uno ya registrado sin
	 * verificar, otro enlace para la cuenta que ya había; y uno verificado, el aviso `account-exists`.
	 * @throws {ApiError} `RATE_LIMITED` (`429`) por encima de `mailRateLimit`.
	 */
	register(context: AccountsContext<D>, input: AccountRegistration): Promise<{ readonly pending: true } | { readonly error: Exclude<AccountsFailure, 'email-taken'> }>
}

/** Waits for everything, also after a failure, and then rejects with the first one. */
async function allDone(work: readonly unknown[]): Promise<void> {
	for (const result of await Promise.allSettled(work)) if (result.status === 'rejected') throw result.reason
}

/**
 * Waits for a revocation. One that fails still rejects, and `again` is tried after the answer: an
 * account must not keep the ways in that its owner has just closed.
 */
async function revokeOrRetry(revocation: Promise<unknown>, again: () => Promise<unknown>, run: (work: () => Promise<void>) => void): Promise<void> {
	try {
		await revocation
	} catch (error) {
		run(async () => {
			let failure: unknown
			for (const delay of revocationRetryMs) {
				if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
				try {
					await again()
					return
				} catch (caught) {
					failure = caught
				}
			}
			throw failure
		})
		throw error
	}
}

function byteLength(text: string): number {
	return new TextEncoder().encode(text).length
}

/** The email as the store keeps it, or `undefined` when no account can have it. */
function normalizedEmail(raw: unknown): string | undefined {
	const email = typeof raw === 'string' && raw.length <= maxEmailLength * 4 ? normalizeLoginIdentifier(raw) : ''
	return email.length > maxEmailLength || !emailPattern.test(email) || !isWellFormedText(email) ? undefined : email
}

function positiveInteger(value: number, label: string): number {
	if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`createAccounts ${label} must be a positive integer`)
	return value
}

function linkDuration(value: number | string, label: string): number {
	const ms = parseDuration(value, `createAccounts linkTtl.${label}`)
	if (ms > maxLinkTtlMs) throw new RangeError(`createAccounts linkTtl.${label} must be at most 30 days`)
	return ms
}

/**
 * Refuses a request that can happen without the person: mail scanners and link previews open every
 * link, and a GET carries no `Origin` that the route could check.
 */
function assertMutation(context: AccountsMailContext): void {
	if (typeof context?.request?.method !== 'string') throw new TypeError('The mail flows of createAccounts need the request: pass the RequestContext')
	if (safeMethods.has(context.request.method)) throw new ApiError('METHOD_NOT_ALLOWED', 405)
}

/** The mail flows of a service with `mail`: who may ask for a message, and the work behind the answer. */
function mailFlows<X extends AccountExtra, D>(options: AccountsOptions<X, D>, mail: NonNullable<AccountsOptions<X, D>['mail']>) {
	const { store, sessions } = options
	const { issue, consume, peek } = options.tokens ?? {}
	if (!options.tokens || !issue || !consume || !peek) throw new TypeError('createAccounts needs tokens (a OneTimeTokens) to send mail')
	if (typeof sessions?.revokeSubject !== 'function' || typeof sessions.rateLimit !== 'function') throw new TypeError('createAccounts needs sessions (the SessionManager) to send mail')
	const tokens = options.tokens as OneTimeTokens
	const mailer = createAccountMailer<X>({ publicOrigin: options.publicOrigin, mail, templates: options.templates, paths: options.paths, appName: options.appName })
	const ttlMs = {
		[verification.kind]: linkDuration(options.linkTtl?.verifyEmail ?? '24h', 'verifyEmail'),
		[passwordReset.kind]: linkDuration(options.linkTtl?.passwordReset ?? '30m', 'passwordReset'),
	}
	const perEmail = positiveInteger(options.mailRateLimit?.perEmail ?? 5, 'mailRateLimit.perEmail')
	const perClient = positiveInteger(options.mailRateLimit?.perClient ?? 30, 'mailRateLimit.perClient')
	// Never longer than a reset link: whoever spends the limit of someone else's address leaves them a
	// link that works until they can ask for another.
	const windowMs = parseDuration(options.mailRateLimit?.window ?? Math.min(defaultMailWindowMs, ttlMs[passwordReset.kind]), 'createAccounts mailRateLimit.window')
	if (windowMs > ttlMs[passwordReset.kind]) throw new RangeError('createAccounts mailRateLimit.window cannot exceed linkTtl.passwordReset')

	// The links that the limit lets anyone ask for while one is valid must all fit, or theirs would push
	// out the one of the owner. 100 is the most that a subject keeps.
	const maxPendingResets = Math.min(perEmail * (Math.ceil(ttlMs[passwordReset.kind] / windowMs) + 1), 100)

	return {
		tokens,
		sessions,
		mailer,

		/**
		 * Runs `work` once the answer is on its way, with the language of the request. It is checked
		 * before anything that depends on the account, and `work` starts in a later turn, so neither its
		 * synchronous part nor a missing platform tells whether there is one.
		 */
		background(context: AccountsContext<D>): (work: (locale: string | undefined) => Promise<void>) => void {
			const platform = context?.platform
			if (typeof platform?.waitUntil !== 'function') throw new TypeError('createAccounts sends mail in context.platform.waitUntil: pass the RequestContext')
			const locale = options.locale?.(context)
			return (work) => platform.waitUntil(new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => work(locale)))
		},

		/**
		 * Counts a request of mail, by client and then by email and link, whether or not the account
		 * exists. Each link has its own count: signing up with an address must not stop its resets.
		 */
		async throttle(context: LoginAttemptContext, link: Link, email: string): Promise<void> {
			const client = context.clientAddress ? `ip:${addressBucket(context.clientAddress)}` : 'unknown'
			// The client first: one over its limit does not spend the requests of someone else's address.
			let hit = await sessions.rateLimit(await rateLimitKey('auth:mail:client', client), windowMs)
			let limited = hit.count > perClient
			if (!limited) {
				hit = await sessions.rateLimit(await rateLimitKey(`auth:mail:${link.kind}`, email), windowMs)
				limited = hit.count > perEmail
			}
			if (!limited) return
			const retryAfter = retryAfterSeconds(hit.resetInMs)
			context.responseHeaders?.set('retry-after', String(retryAfter))
			throw new ApiError('RATE_LIMITED', 429, { message: 'Too many account mails requested', details: { retryAfter } })
		},

		/** Sends a link. */
		async sendLink(link: Link, account: AccountRecord<X>, locale: string | undefined): Promise<void> {
			// A reset link leaves the previous ones alone: anyone can ask for one, and would cancel the one
			// that the owner has just received. They expire soon, and using one revokes the rest.
			if (link === verification) await tokens.revokeSubject(account.id, link.purpose)
			// The address goes with the token: a link sent to an address that is no longer the one of the
			// account proves nothing about the new one.
			const issued = await tokens.issue({ purpose: link.purpose, subject: account.id, data: { email: account.email }, ttlMs: ttlMs[link.kind], ...(link === passwordReset ? { maxPending: maxPendingResets } : {}) })
			await mailer.sendLink(link.kind, account, { ...issued, ttlMs: ttlMs[link.kind] }, locale)
		},

		/** The account of a token, if it is active and still has the address of the link. */
		async accountOf(grant: OneTimeTokenGrant | undefined): Promise<AccountRecord<X> | undefined> {
			const account = grant && (await store.findById(grant.subject))
			return account && account.disabledAt === null && account.email === grant.data?.email ? account : undefined
		},
	}
}

/**
 * Crea el servicio de cuentas con contraseña: alta, entrada, salida y cambio de contraseña, con las
 * defensas que cada proyecto suele olvidar: comparación con un hash ficticio si la cuenta no existe,
 * intentos contados por la guarda, sesión nueva al entrar (sin fijación de sesión), `subject` en la
 * sesión para «tus dispositivos» y revocación de las demás sesiones al cambiar la contraseña. Sin
 * `totp` no pide segundo factor. Las contraseñas, los hashes y los correos no entran en ningún error.
 *
 * Con `mail` (desde `2.18`), añade la verificación del correo, el restablecimiento de la contraseña y
 * el aviso de que cambió: la aplicación sólo envía el mensaje y pone las dos páginas de los enlaces.
 *
 * Con `totp` y `mfaGuard` (desde `2.19`), añade la verificación en dos pasos: el alta de una aplicación
 * de autenticación, los códigos de recuperación y el paso entre la contraseña y la sesión. Un almacén
 * propio no necesita columnas nuevas: usa las de {@link AccountRecord}. Sólo lo pide `login`: una sesión
 * que la aplicación abre por su cuenta, tras OAuth o una passkey, no pasa por él.
 *
 * Las rutas de API y RPC comprueban `Origin` y el token CSRF antes de llamar al servicio; no las
 * declare con `origin: "none"`.
 *
 * @param options Almacén, guarda, hasher y reglas.
 * @returns El servicio.
 * @throws {TypeError} Si falta el almacén, la guarda o el hasher, o, con `mail`, `tokens`, `sessions` o un `publicOrigin` válido; o, con `totp`, `mfaGuard` con `maxAttempts` o una `encryptionKey` de 32 bytes.
 * @throws {RangeError} Si `minLength` o `maxLength` no son enteros positivos, o `minLength` supera a `maxLength`; o si un límite o una duración de los correos no es válido, o `mailRateLimit.window` supera a `linkTtl.passwordReset`.
 * @throws {Error} Con `production: true` y un almacén no persistente.
 * @since 2.5.0
 * @example
 * ```ts
 * // server/api/auth/login.post.ts
 * import { hashPassword, needsRehash, verifyPassword } from "@meekojs/meeko/password";
 * import { createAccounts, LoginGuard, MemoryAccountStore } from "@meekojs/meeko/auth";
 * import { defineApiRoute } from "@meekojs/meeko/server";
 *
 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
 * declare const loginInput: import("@meekojs/meeko/server").Schema<{ email: string; password: string }>;
 *
 * const accounts = createAccounts({
 *   store: new MemoryAccountStore(),
 *   guard: new LoginGuard({ counter: sessions }),
 *   passwords: { hash: hashPassword, verify: verifyPassword, needsRehash },
 * });
 *
 * export default defineApiRoute({
 *   body: loginInput,
 *   rateLimit: { limit: 20, window: "15m" },
 *   handler: async ({ body, context }) => {
 *     await accounts.login(context, body);
 *     return { ok: true as const };
 *   },
 * });
 * ```
 * @example
 * ```ts
 * // server/api/auth/password-reset/request.post.ts
 * import { hashPassword, verifyPassword } from "@meekojs/meeko/password";
 * import { createAccounts, LoginGuard } from "@meekojs/meeko/auth";
 * import { defineApiRoute } from "@meekojs/meeko/server";
 *
 * declare const store: import("@meekojs/meeko/auth").AccountStore;
 * declare const tokens: import("@meekojs/meeko/auth").OneTimeTokens;
 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
 * declare const emailInput: import("@meekojs/meeko/server").Schema<{ email: string }>;
 * declare const okResult: import("@meekojs/meeko/server").Schema<{ ok: true }>;
 * declare function sendMail(mail: { to: string; subject: string; text: string; html: string }): Promise<void>;
 *
 * const accounts = createAccounts({
 *   store,
 *   tokens,
 *   sessions,
 *   guard: new LoginGuard({ counter: sessions }),
 *   passwords: { hash: hashPassword, verify: verifyPassword },
 *   publicOrigin: process.env.MEEKO_PUBLIC_ORIGIN,
 *   mail: ({ to, subject, text, html }) => sendMail({ to, subject, text, html }),
 * });
 *
 * export default defineApiRoute({
 *   body: emailInput,
 *   response: okResult,
 *   rateLimit: { limit: 20, window: "15m" },
 *   handler: async ({ body, context }) => {
 *     await accounts.requestPasswordReset(context, body);
 *     return { ok: true as const };
 *   },
 * });
 * ```
 * @example
 * ```ts
 * // server/api/auth/login.post.ts, con verificación en dos pasos
 * import { hashPassword, verifyPassword } from "@meekojs/meeko/password";
 * import { createAccounts, LoginGuard } from "@meekojs/meeko/auth";
 * import { defineApiRoute } from "@meekojs/meeko/server";
 *
 * declare const store: import("@meekojs/meeko/auth").AccountStore;
 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
 * declare const loginInput: import("@meekojs/meeko/server").Schema<{ email: string; password: string }>;
 *
 * const accounts = createAccounts({
 *   store,
 *   guard: new LoginGuard({ counter: sessions }),
 *   passwords: { hash: hashPassword, verify: verifyPassword },
 *   totp: { issuer: "Mi app", encryptionKey: process.env.MEEKO_AUTH_SECRET_KEY },
 *   mfaGuard: new LoginGuard({ counter: sessions, namespace: "mfa", limit: 5, maxAttempts: 10, window: "1h" }),
 * });
 *
 * export default defineApiRoute({
 *   body: loginInput,
 *   rateLimit: { limit: 20, window: "15m" },
 *   handler: async ({ body, context }) => {
 *     const result = await accounts.login(context, body);
 *     // La página del código llama después a `accounts.verifySecondFactor(context, { code })`.
 *     return { next: "next" in result ? "/login/code" : "/" };
 *   },
 * });
 * ```
 */
export function createAccounts<X extends AccountExtra = AccountExtra, D = { user: string }>(options: WithSecondFactor<VerifiedAccountsOptions<X, D>>): SecondFactorAccounts<X, D, VerifiedAccounts<X, D>>
export function createAccounts<X extends AccountExtra = AccountExtra, D = { user: string }>(options: WithSecondFactor<AccountsOptions<X, D>>): SecondFactorAccounts<X, D>
export function createAccounts<X extends AccountExtra = AccountExtra, D = { user: string }>(options: VerifiedAccountsOptions<X, D>): VerifiedAccounts<X, D>
export function createAccounts<X extends AccountExtra = AccountExtra, D = { user: string }>(options: AccountsOptions<X, D>): Accounts<X, D>
export function createAccounts<X extends AccountExtra = AccountExtra, D = { user: string }>(given: AccountsOptions<X, D> | VerifiedAccountsOptions<X, D> | WithSecondFactor<AccountsOptions<X, D>> | WithSecondFactor<VerifiedAccountsOptions<X, D>>): Accounts<X, D> | VerifiedAccounts<X, D> | SecondFactorAccounts<X, D> | SecondFactorAccounts<X, D, VerifiedAccounts<X, D>> {
	const requireVerified = given?.requireVerifiedEmail === true
	const options = given as Omit<AccountsOptions<X, D>, keyof SecondFactorOptions>
	if (!options || typeof options.store?.findByEmail !== 'function') throw new TypeError('createAccounts needs an AccountStore')
	if (typeof options.guard?.attempt !== 'function') throw new TypeError('createAccounts needs a LoginGuard')
	if (typeof options.passwords?.hash !== 'function' || typeof options.passwords.verify !== 'function') throw new TypeError('createAccounts needs passwords with hash and verify')
	if (options.production && options.store.persistent !== true) throw new Error('Persistent account storage is required in production')
	const { store, guard, passwords } = options
	// Its own counters: a login with the identifier of a password change must not spend its attempts.
	const passwordGuard = guard.withNamespace('password')
	const minLength = options.password?.minLength ?? defaultMinLength
	const maxBytes = options.password?.maxLength ?? defaultMaxBytes
	if (!Number.isSafeInteger(minLength) || minLength < 1) throw new RangeError('createAccounts password.minLength must be a positive integer')
	if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError('createAccounts password.maxLength must be a positive integer')
	if (minLength > maxBytes) throw new RangeError('createAccounts password.minLength cannot exceed password.maxLength')
	const sessionData = options.sessionData ?? ((account: PublicAccount<X>) => ({ user: account.id }) as D)
	if (requireVerified && !options.mail) throw new TypeError('createAccounts requireVerifiedEmail needs mail to send the links')
	if (requireVerified && options.signInOnRegister) throw new TypeError('createAccounts cannot use signInOnRegister with requireVerifiedEmail')
	const signInOnRegister = options.signInOnRegister ?? true
	const flows = options.mail ? mailFlows(options, options.mail) : undefined

	// The hash that stands in for an account that does not exist, computed once with the real
	// parameters so that both paths cost the same. A failure is not cached.
	let dummy: Promise<string> | undefined
	const dummyHash = (): Promise<string> => {
		dummy ??= passwords.hash(crypto.randomUUID()).catch((error: unknown) => {
			dummy = undefined
			throw error
		})
		return dummy
	}

	/** Whether `password` can be hashed at all, before spending any hash on it. */
	// UTF-8 takes at least one byte per UTF-16 unit, so a longer string is never encoded.
	const fits = (password: unknown): password is string => typeof password === 'string' && password.length > 0 && password.length <= maxBytes && byteLength(password) <= maxBytes

	/** Whether a new password has the allowed length, before any hash or breach lookup. */
	const allowedLength = (password: unknown): password is string => fits(password) && [...password].length >= minLength

	async function acceptable(password: unknown): Promise<boolean> {
		if (!allowedLength(password)) return false
		return !(await options.password?.isBreached?.(password))
	}

	async function signIn(context: AccountsContext<D>, account: AccountRecord<X>): Promise<PublicAccount<X>> {
		const visible = publicAccount(account)
		// `create` replaces the session of the request with a new id and CSRF token, and revokes the
		// family of a session that belonged to another account: no session fixation.
		await context.session.create(sessionData(visible), { subject: account.id })
		return visible
	}

	/**
	 * Opens the session of an account that was just checked. The password may have changed, or the account
	 * been disabled, meanwhile. The new session exists by now, so a change that comes later revokes it;
	 * one that came before is seen here, and the session that it could not revoke is closed.
	 */
	async function openSession(context: AccountsContext<D>, account: AccountRecord<X>, passwordHash: string | null, stillValid: (latest: AccountRecord<X>) => boolean = () => true): Promise<PublicAccount<X>> {
		const visible = await signIn(context, account)
		const latest = await store.findById(account.id)
		if (!latest || latest.disabledAt !== null || latest.passwordHash !== passwordHash || !stillValid(latest)) {
			await context.session.revoke()
			throw new ApiError('INVALID_CREDENTIALS', 401)
		}
		return visible
	}

	/** The account whose email and password match, throttled, with the hash that it has now. */
	async function checkCredentials(context: AccountsContext<D>, input: AccountCredentials): Promise<{ readonly account: AccountRecord<X>; readonly passwordHash: string | null }> {
		const password = input?.password
		const account = await guard.attempt(context, input?.email, async (email) => {
			const found = await store.findByEmail(email)
			// An absent, disabled or passwordless account is compared with the stand-in hash, so the
			// work and the answer are those of a wrong password.
			const stored = found && found.disabledAt === null ? found.passwordHash : null
			const hash = stored ?? (await dummyHash())
			// Beyond the cap nothing is hashed (the guard still pads the failure to its minimum time).
			const valid = fits(password) && (await passwords.verify(password, hash))
			// An unverified one answers like them too: saying so would tell, after signing up with an
			// address, whether it was free.
			return valid && found && stored !== null && (!requireVerified || found.emailVerifiedAt !== null) ? found : undefined
		})
		let { passwordHash } = account
		// Best effort: an outdated hash that cannot be replaced now will be on the next login.
		try {
			if (account.passwordHash && passwords.needsRehash?.(account.passwordHash) && fits(password)) {
				const updated = await store.update(account.id, { passwordHash: await passwords.hash(password) }, { expectedUpdatedAt: account.updatedAt })
				if (updated) passwordHash = updated.passwordHash
			}
		} catch {
			// ignored on purpose
		}
		return { account, passwordHash }
	}

	/** Checks the current password of an account, throttled like a login on counters of its own. */
	async function provePassword(context: AccountsContext<D>, account: AccountRecord<X>, password: unknown): Promise<void> {
		await passwordGuard.attempt(context, account.id, async () => {
			const hash = account.passwordHash ?? (await dummyHash())
			const valid = fits(password) && (await passwords.verify(password, hash))
			return valid && account.passwordHash !== null ? true : undefined
		})
	}

	/** The session of the request with its user, or the error that says why there is none. */
	function currentSubject(context: AccountsContext<D>): string {
		const current = context.session.current
		if (!current) throw new ApiError('UNAUTHENTICATED', 401)
		if (current.subject === undefined) throw new ApiError('SESSION_SUBJECT_REQUIRED', 409)
		return current.subject
	}

	/** The account of the session of the request: one that was deleted or disabled cannot change anything. */
	async function currentAccount(context: AccountsContext<D>): Promise<AccountRecord<X>> {
		const account = await store.findById(currentSubject(context))
		if (!account || account.disabledAt !== null) throw new ApiError('UNAUTHENTICATED', 401)
		return account
	}

	/** The mail flows, or the error that says what is missing. */
	function mailing(): NonNullable<typeof flows> {
		if (!flows) throw new TypeError('createAccounts needs mail for this flow')
		return flows
	}

	/** Checks a sign-up and hashes its password: the part that is the same whoever owns the email. */
	async function registration(context: AccountsContext<D>, input: AccountRegistration): Promise<{ readonly email: string; readonly passwordHash: string; readonly extra: X | undefined } | { readonly error: Exclude<AccountsFailure, 'email-taken'> }> {
		const email = normalizedEmail(input?.email)
		if (email === undefined) return { error: 'invalid-email' }
		let extra: X | undefined
		if (options.extra) {
			const checked = await options.extra['~standard'].validate(input.extra ?? {})
			if (checked.issues) return { error: 'invalid-extra' }
			extra = checked.value
		}
		if (!(await acceptable(input.password))) return { error: 'weak-password' }
		await flows?.throttle(context, verification, email)
		// Hash before looking at the email: a taken email costs the same as a new one.
		return { email, passwordHash: await passwords.hash(input.password), extra }
	}

	/** The sign-up of a service that requires a verified email: one answer, before looking at the email. */
	async function registerPending(context: AccountsContext<D>, input: AccountRegistration): Promise<{ readonly pending: true } | { readonly error: Exclude<AccountsFailure, 'email-taken'> }> {
		const { background, mailer, sendLink } = mailing()
		const run = background(context)
		const checked = await registration(context, input)
		if ('error' in checked) return checked
		run(async (locale) => {
			const created = await store.create(checked)
			const account = created === 'email-taken' ? await store.findByEmail(checked.email) : created
			if (!account || account.disabledAt !== null) return
			// An unverified account keeps its password: whoever signs up again must not change it.
			if (account.emailVerifiedAt === null) await sendLink(verification, account, locale)
			else await mailer.sendNotice('account-exists', account, locale)
		})
		return { pending: true }
	}

	const { totp, mfaGuard } = given
	const secondFactor = totp || mfaGuard ? secondFactorFlows<X, D>({ totp, mfaGuard }, { store, checkCredentials, openSession, currentAccount, provePassword, publicAccount }) : undefined

	const service: Accounts<X, D> = {
		async register(context, input) {
			const run = flows?.background(context)
			const checked = await registration(context, input)
			if ('error' in checked) return checked
			const created = await store.create(checked)
			if (created === 'email-taken') return { error: 'email-taken' }
			run?.((locale) => mailing().sendLink(verification, created, locale))
			if (!signInOnRegister) return { account: publicAccount(created) }
			return { account: await signIn(context, created) }
		},

		async login(context, input) {
			const { account, passwordHash } = await checkCredentials(context, input)
			return { account: await openSession(context, account, passwordHash) }
		},

		async logout(context, logoutOptions = {}) {
			const scope = logoutOptions.scope ?? 'current'
			if (scope === 'current') {
				await context.session.revoke()
				return {}
			}
			if (scope !== 'others' && scope !== 'all') throw new TypeError('logout scope must be "current", "others" or "all"')
			currentSubject(context)
			const revoked = scope === 'others' ? await context.session.revokeOthers() : await context.session.revokeAll()
			return { revoked }
		},

		async changePassword(context, input) {
			const run = flows?.background(context)
			const account = await currentAccount(context)
			// A length the policy refuses says nothing about the current password: checked first, it
			// does not spend an attempt of the guard.
			if (!allowedLength(input?.next)) return { error: 'weak-password' }
			await provePassword(context, account, input?.current)
			if (!(await acceptable(input.next))) return { error: 'weak-password' }
			const passwordHash = await passwords.hash(input.next)
			const updated = await store.update(account.id, { passwordHash }, { expectedUpdatedAt: account.updatedAt })
			if (!updated) throw new ApiError('CONFLICT', 409)
			run?.((locale) => mailing().mailer.sendNotice('password-changed', updated, locale))
			// The password is the new one: every other way in is closed, and so is the old cookie. Both
			// are tried even if one fails.
			await allDone([context.session.revokeOthers(), options.tokens?.revokeSubject(account.id)])
			return { account: publicAccount(updated) }
		},

		async requestEmailVerification(context) {
			const { background, sendLink, throttle } = mailing()
			assertMutation(context)
			const run = background(context)
			const account = await currentAccount(context)
			if (account.emailVerifiedAt !== null) return { error: 'already-verified' }
			await throttle(context, verification, account.email)
			run((locale) => sendLink(verification, account, locale))
			return { requested: true }
		},

		async verifyEmail(context, input) {
			const { accountOf, background, sessions, tokens } = mailing()
			assertMutation(context)
			const run = background(context)
			const check = { purpose: verification.purpose }
			const account = await accountOf(await tokens.peek(input?.token, check))
			if (!account) return { error: 'invalid-token' }
			// The link proves who owns the address; the password, who created the account. Someone else may
			// have signed up with this address first, and its owner must not verify that password.
			await provePassword(context, account, input.password)
			if (!(await tokens.consume(input.token, check))) return { error: 'invalid-token' }
			// Only while it is the account that was checked, with the same password.
			const updated = await store.update(account.id, { emailVerifiedAt: account.emailVerifiedAt ?? Date.now() }, { expectedUpdatedAt: account.updatedAt })
			if (!updated) throw new ApiError('CONFLICT', 409)
			const closeAll = () => sessions.revokeSubject(account.id)
			await revokeOrRetry(context.session.current?.subject === account.id ? context.session.revokeOthers() : closeAll(), closeAll, run)
			return { account: publicAccount(updated) }
		},

		async requestPasswordReset(context, input) {
			const { background, sendLink, throttle } = mailing()
			assertMutation(context)
			const run = background(context)
			const email = normalizedEmail(input?.email)
			if (email === undefined) return { error: 'invalid-email' }
			await throttle(context, passwordReset, email)
			run(async (locale) => {
				const account = await store.findByEmail(email)
				if (account && account.disabledAt === null) await sendLink(passwordReset, account, locale)
			})
			return { requested: true }
		},

		async peekPasswordReset(context, token) {
			const { tokens } = mailing()
			context.responseHeaders?.set('referrer-policy', 'same-origin')
			context.responseHeaders?.set('cache-control', 'no-store')
			const grant = await tokens.peek(token, { purpose: passwordReset.purpose })
			return grant && { expiresAt: grant.expiresAt }
		},

		async resetPassword(context, input) {
			const { accountOf, background, mailer, sessions, tokens } = mailing()
			assertMutation(context)
			const run = background(context)
			if (!allowedLength(input?.password)) return { error: 'weak-password' }
			// Without a valid link, nothing is hashed or looked up in a breach service.
			const check = { purpose: passwordReset.purpose }
			if (!(await tokens.peek(input.token, check))) return { error: 'invalid-token' }
			if (!(await acceptable(input.password))) return { error: 'weak-password' }
			// Hash before spending the link: a failure here leaves it valid.
			const passwordHash = await passwords.hash(input.password)
			// Of two simultaneous requests with the same link, only one gets the account.
			const account = await accountOf(await tokens.consume(input.token, check))
			if (!account) return { error: 'invalid-token' }
			// The link reached the address, so it is verified too.
			const updated = await store.update(account.id, { passwordHash, emailVerifiedAt: account.emailVerifiedAt ?? Date.now() })
			if (!updated) return { error: 'invalid-token' }
			run((locale) => mailer.sendNotice('password-changed', updated, locale))
			// Every way in with the old password is closed. A session of the account in this browser goes
			// through its handle, which clears the cookie and lets this request finish.
			const closeAll = () => sessions.revokeSubject(account.id)
			const revokeTokens = () => tokens.revokeSubject(account.id)
			await allDone([revokeOrRetry(context.session.current?.subject === account.id ? context.session.revokeAll() : closeAll(), closeAll, run), revokeOrRetry(revokeTokens(), revokeTokens, run)])
			return { account: publicAccount(updated) }
		},
	}
	const base = requireVerified ? { ...service, register: registerPending } : service
	return secondFactor ? { ...base, ...secondFactor } : base
}
