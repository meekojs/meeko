import type { Unsubscribe } from '../socket/runtime'
import type { DevAllowedHosts } from './dev-hosts'
import type { RateLimitHit } from './rate-limit'
import type { RequestContext } from './request-context'

import { timingSafeEqual } from '../../shared/timing-safe-equal'
import { ApiError, SessionRevokedError, SessionSecurityError } from '../errors'
import { encodeBase64Url } from './base64url'
import { isDevOriginAllowed, rejectedDevOriginMessage } from './dev-hosts'
import { warnOnce } from './env'
import { countRateLimit, MemoryRateCounter } from './rate-limit'
import { createWaitingSession, hasWaitingSession, isWaitingData, readWaitingSession, waitingContent, waitingData, type WaitingSessionHandle } from './waiting-session'
import { isWellFormedText } from './well-formed'

/**
 * Forma de los datos de sesión de la aplicación (desde `1.2`). Está vacía: la aplicación la
 * declara una vez con una aumentación de módulo y, a partir de ahí, `context.session.current.data`
 * y `context.session.create(data)` quedan tipados en páginas, API, RPC, Socket, `authorize` y
 * `locals`. Sin declaración, los datos son `unknown`. El tipo no valida en ejecución.
 *
 * @since 1.2.0
 * @example
 * ```ts
 * // server/types/session.d.ts
 * import type {} from "@meekojs/meeko/server";
 * declare module "@meekojs/meeko/server" {
 *   interface MeekoSession { user: string; role: "owner" | "staff" }
 * }
 * ```
 * @see https://meekojs.com/docs/framework#tipos-de-la-sesión-meekosession
 */
// Empty on purpose: applications add their fields through module augmentation.
export interface MeekoSession {}

/**
 * Datos de la sesión de la aplicación (desde `1.2`): {@link MeekoSession} si la aplicación la
 * declara, o `unknown` si no. Es el tipo de `RequestContext.session.current.data`.
 *
 * @since 1.2.0
 * @example
 * ```ts
 * import type { SessionData } from "@meekojs/meeko/server";
 *
 * export function ownerOf(data: SessionData): string | undefined {
 *   return data.role === "owner" ? data.user : undefined;
 * }
 * ```
 * @see https://meekojs.com/docs/framework#tipos-de-la-sesión-meekosession
 */
export type SessionData = [keyof MeekoSession] extends [never] ? unknown : MeekoSession

/**
 * Registro de una sesión en el store. El ID es opaco y aleatorio; `familyId` se conserva al rotar.
 *
 * @typeParam T Datos de la aplicación en la sesión.
 * @example
 * ```ts
 * const handle = context.session;
 * const record = await handle.create({ userId: "u_123" });
 * console.log(record.id !== record.familyId, new Date(record.expiresAt));
 * ```
 * @see https://meekojs.com/docs/framework#sesiones-y-seguridad
 */
export interface SessionRecord<T = unknown> {
	/** ID opaco de la sesión, el valor de la cookie. */
	id: string
	/** Linaje opaco y estable para revocar de forma atómica tras una o varias rotaciones. */
	familyId?: string
	/** Token CSRF de la sesión; cambia en cada rotación. */
	csrfToken: string
	/** Datos de la aplicación. */
	data: T
	/** Emisión de este ID (creación o última rotación), en milisegundos desde la época. */
	createdAt: number
	/** Fecha de caducidad, en milisegundos desde la época. */
	expiresAt: number
	/**
	 * Inicio de sesión, en milisegundos desde la época: lo fija cada `create()` y lo conservan
	 * `rotate()` y `revokeOthers()`, a diferencia de `createdAt`. Un registro anterior a `1.15` no lo
	 * tiene: se toma `createdAt`, y la primera rotación lo guarda así.
	 * @since 1.15.0
	 */
	signedInAt?: number
	/**
	 * Duración propia de la sesión en milisegundos, fijada con `create(data, { ttlMs })`; `rotate()`
	 * la conserva. Sin ella, la sesión usa `SessionManager.ttlMs`.
	 * @since 1.2.0
	 */
	ttlMs?: number
	/**
	 * Usuario de la sesión, fijado con `create(data, { subject })`: un texto opaco, como el ID del
	 * usuario, que permite listar y revocar todas sus sesiones. `rotate()` lo conserva.
	 * @since 1.15.0
	 */
	subject?: string
	/**
	 * Última actividad registrada, en milisegundos desde la época. Sólo se guarda en las sesiones con
	 * `subject` o con cierre por inactividad, y se actualiza como mucho una vez por intervalo.
	 * @since 1.15.0
	 */
	lastSeenAt?: number
	/**
	 * Inactividad máxima propia de la sesión en milisegundos, fijada con `create(data, { idleMs })`;
	 * `rotate()` la conserva. Sin ella, la sesión usa `SessionManager.idleMs`.
	 * @since 1.15.0
	 */
	idleMs?: number
	/**
	 * `User-Agent` de la petición que creó la sesión, sin caracteres de control y recortado a 256
	 * caracteres, para reconocer el dispositivo en `listSessions()`. Sólo en sesiones con `subject`.
	 * @since 1.15.0
	 */
	userAgent?: string
}

/**
 * Una sesión de un usuario tal como la devuelven `SessionManager.listSessions` y
 * `SessionHandle.listSessions` (desde `1.15`): sin el ID de la cookie, el token CSRF ni los datos.
 * `id` es un identificador público derivado de la familia, que se puede mostrar en el navegador y
 * devolver a `revokeSession`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * // server/api/account/sessions.get.ts
 * import { defineApiRoute } from "@meekojs/meeko/server";
 * import type { SessionInfo } from "@meekojs/meeko/server";
 *
 * export default defineApiRoute({
 *   auth: "required",
 *   handler: async ({ context }): Promise<SessionInfo[]> => context.session.listSessions(),
 * });
 * ```
 * @see https://meekojs.com/docs/framework-auth#sesiones-de-un-usuario
 */
export interface SessionInfo {
	/**
	 * Identificador público y estable de la sesión (se conserva al rotar): un resumen SHA-256 de su
	 * familia, de 22 caracteres base64url. No sirve para autenticarse.
	 */
	readonly id: string
	/** Emisión del ID actual (creación o última rotación), en milisegundos desde la época. */
	readonly createdAt: number
	/**
	 * Inicio de sesión, en milisegundos desde la época: a diferencia de `createdAt`, la rotación lo
	 * conserva. En las sesiones guardadas sin él (anteriores a `1.15`), `createdAt`.
	 */
	readonly signedInAt: number
	/** Última actividad registrada; `createdAt` si no hay ninguna. */
	readonly lastSeenAt: number
	/** Caducidad absoluta, en milisegundos desde la época. */
	readonly expiresAt: number
	/** `User-Agent` recortado de la petición que creó la sesión, si lo había. */
	readonly userAgent?: string
	/** Si es la sesión de la petición; siempre `false` en `SessionManager.listSessions`. */
	readonly current: boolean
}

/**
 * Opciones de `SessionManager.revokeSubject` (desde `1.15`).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { SessionRevokeSubjectOptions } from "@meekojs/meeko/server";
 *
 * const current = context.session.current!;
 * const options: SessionRevokeSubjectOptions = { except: current.familyId };
 * await sessions.revokeSubject(current.subject!, options);
 * ```
 */
export interface SessionRevokeSubjectOptions {
	/** `familyId` de una sesión que se conserva, por ejemplo la de la petición. */
	readonly except?: string
}

/**
 * Opciones de `SessionHandle.create`.
 *
 * @since 1.2.0
 * @example
 * ```ts
 * import type { SessionCreateOptions } from "@meekojs/meeko/server";
 *
 * const staff: SessionCreateOptions = { ttlMs: 12 * 60 * 60 * 1000 };
 * await context.session.create({ userId: "u_123", role: "staff" }, staff);
 * ```
 * @see https://meekojs.com/docs/framework#duración-de-cada-sesión
 */
export interface SessionCreateOptions {
	/**
	 * Duración de esta sesión en milisegundos, un entero positivo. Fija la caducidad en el store y el
	 * `Max-Age` de la cookie, y se conserva al rotar. Por defecto, `SessionManager.ttlMs`.
	 */
	readonly ttlMs?: number
	/**
	 * Inactividad máxima de esta sesión en milisegundos, un entero positivo (desde `1.15`): sin
	 * actividad durante ese tiempo, la sesión se cierra aunque no haya caducado. Se conserva al rotar.
	 * Por defecto, `SessionManager.idleMs`. Exige un store con `touch`.
	 */
	readonly idleMs?: number
	/**
	 * Usuario de la sesión (desde `1.15`): un texto opaco de 1 a 256 caracteres sin caracteres de
	 * control ni surrogates sueltos (Unicode bien formado), como el ID del usuario (mejor que el
	 * correo, que puede cambiar). Permite listar y revocar sus sesiones con `listSessions`,
	 * `revokeOthers`, `revokeAll` y `SessionManager.revokeSubject`. Exige un store con `listSubject`
	 * y `revokeSubject`. Cada usuario tiene como mucho `SessionManager.maxSessionsPerSubject`
	 * sesiones: al superarlo, se revocan las de actividad más antigua.
	 */
	readonly subject?: string
}

function validTtl(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

/** Longest accepted subject, in UTF-16 code units. */
const maxSubjectLength = 256
/** Longest stored User-Agent label, in characters. */
const maxUserAgentLength = 256
/** Default of `SessionOptions.maxSessionsPerSubject`. */
const defaultMaxSessionsPerSubject = 50
/**
 * Deepest nesting of session data. Redis's Lua JSON decoder refuses more than 1000 levels in a
 * whole record, so the data keeps well below it.
 */
const maxDataDepth = 512

/**
 * @internal Whether `value` can be a session subject: a nonempty string of at most 256 UTF-16 code
 * units without control characters or unpaired surrogates. Stores use it to validate what they read
 * back.
 */
export function isValidSessionSubject(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= maxSubjectLength && !/[\u0000-\u001f\u007f]/.test(value) && isWellFormedText(value)
}

/** The validated subject; the message never repeats the value, which may be personal data. */
function checkedSubject(value: unknown): string {
	if (!isValidSessionSubject(value)) throw new TypeError('Invalid session subject: use a nonempty string of at most 256 characters without control characters or unpaired surrogates')
	return value
}

/**
 * Refuses data that a persistent store could not read back: a string or key with an unpaired
 * surrogate (Redis's Lua decoder rejects the escape `JSON.stringify` writes, SQL drivers replace it
 * with U+FFFD) or a nesting deeper than {@link maxDataDepth}. The message never repeats the value.
 */
function assertStorableData(value: unknown, depth = 0): void {
	if (typeof value === 'string') {
		if (!isWellFormedText(value)) throw new TypeError('Session data has a string with an unpaired surrogate (not well-formed Unicode), which the session store cannot read back')
		return
	}
	if (value === null || typeof value !== 'object') return
	if (depth >= maxDataDepth) throw new TypeError(`Session data is nested more than ${maxDataDepth} levels deep`)
	if (Array.isArray(value)) {
		for (const item of value) assertStorableData(item, depth + 1)
		return
	}
	for (const [key, item] of Object.entries(value)) {
		if (!isWellFormedText(key)) throw new TypeError('Session data has a key with an unpaired surrogate (not well-formed Unicode), which the session store cannot read back')
		assertStorableData(item, depth + 1)
	}
}

/** A short device label from the `User-Agent` header: control characters removed, at most 256 characters. */
function deviceLabel(header: string | null | undefined): string | undefined {
	if (!header) return undefined
	const clean = header
		.slice(0, 4 * maxUserAgentLength)
		.replace(/[\u0000-\u001f\u007f\s]+/g, ' ')
		.trim()
	if (!clean) return undefined
	// By code points, so a surrogate pair is never cut in half.
	return Array.from(clean).slice(0, maxUserAgentLength).join('')
}

/** @internal The SHA-256 of `value` in base64url, for index keys that must not carry it in clear. */
export async function sessionDigest(value: string): Promise<string> {
	return encodeBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
}

/**
 * The public id of a session family: the first 16 bytes of a domain-separated SHA-256, in
 * base64url. The family id never leaves the server: it keys the store's indexes and the
 * revocation channel, so it is kept out of pages, logs and analytics the browser can reach.
 */
async function publicSessionId(familyId: string): Promise<string> {
	return (await sessionDigest(`meeko:session-public-id:${familyId}`)).slice(0, 22)
}

function familyOf(record: SessionRecord<unknown>): string {
	return record.familyId ?? record.id
}

/** When the user signed in: `signedInAt`, or the last emission for records stored without it. */
function signedInOf(record: SessionRecord<unknown>): number {
	return typeof record.signedInAt === 'number' && Number.isFinite(record.signedInAt) ? record.signedInAt : record.createdAt
}

function lastSeenOf(record: SessionRecord<unknown>): number {
	return typeof record.lastSeenAt === 'number' && Number.isFinite(record.lastSeenAt) ? record.lastSeenAt : record.createdAt
}

/** Oldest activity first, then oldest emission: the order in which sessions over the cap are evicted. */
function byOldestActivity(a: SessionRecord<unknown>, b: SessionRecord<unknown>): number {
	return lastSeenOf(a) - lastSeenOf(b) || a.createdAt - b.createdAt
}

/**
 * How long activity goes unrecorded at most: a tenth of the idle timeout, never more than a
 * minute. The session may therefore close after 90 % of `idleMs` of real inactivity.
 */
function touchInterval(idleMs: number | undefined): number {
	return idleMs === undefined ? 60_000 : Math.max(1, Math.min(Math.floor(idleMs / 10), 60_000))
}

/** What each capability of `SessionOptions.requires` needs from the store, and which stores offer it. */
const capabilityNeeds: Readonly<Record<SessionCapability, { readonly methods: readonly ('listSubject' | 'revokeSubject' | 'touch')[]; readonly feature: string; readonly stores: string }>> = {
	subjects: {
		methods: ['listSubject', 'revokeSubject'],
		feature: 'Sessions per subject need',
		stores: 'MemorySessionStore, RedisSessionStore, or SqlSessionStore with a driver that implements listBySubject and revokeSubject (D1SessionDriver with userSessions: true)',
	},
	idle: {
		methods: ['touch'],
		feature: 'The session idle timeout needs',
		stores: 'MemorySessionStore, RedisSessionStore, or SqlSessionStore with a driver that implements touch (D1SessionDriver with userSessions: true)',
	},
}

/** The store methods that `capability` needs and `store` lacks. */
function missingMethods(store: SessionStore<unknown>, capability: SessionCapability): string[] {
	return capabilityNeeds[capability].methods.filter((method) => typeof store[method] !== 'function')
}

/** The configuration error of a store without `capability`, naming the methods it lacks and the stores that have them. */
function unsupported(capability: SessionCapability, missing: readonly string[] = capabilityNeeds[capability].methods, declared = false): Error {
	const { feature, methods, stores } = capabilityNeeds[capability]
	const hint = declared ? `SessionManager declares requires: ['${capability}']` : `Declare requires: ['${capability}'] in SessionManager to check it at startup`
	return new Error(`${feature} a SessionStore with ${methods.join(' and ')}, and this one lacks ${missing.join(' and ')}: use ${stores}. ${hint}.`)
}

function subjectsUnsupported(): Error {
	return unsupported('subjects')
}

function idleUnsupported(): Error {
	return unsupported('idle')
}

/**
 * Fails at startup when the store lacks a capability the application declares in
 * `SessionOptions.requires`, instead of at the first login that uses it.
 */
function assertCapabilities(store: SessionStore<unknown>, requires: readonly SessionCapability[] | undefined): void {
	if (requires === undefined) return
	if (!Array.isArray(requires)) throw new TypeError('SessionManager requires must be an array of capabilities: "subjects", "idle"')
	for (const capability of requires) {
		if (!Object.hasOwn(capabilityNeeds, capability)) throw new TypeError(`Unknown session capability in requires: ${JSON.stringify(capability)}; use "subjects" or "idle"`)
		const missing = missingMethods(store, capability)
		if (missing.length) throw unsupported(capability, missing, true)
	}
}

/** @internal Whether `store` can index and revoke the sessions of a subject. */
export function supportsSubjects<T>(store: SessionStore<T>): store is SessionStore<T> & Required<Pick<SessionStore<T>, 'listSubject' | 'revokeSubject'>> {
	return typeof store.listSubject === 'function' && typeof store.revokeSubject === 'function'
}

/**
 * What a new record inherits besides its data: its own TTL and idle timeout, user, device and
 * sign-in time (a new sign-in when absent).
 */
interface RecordMeta {
	readonly ttlMs?: number | undefined
	readonly idleMs?: number | undefined
	readonly subject?: string | undefined
	readonly userAgent?: string | undefined
	readonly signedInAt?: number | undefined
}

/**
 * What rotation keeps: TTL and idle timeout (when valid; records before 1.2 have none), user,
 * device and sign-in time (the last emission for records stored without it).
 */
function inheritedMeta(record: SessionRecord<unknown>): RecordMeta {
	return {
		ttlMs: validTtl(record.ttlMs) ? record.ttlMs : undefined,
		idleMs: validTtl(record.idleMs) ? record.idleMs : undefined,
		subject: isValidSessionSubject(record.subject) ? record.subject : undefined,
		userAgent: typeof record.userAgent === 'string' ? record.userAgent : undefined,
		signedInAt: signedInOf(record),
	}
}

/**
 * @internal The hosts of `dev.allowedHosts` and `MEEKO_ALLOWED_HOSTS`, which `createServerApp`
 * gives the app's manager outside production (`ServerAppOptions.devAllowedHosts`). Read it from
 * the manager; a production manager never has it.
 */
export const devAllowedHosts: unique symbol = Symbol.for('meeko.session.devAllowedHosts') as never

/** @internal Sets {@link devAllowedHosts} on a manager that is not in production. */
export const allowDevHosts: unique symbol = Symbol.for('meeko.session.allowDevHosts') as never

/**
 * Whether `Origin` is the request's own origin (the public origin behind `createServerApp`) or
 * one of `allowedOrigins`. A missing Origin is never allowed. With `dev` (only `meeko dev` passes
 * it), an origin that `dev.allowedHosts` names also passes, and a refusal warns once per origin
 * with the option that allows it.
 */
export function isAllowedOrigin(request: Request, allowedOrigins: readonly string[], dev?: DevAllowedHosts): boolean {
	const origin = request.headers.get('origin')
	if (origin !== null && (origin === new URL(request.url).origin || allowedOrigins.includes(origin))) return true
	if (dev === undefined) return false
	if (origin !== null && isDevOriginAllowed(origin, request.url, dev)) return true
	warnOnce(`dev-origin:${origin ?? ''}`, rejectedDevOriginMessage(origin))
	return false
}

/**
 * Whether a mutation may run: {@link isAllowedOrigin} with the allowed origins of a manager, and its
 * dev hosts if it has them. Since 1.10 Fetch Metadata comes first: when the browser marks the
 * request `cross-site` or `same-site` (`Sec-Fetch-Site`), only an origin the application lists
 * (`allowedOrigins`, or `dev.allowedHosts` in `meeko dev`) passes, whatever `Origin` claims.
 * `same-origin`, `none` and a request without the header (an older browser, a script, the SSR
 * clients) are decided by `Origin` alone, as before.
 */
export function isSessionOriginAllowed(request: Request, sessions: Pick<SessionManager, 'allowedOrigins'>): boolean {
	const allowed = sessions.allowedOrigins ?? []
	const dev = (sessions as { [devAllowedHosts]?: DevAllowedHosts })[devAllowedHosts]
	const site = request.headers.get('sec-fetch-site')?.trim().toLowerCase()
	if (site === 'cross-site' || site === 'same-site') {
		const origin = request.headers.get('origin')
		if (origin !== null && allowed.includes(origin)) return true
		if (dev !== undefined && origin !== null && isDevOriginAllowed(origin, request.url, dev)) return true
		if (dev !== undefined) warnOnce(`fetch-site:${origin ?? ''}`, `[meeko] Mutación rechazada (403 INVALID_ORIGIN): el navegador la marca Sec-Fetch-Site: ${site} y su Origin (${origin ?? 'ninguno'}) no está en allowedOrigins.`)
		return false
	}
	return isAllowedOrigin(request, allowed, dev)
}

/**
 * Almacén de sesiones. En producción `SessionManager` exige `persistent: true`, `replace` atómico y
 * `revokeFamily`. Meeko incluye `MemorySessionStore` (desarrollo), `RedisSessionStore` y
 * `SqlSessionStore`.
 *
 * @typeParam T Datos de la aplicación en la sesión.
 * @example
 * ```ts
 * import type { SessionRecord, SessionStore } from "@meekojs/meeko/server";
 *
 * class LoggingStore<T> implements SessionStore<T> {
 *   readonly persistent = true;
 *   constructor(private readonly inner: Required<SessionStore<T>>) {}
 *   get(id: string) { return this.inner.get(id); }
 *   set(record: SessionRecord<T>) { return this.inner.set(record); }
 *   delete(id: string) { return this.inner.delete(id); }
 *   replace(previousId: string, record: SessionRecord<T>) { return this.inner.replace(previousId, record); }
 *   async revokeFamily(familyId: string) { console.info("revoke", familyId); await this.inner.revokeFamily(familyId); }
 * }
 * ```
 * @see https://meekojs.com/docs/framework#sesiones-y-seguridad
 */
export interface SessionStore<T = unknown> {
	/** Declara de forma explícita que los registros sobreviven a los reinicios del proceso. */
	readonly persistent?: boolean
	/** Lee la sesión activa con ese ID, o `undefined` si no existe, caducó o ya no es la activa de su familia. */
	get(id: string): Promise<SessionRecord<T> | undefined>
	/** Guarda una sesión nueva. */
	set(record: SessionRecord<T>): Promise<void>
	/** Borra una sesión. */
	delete(id: string): Promise<void>
	/** Sustituye de forma atómica un ID existente de la misma familia; `false` si ya no existe. */
	replace?(previousId: string, record: SessionRecord<T>): Promise<boolean>
	/** Revoca de forma atómica el ID activo de la familia, aunque el handle sea anterior a una rotación. */
	revokeFamily?(familyId: string): Promise<void>
	/**
	 * Notifica las llamadas a `revokeFamily` de todas las instancias que comparten el store, para que
	 * se detengan las peticiones en curso y los sockets de esa familia. Se resuelve cuando las
	 * notificaciones ya llegan.
	 */
	subscribeRevocations?(listener: (familyId: string) => void): Unsubscribe | Promise<Unsubscribe>
	/**
	 * Cuenta una petición en la ventana fija `key` de `windowMs` milisegundos y devuelve el total de
	 * la ventana y cuánto falta para la siguiente (desde `1.2`). Lo usa la opción `rateLimit` de API y
	 * RPC; debe ser atómico entre instancias y rechazar si el almacenamiento falla, para que la
	 * petición se rechace. Sin él, los límites se cuentan en la memoria de cada instancia.
	 */
	rateLimit?(key: string, windowMs: number): Promise<RateLimitHit>
	/**
	 * Devuelve las sesiones activas del usuario `subject` (desde `1.15`): las de los registros cuyo
	 * `subject` coincide, una por familia. Puede devolver alguna caducada, que Meeko descarta. Con
	 * `revokeSubject`, permite `create(data, { subject })` y la gestión de las sesiones de un usuario.
	 */
	listSubject?(subject: string): Promise<SessionRecord<T>[]>
	/**
	 * Revoca todas las sesiones del usuario `subject` salvo la familia `exceptFamilyId`, si se indica,
	 * y devuelve los `familyId` revocados (desde `1.15`). Debe ser atómico frente a las creaciones y
	 * rotaciones concurrentes de ese usuario, y notificar cada familia como `revokeFamily` a las
	 * demás instancias si el store tiene `subscribeRevocations`.
	 */
	revokeSubject?(subject: string, exceptFamilyId?: string): Promise<string[]>
	/**
	 * Revoca de forma atómica las sesiones más antiguas del usuario `subject` (por `lastSeenAt`, o
	 * `createdAt` sin él) hasta dejar como mucho `max`, sin tocar nunca la familia `keepFamilyId`, y
	 * devuelve los `familyId` revocados (desde `1.15`). Debe notificarlos como `revokeFamily` si el
	 * store tiene `subscribeRevocations`. Opcional: sin él, `SessionManager` aplica
	 * `maxSessionsPerSubject` con `listSubject` y `revokeFamily`, sin atomicidad frente a inicios de
	 * sesión simultáneos.
	 */
	trimSubject?(subject: string, max: number, keepFamilyId: string): Promise<string[]>
	/**
	 * Registra actividad en la sesión activa `id`: guarda `lastSeenAt` y, si el store caduca las
	 * claves por sí mismo, puede acortar su caducidad a `idleMs` (desde `1.15`). Resuelve `false` si la
	 * sesión ya no existe, caducó o dejó de ser la activa de su familia. Lo exige el cierre por
	 * inactividad (`idleMs`).
	 */
	touch?(id: string, lastSeenAt: number, idleMs?: number): Promise<boolean>
	/** Libera los recursos propios del store. */
	close?(): Promise<void>
}

/**
 * Store de sesiones en memoria, sólo para desarrollo: no es persistente y `SessionManager` lo
 * rechaza en producción. Avisa de las revocaciones a los gestores del mismo proceso.
 *
 * @typeParam T Datos de la aplicación en la sesión.
 * @example
 * ```ts
 * import { MemorySessionStore, SessionManager } from "@meekojs/meeko/server";
 *
 * export default defineServerRuntime(({ production, prerendering }) => ({
 *   sessions: new SessionManager({ store: new MemorySessionStore(), production: production && !prerendering }),
 * }));
 * ```
 * @see https://meekojs.com/docs/framework#sesiones-y-seguridad
 */
export class MemorySessionStore<T = unknown> implements SessionStore<T> {
	/** Marca el store como exclusivo de desarrollo. */
	readonly developmentOnly = true
	readonly persistent = false
	private readonly records = new Map<string, SessionRecord<T>>()
	private readonly families = new Map<string, string>()
	/** Families of each subject; every change runs synchronously, so it is atomic in the process. */
	private readonly subjects = new Map<string, Set<string>>()
	private readonly revocationListeners = new Set<(familyId: string) => void>()
	async get(id: string): Promise<SessionRecord<T> | undefined> {
		const record = this.records.get(id)
		if (record && record.expiresAt <= Date.now()) {
			await this.delete(id)
			return undefined
		}
		if (record && this.families.get(record.familyId ?? record.id) !== id) return undefined
		return record
	}
	async set(record: SessionRecord<T>): Promise<void> {
		const familyId = record.familyId ?? record.id
		const existing = this.records.get(record.id)
		if (existing && (existing.familyId ?? existing.id) !== familyId) throw new Error('Session id cannot change family')
		const active = this.families.get(familyId)
		if (active && active !== record.id) throw new Error('Session family already has an active id')
		this.records.set(record.id, { ...record, familyId })
		this.families.set(familyId, record.id)
		this.index(record.subject, familyId)
	}
	async delete(id: string): Promise<void> {
		const record = this.records.get(id)
		this.records.delete(id)
		if (record && this.families.get(record.familyId ?? record.id) === id) {
			this.families.delete(record.familyId ?? record.id)
			this.unindex(record.subject, record.familyId ?? record.id)
		}
	}
	async replace(previousId: string, record: SessionRecord<T>): Promise<boolean> {
		const previous = this.records.get(previousId)
		if (!previous || previous.expiresAt <= Date.now()) {
			await this.delete(previousId)
			return false
		}
		const familyId = previous.familyId ?? previous.id
		if (record.familyId !== familyId || this.families.get(familyId) !== previousId) return false
		// A family changes subject only from none to one; SessionHandle starts a new family otherwise.
		if (previous.subject !== undefined && previous.subject !== record.subject) return false
		this.records.set(record.id, record)
		this.families.set(familyId, record.id)
		this.records.delete(previousId)
		this.index(record.subject, familyId)
		return true
	}
	async revokeFamily(familyId: string): Promise<void> {
		const active = this.families.get(familyId)
		if (active) {
			this.unindex(this.records.get(active)?.subject, familyId)
			this.records.delete(active)
		}
		this.families.delete(familyId)
		this.notify(familyId)
	}
	/** Las sesiones activas de `subject`, desde el índice en memoria (desde `1.15`). */
	async listSubject(subject: string): Promise<SessionRecord<T>[]> {
		const now = Date.now()
		const found: SessionRecord<T>[] = []
		for (const familyId of [...(this.subjects.get(subject) ?? [])]) {
			const record = this.active(familyId)
			if (record && record.subject === subject && record.expiresAt > now) found.push(record)
			else if (!record || record.subject !== subject) this.unindex(subject, familyId)
		}
		return found
	}
	/** Revoca de una vez las familias de `subject` salvo `exceptFamilyId` y avisa de cada una (desde `1.15`). */
	async revokeSubject(subject: string, exceptFamilyId?: string): Promise<string[]> {
		const revoked: string[] = []
		for (const familyId of [...(this.subjects.get(subject) ?? [])]) {
			if (familyId === exceptFamilyId) continue
			const record = this.active(familyId)
			this.unindex(subject, familyId)
			if (!record || record.subject !== subject) continue
			this.records.delete(record.id)
			this.families.delete(familyId)
			revoked.push(familyId)
		}
		// Listeners run after every deletion, so none of them sees a half-revoked subject.
		for (const familyId of revoked) this.notify(familyId)
		return revoked
	}
	/**
	 * Revoca de una vez las sesiones de actividad más antigua de `subject` hasta dejar `max`, sin
	 * tocar `keepFamilyId`, y avisa de cada una (desde `1.15`).
	 */
	async trimSubject(subject: string, max: number, keepFamilyId: string): Promise<string[]> {
		const now = Date.now()
		const live: SessionRecord<T>[] = []
		for (const familyId of [...(this.subjects.get(subject) ?? [])]) {
			const record = this.active(familyId)
			if (record && record.subject === subject && record.expiresAt > now) live.push(record)
			else if (!record || record.subject !== subject) this.unindex(subject, familyId)
		}
		const revoked: string[] = []
		let excess = live.length - max
		for (const record of live.sort(byOldestActivity)) {
			if (excess <= 0) break
			const familyId = record.familyId ?? record.id
			if (familyId === keepFamilyId) continue
			this.records.delete(record.id)
			this.families.delete(familyId)
			this.unindex(subject, familyId)
			revoked.push(familyId)
			excess--
		}
		for (const familyId of revoked) this.notify(familyId)
		return revoked
	}
	/** Guarda `lastSeenAt` en la sesión activa `id` (desde `1.15`). */
	async touch(id: string, lastSeenAt: number): Promise<boolean> {
		const record = this.records.get(id)
		if (!record || record.expiresAt <= Date.now() || this.families.get(record.familyId ?? record.id) !== id) return false
		this.records.set(id, { ...record, lastSeenAt: Math.max(lastSeenAt, record.lastSeenAt ?? 0) })
		return true
	}
	private active(familyId: string): SessionRecord<T> | undefined {
		const id = this.families.get(familyId)
		return id === undefined ? undefined : this.records.get(id)
	}
	private index(subject: string | undefined, familyId: string): void {
		if (subject === undefined) return
		let families = this.subjects.get(subject)
		if (!families) {
			families = new Set()
			this.subjects.set(subject, families)
		}
		families.add(familyId)
	}
	private unindex(subject: string | undefined, familyId: string): void {
		if (subject === undefined) return
		const families = this.subjects.get(subject)
		if (!families?.delete(familyId) || families.size) return
		this.subjects.delete(subject)
	}
	private notify(familyId: string): void {
		for (const listener of [...this.revocationListeners]) {
			try {
				listener(familyId)
			} catch (error) {
				console.error('[meeko] Session revocation listener failed', error)
			}
		}
	}
	/** Avisa a los gestores que comparten este store dentro del mismo proceso. */
	subscribeRevocations(listener: (familyId: string) => void): Unsubscribe {
		this.revocationListeners.add(listener)
		return () => {
			this.revocationListeners.delete(listener)
		}
	}
	private readonly counters = new MemoryRateCounter()
	/** Cuenta en memoria del proceso; las ventanas caducadas se liberan solas. */
	async rateLimit(key: string, windowMs: number): Promise<RateLimitHit> {
		return this.counters.hit(key, windowMs)
	}
	async close(): Promise<void> {
		this.records.clear()
		this.families.clear()
		this.subjects.clear()
		this.counters.clear()
	}
}

/**
 * Capacidad del store que una aplicación declara en `SessionOptions.requires` (desde `1.15`), para
 * que `new SessionManager()` compruebe al arrancar que el store la tiene y no falle en el primer
 * inicio de sesión.
 *
 * - `"subjects"`: sesiones de un usuario (`create(data, { subject })`, `listSessions`,
 *   `revokeOthers`, `revokeAll`, `revokeSession`, `SessionManager.revokeSubject`); exige
 *   `listSubject` y `revokeSubject`.
 * - `"idle"`: cierre por inactividad de algunas sesiones (`create(data, { idleMs })`); exige `touch`.
 *   `SessionOptions.idleMs` ya lo comprueba al construirse.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { SessionManager } from "@meekojs/meeko/server";
 * import type { SessionCapability } from "@meekojs/meeko/server";
 *
 * const requires: SessionCapability[] = ["subjects", "idle"];
 * const sessions = new SessionManager({ store, production: true, requires });
 * ```
 * @see https://meekojs.com/docs/framework-auth#comprobar-el-store-al-arrancar
 */
export type SessionCapability = 'subjects' | 'idle'

/**
 * Opciones de {@link SessionManager}.
 *
 * @typeParam T Datos de la aplicación en la sesión.
 * @example
 * ```ts
 * import { SessionManager } from "@meekojs/meeko/server";
 * import type { SessionOptions } from "@meekojs/meeko/server";
 *
 * const options: SessionOptions<{ userId: string }> = {
 *   store,
 *   production: true,
 *   ttlMs: 24 * 60 * 60 * 1000,
 *   sameSite: "Strict",
 *   allowedOrigins: ["https://admin.example.com"],
 * };
 * const sessions = new SessionManager(options);
 * ```
 */
export interface SessionOptions<T> {
	/** Store de las sesiones. */
	store: SessionStore<T>
	/** Exige un store persistente con `replace` y `revokeFamily`. */
	production?: boolean
	/**
	 * Duración de la sesión en milisegundos; 7 días por defecto. Una sesión creada con
	 * `create(data, { ttlMs })` usa la suya.
	 */
	ttlMs?: number
	/**
	 * Inactividad máxima en milisegundos (desde `1.15`): una sesión sin actividad durante ese tiempo
	 * se cierra aunque no haya caducado. Desactivado por defecto; `create(data, { idleMs })` la fija
	 * para una sesión. Exige un store con `touch`.
	 */
	idleMs?: number
	/**
	 * Capacidades del store que la aplicación usa (desde `1.15`): `"subjects"` (sesiones de un
	 * usuario) e `"idle"` (cierre por inactividad). El constructor comprueba que el store tiene sus
	 * métodos y, si no, lanza un error de configuración que nombra los que faltan y los stores que los
	 * tienen, en vez de fallar en el primer inicio de sesión. Sin declararlas, el primer
	 * `create(data, { subject })` o `create(data, { idleMs })` falla igual, con el mismo mensaje.
	 */
	requires?: readonly SessionCapability[]
	/**
	 * Sesiones activas como mucho por usuario (`create(data, { subject })`), un entero positivo
	 * (desde `1.15`); 50 por defecto. Al iniciar sesión por encima del límite se revocan las de
	 * actividad más antigua, como con `revokeSubject`: así un bucle de inicios de sesión no hace
	 * crecer sin fin el índice del usuario ni `listSessions()`.
	 */
	maxSessionsPerSubject?: number
	/** Cookie `Secure`; `true` por defecto. */
	secure?: boolean
	/** Atributo `SameSite` de la cookie; `"Lax"` por defecto. `"None"` exige `secure`. */
	sameSite?: 'Lax' | 'Strict' | 'None'
	/** Nombre de la cookie; por defecto `__Host-meeko.sid`, o `meeko.sid` sin `secure`. */
	cookieName?: string
	/**
	 * Orígenes adicionales aceptados en las mutaciones de API y RPC (desde `1.8`, también sin sesión)
	 * y en los formularios nativos.
	 */
	allowedOrigins?: readonly string[]
}

export { encodeBase64Url }

function token(): string {
	return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)))
}

function cookieValue(header: string | null, name: string): string | undefined {
	for (const cookie of (header ?? '').split(';')) {
		const separator = cookie.indexOf('=')
		if (separator < 0 || cookie.slice(0, separator).trim() !== name) continue
		const value = cookie.slice(separator + 1).trim()
		return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined
	}
	return undefined
}

const recentRevocationMs = 60_000
const recentRevocationLimit = 4096
/** Registered handles before the first sweep of collected ones. */
const minimumSweep = 1024

/**
 * Handles of each session family on this instance, held weakly so a finished
 * request leaves nothing behind. Families revoked in the last minute stay
 * remembered: a revoked family never becomes active again, and a handle
 * loaded just before the notification arrived is aborted on registration.
 */
class RevocationRegistry {
	private readonly families = new Map<string, Set<WeakRef<AbortController>>>()
	private readonly recent = new Map<string, number>()
	private readonly finalizer = new FinalizationRegistry<{ readonly familyId: string; readonly ref: WeakRef<AbortController> }>(({ familyId, ref }) => this.forget(familyId, ref))
	/** Handles currently registered, and the count that triggers the next sweep. */
	private size = 0
	private sweepAt = minimumSweep
	track(familyId: string, controller: AbortController): WeakRef<AbortController> | undefined {
		const revokedAt = this.recent.get(familyId)
		if (revokedAt !== undefined && Date.now() - revokedAt < recentRevocationMs) {
			controller.abort(new SessionRevokedError())
			return undefined
		}
		const ref = new WeakRef(controller)
		let handles = this.families.get(familyId)
		if (!handles) {
			handles = new Set()
			this.families.set(familyId, handles)
		}
		handles.add(ref)
		this.size++
		this.finalizer.register(controller, { familyId, ref }, ref)
		if (this.size >= this.sweepAt) this.sweep()
		return ref
	}
	/** Handles still registered, collected or not; for tests. */
	get handleCount(): number {
		return this.size
	}
	/**
	 * Drops handles whose controllers were collected. Finalizers may run late or
	 * never, and handles that are never untracked (such as the connections of an
	 * evicted Durable Object) would otherwise accumulate for the instance's life.
	 */
	private sweep(): void {
		for (const [familyId, handles] of this.families) {
			for (const ref of handles) {
				if (ref.deref()) continue
				this.finalizer.unregister(ref)
				handles.delete(ref)
				this.size--
			}
			if (!handles.size) this.families.delete(familyId)
		}
		// Amortized: the next sweep waits for as many new handles as are live now.
		this.sweepAt = Math.max(minimumSweep, this.size * 2)
	}
	untrack(familyId: string, ref: WeakRef<AbortController> | undefined): void {
		if (!ref) return
		this.finalizer.unregister(ref)
		this.forget(familyId, ref)
	}
	revoke(familyId: string): void {
		this.remember(familyId)
		const handles = this.families.get(familyId)
		this.families.delete(familyId)
		this.size -= handles?.size ?? 0
		for (const ref of handles ?? []) {
			this.finalizer.unregister(ref)
			ref.deref()?.abort(new SessionRevokedError())
		}
	}
	private forget(familyId: string, ref: WeakRef<AbortController>): void {
		const handles = this.families.get(familyId)
		if (!handles?.delete(ref)) return
		this.size--
		if (!handles.size) this.families.delete(familyId)
	}
	private remember(familyId: string): void {
		const now = Date.now()
		this.recent.delete(familyId)
		this.recent.set(familyId, now)
		for (const [family, revokedAt] of this.recent) {
			if (this.recent.size <= recentRevocationLimit && now - revokedAt < recentRevocationMs) break
			this.recent.delete(family)
		}
	}
}

const registries = new WeakMap<SessionManager<unknown>, RevocationRegistry>()

function revocationRegistry(manager: SessionManager<unknown>): RevocationRegistry {
	let registry = registries.get(manager)
	if (!registry) {
		registry = new RevocationRegistry()
		registries.set(manager, registry)
	}
	return registry
}

/**
 * The registry holds controllers weakly, and a signal does not reference its
 * controller. This keeps each controller alive while its signal is reachable,
 * so code that retains only `SessionHandle.signal` still sees the revocation.
 */
const signalControllers = new WeakMap<AbortSignal, AbortController>()

/**
 * @internal Fixes the cookie of a response whose headers are about to be sent:
 * waits for create/rotate/revoke calls in flight, then makes later calls fail
 * with `SESSION_LOCKED` before they touch the store.
 */
export const lockSessionCookie = Symbol('meeko.session.lockCookie')

/** @internal Ties a handle to its request, so `create` can check the request's Origin. */
export const bindSessionRequest = Symbol('meeko.session.bindRequest')

/**
 * @internal Reads the session of a request like `SessionManager.load`, with the same absolute and
 * idle expiry, but without recording activity: for work the server starts, such as Socket
 * deliveries, which must not keep an idle session alive.
 */
export const loadWithoutActivity: unique symbol = Symbol.for('meeko.session.loadWithoutActivity') as never
/**
 * @internal Records how a guard settled the Origin of the request: `"verified"` after the
 * default Origin check of a mutation (since 1.8) or the CSRF check of an authenticated one,
 * `"exempt"` with `origin: "none"`.
 */
export const settleSessionOrigin = Symbol('meeko.session.settleOrigin')

const safeMethods: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Managers created with `production: true`, which skip the development hints. */
const productionManagers = new WeakSet<SessionManager<unknown>>()

function sessionLockedError(): ApiError {
	return new ApiError('SESSION_LOCKED', 500, 'SESSION_LOCKED: the session cookie was already sent with the response headers; create, rotate or revoke the session in the loader, before any deferred work')
}

/** Revocation handles a manager still holds, including collected ones not yet swept. Internal; for tests. */
export function trackedSessionHandles(manager: SessionManager<unknown>): number {
	return registries.get(manager)?.handleCount ?? 0
}

/**
 * Sesión de una petición, en `RequestContext.session`: lee la sesión actual y la crea, rota o
 * revoca. Los cambios se envían en la cookie de la respuesta. Tras el primer byte de una respuesta
 * en streaming, `create`, `rotate` y `revoke` fallan con `SESSION_LOCKED`.
 *
 * @typeParam T Datos de la aplicación en la sesión; por defecto, {@link SessionData}.
 * @example
 * ```ts
 * // server/rpc/auth/login.ts
 * export default defineRpc({
 *   input: loginInput,
 *   output: loginOutput,
 *   handler: async ({ input, context }) => {
 *     const user = await verifyPassword(input.email, input.password);
 *     // Sustituye la sesión anónima, si la hay, con un ID y un token CSRF nuevos.
 *     await context.session.create({ userId: user.id });
 *     return { ok: true };
 *   },
 * });
 * ```
 * @see https://meekojs.com/docs/framework#sesiones-y-seguridad
 */
export class SessionHandle<T = SessionData> implements WaitingSessionHandle {
	private pendingCookie?: string
	private cookieLocked = false
	/** Settled forms of the create/rotate/revoke calls still writing the store. */
	private readonly mutations = new Set<Promise<void>>()
	/** Created with the first read of `signal` or the first session to watch: most requests need neither. */
	private revocation: AbortController | undefined
	private watched: { readonly familyId: string; readonly ref: WeakRef<AbortController> | undefined } | undefined
	/** The request that `SessionManager.load` read, and whether its Origin was already checked. */
	private request: Request | undefined
	private origin: 'unchecked' | 'verified' | 'exempt' = 'unchecked'
	/** The session of the request when it still waits for the second factor: never in `current`. */
	private waiting: SessionRecord<T> | undefined
	/**
	 * @param manager Gestor que creó el handle.
	 * @param current Sesión activa, si la petición trae una válida.
	 */
	constructor(
		private readonly manager: SessionManager<T>,
		public current?: SessionRecord<T>,
	) {
		this.hold(current)
		this.watch()
	}
	/** Keeps `record` as the session of the request: in `current` only if it is complete. */
	private hold(record: SessionRecord<T> | undefined): void {
		const waits = record !== undefined && isWaitingData(record.data)
		this.waiting = waits ? record : undefined
		this.current = waits ? undefined : record
	}
	/** The session that the cookie names, complete or waiting. */
	private get held(): SessionRecord<T> | undefined {
		return this.current ?? this.waiting
	}
	/** @internal */
	[readWaitingSession](): unknown {
		return waitingContent(this.waiting?.data)
	}
	/** @internal */
	async [hasWaitingSession](): Promise<boolean> {
		const stored = this.waiting && (await this.manager.store.get(this.waiting.id))
		return stored !== undefined && stored.expiresAt > Date.now()
	}
	/** @internal Like `create`, without a subject: it is not one of the sessions of the user yet. */
	async [createWaitingSession](data: object, ttlMs: number): Promise<void> {
		this.assertCreateOrigin()
		await this.mutate(() => this.write(waitingData(data) as T, { ttlMs }))
	}
	/** @internal */
	[bindSessionRequest](request: Request): this {
		this.request = request
		return this
	}
	/** @internal */
	[settleSessionOrigin](state: 'verified' | 'exempt'): void {
		if (this.origin !== 'exempt') this.origin = state
	}
	/**
	 * Login CSRF: a cross-site form or script must not plant a session in the victim's browser.
	 * A mutating request creates a session only when a guard verified its Origin, or when its
	 * Origin is allowed now. Safe methods pass, for OAuth callbacks and magic links.
	 */
	private assertCreateOrigin(): void {
		const request = this.request
		if (!request || this.origin !== 'unchecked' || safeMethods.has(request.method)) return
		if (isSessionOriginAllowed(request, this.manager)) {
			this.origin = 'verified'
			return
		}
		// In `meeko dev` the refusal already warned, with the option that allows the origin.
		if (!productionManagers.has(this.manager) && this.manager[devAllowedHosts] === undefined) {
			warnOnce('session:create-origin', '[meeko] session.create() rechazó una petición sin un Origin permitido (403 INVALID_ORIGIN): los navegadores lo envían, pero un script o una app nativa debe enviar Origin, o la ruta declarar origin: "none" (inseguro frente al login CSRF).')
		}
		throw new SessionSecurityError('INVALID_ORIGIN')
	}
	/** Cabecera `Set-Cookie` pendiente tras crear, rotar o revocar, o `undefined`. */
	get cookieHeader(): string | undefined {
		return this.pendingCookie
	}
	/**
	 * Se aborta con `SessionRevokedError` cuando otra petición u otra instancia revoca la familia de
	 * esta sesión. `RequestContext.signal` la incluye.
	 */
	get signal(): AbortSignal {
		return this.revocationController().signal
	}
	/**
	 * Crea una sesión nueva con `data`, con ID, familia y token CSRF aleatorios, y prepara la cookie.
	 * Si ya hay una sesión, la sustituye de forma atómica conservando su familia. `options.ttlMs`
	 * (desde `1.2`) fija la duración de esta sesión; por defecto, la del gestor.
	 *
	 * Desde `1.15`, `options.subject` asocia la sesión a un usuario, para listar y revocar sus
	 * sesiones, y `options.idleMs` fija su cierre por inactividad. Si la sesión anterior era de otro
	 * usuario, su familia se revoca, como con `revoke()`, y la nueva empieza una familia propia; una
	 * sesión anónima conserva su familia al recibir usuario.
	 *
	 * Desde `1.2`, en una petición `POST`, `PUT`, `PATCH` o `DELETE` sólo crea la sesión si su
	 * `Origin` está permitido (el de la aplicación o uno de `SessionManager.allowedOrigins`); si no,
	 * rechaza con `INVALID_ORIGIN` (`403`) sin tocar el store. Así, otra web no puede iniciar sesión
	 * en el navegador de la víctima (*login CSRF*). Las rutas con `origin: "none"` lo omiten.
	 *
	 * Desde `1.15`, `data` no puede tener textos ni claves con surrogates sueltos (Unicode mal
	 * formado) ni más de 512 niveles de anidamiento, porque los stores persistentes no podrían
	 * leerlos de vuelta.
	 * @throws {RangeError} Si `options.ttlMs` u `options.idleMs` no es un entero positivo.
	 * @throws {TypeError} Si `options.subject` no es un texto válido, o si `data` no se puede guardar.
	 * @throws {Error} Si el store no admite `subject` o `idleMs`.
	 * @throws {SessionSecurityError} `INVALID_ORIGIN` en una mutación sin un `Origin` permitido.
	 */
	async create(data: T, options: SessionCreateOptions = {}): Promise<SessionRecord<T>> {
		if (options.ttlMs !== undefined && !validTtl(options.ttlMs)) throw new RangeError('Invalid session TTL')
		if (options.idleMs !== undefined && !validTtl(options.idleMs)) throw new RangeError('Invalid session idle timeout')
		const subject = options.subject === undefined ? undefined : checkedSubject(options.subject)
		// Fail loudly before touching the store: a store that cannot index the subject would leave
		// sessions that revokeSubject never reaches.
		if (subject !== undefined && !supportsSubjects(this.manager.store)) throw subjectsUnsupported()
		if ((options.idleMs ?? this.manager.idleMs) !== undefined && typeof this.manager.store.touch !== 'function') throw idleUnsupported()
		this.assertCreateOrigin()
		const meta: RecordMeta = { ttlMs: options.ttlMs, idleMs: options.idleMs, subject, userAgent: subject === undefined ? undefined : deviceLabel(this.request?.headers.get('user-agent')) }
		return this.mutate(() => this.write(data, meta))
	}
	/**
	 * Cambia el ID y el token CSRF de la sesión actual conservando sus datos, su familia, su duración
	 * y, desde `1.15`, su usuario, su inactividad máxima y su dispositivo, por ejemplo tras iniciar
	 * sesión. La nueva caducidad se cuenta desde la rotación.
	 * @throws {Error} Si no hay sesión, ha caducado o fue revocada.
	 */
	async rotate(): Promise<SessionRecord<T>> {
		return this.mutate(async () => {
			if (!this.current) throw new Error('No active session to rotate')
			return this.write(this.current.data, inheritedMeta(this.current))
		})
	}
	/**
	 * Revoca toda la familia de la sesión, también en las demás peticiones e instancias, y vacía la
	 * cookie. La petición que llama no se aborta.
	 * @throws {Error} Si el store no implementa `revokeFamily`.
	 */
	async revoke(): Promise<void> {
		return this.mutate(async () => {
			if (this.held) await this.revokeCurrentFamily()
			this.hold(undefined)
			this.pendingCookie = this.manager.serializeCookie('', 0)
		})
	}
	/**
	 * Las sesiones activas del usuario de esta sesión, con `current: true` en la de la petición
	 * (desde `1.15`). Ordenadas de la actividad más reciente a la más antigua; como mucho
	 * `SessionManager.maxSessionsPerSubject`.
	 * @throws {Error} Si no hay sesión, si no se creó con `subject` o si el store no lo admite.
	 */
	async listSessions(): Promise<SessionInfo[]> {
		const current = this.requireSubject('listSessions')
		const [sessions, currentId] = await Promise.all([this.manager.listSessions(current.subject), publicSessionId(familyOf(current))])
		return sessions.map((session) => (session.id === currentId ? { ...session, current: true } : session))
	}
	/**
	 * Cierra la sesión en los demás dispositivos (desde `1.15`): revoca todas las sesiones del usuario
	 * salvo la de la petición, también en las demás instancias, y después rota el ID y el token CSRF
	 * de esta, de modo que una copia robada de su cookie tampoco sobrevive. Devuelve cuántas sesiones
	 * revocó. Úselo tras cambiar la contraseña.
	 * @throws {Error} Si no hay sesión, si no se creó con `subject`, si el store no lo admite o si la
	 * sesión de la petición se revocó entretanto.
	 */
	async revokeOthers(): Promise<number> {
		return this.mutate(async () => {
			const current = this.requireSubject('revokeOthers')
			const revoked = await this.manager.revokeSubject(current.subject, { except: familyOf(current) })
			await this.write(current.data, inheritedMeta(current))
			return revoked
		})
	}
	/**
	 * Cierra la sesión en todos los dispositivos (desde `1.15`): revoca todas las sesiones del
	 * usuario, también la de la petición, y vacía la cookie como `revoke()`. La petición que llama no
	 * se aborta. Devuelve cuántas sesiones revocó.
	 * @throws {Error} Si no hay sesión, si no se creó con `subject` o si el store no lo admite.
	 */
	async revokeAll(): Promise<number> {
		return this.mutate(async () => {
			const current = this.requireSubject('revokeAll')
			const familyId = familyOf(current)
			// The revoking request keeps running so that it can clear the cookie.
			this.unwatch()
			let revoked: number
			try {
				revoked = await this.manager.revokeSubject(current.subject)
				// Also when the subject index missed it: this request's family must end.
				await this.manager.store.revokeFamily?.(familyId)
			} catch (error) {
				this.watch()
				throw error
			}
			revocationRegistry(this.manager).revoke(familyId)
			this.current = undefined
			this.pendingCookie = this.manager.serializeCookie('', 0)
			return revoked
		})
	}
	/**
	 * Revoca una sesión del usuario de esta sesión por su `SessionInfo.id` (desde `1.15`), sólo si es
	 * suya. Si es la de la petición, equivale a `revoke()` y vacía la cookie. Resuelve `false` si el
	 * ID no corresponde a ninguna sesión activa del usuario.
	 * @param publicId El `id` que devolvió `listSessions()`.
	 * @throws {Error} Si no hay sesión, si no se creó con `subject` o si el store no lo admite.
	 */
	async revokeSession(publicId: string): Promise<boolean> {
		const current = this.requireSubject('revokeSession')
		if (publicId === (await publicSessionId(familyOf(current)))) {
			await this.revoke()
			return true
		}
		return this.manager.revokeSession(current.subject, publicId)
	}
	private requireSubject(method: string): SessionRecord<T> & { readonly subject: string } {
		const current = this.current
		if (!current) throw new Error(`session.${method}() needs a current session`)
		if (current.subject === undefined) throw new Error(`session.${method}() needs a session created with a subject: context.session.create(data, { subject: user.id })`)
		if (!supportsSubjects(this.manager.store)) throw subjectsUnsupported()
		return current as SessionRecord<T> & { readonly subject: string }
	}
	/** Revokes the current family everywhere except in this request, which keeps running. */
	private async revokeCurrentFamily(): Promise<void> {
		const current = this.held
		if (!current) return
		if (!this.manager.store.revokeFamily) throw new Error('Session storage does not support atomic family revocation')
		const familyId = familyOf(current)
		this.unwatch()
		try {
			await this.manager.store.revokeFamily(familyId)
		} catch (error) {
			this.watch()
			throw error
		}
		revocationRegistry(this.manager).revoke(familyId)
	}
	/** @internal Resolves once no session change is in flight; later changes fail with `SESSION_LOCKED`. */
	async [lockSessionCookie](): Promise<void> {
		this.cookieLocked = true
		while (this.mutations.size) await Promise.all(this.mutations)
	}
	/** Runs one store change unless the cookie is locked, and tracks it until it settles. */
	private mutate<R>(work: () => Promise<R>): Promise<R> {
		if (this.cookieLocked) return Promise.reject(sessionLockedError())
		const running = work()
		const settled = running.then(
			() => {},
			() => {},
		)
		this.mutations.add(settled)
		void settled.then(() => {
			this.mutations.delete(settled)
		})
		return running
	}
	/**
	 * `meta.ttlMs` and `meta.idleMs` are the session's own limits, stored on the record; without them
	 * the manager's apply.
	 */
	private async write(data: T, meta: RecordMeta): Promise<SessionRecord<T>> {
		// Before any store change, also on rotation: a store could not read such a record back.
		assertStorableData(data)
		// Another user, or none, takes over this browser: the previous user's family ends with it.
		if (this.current && this.current.subject !== undefined && this.current.subject !== meta.subject) {
			await this.revokeCurrentFamily()
			this.current = undefined
		}
		const previous = this.held
		const now = Date.now()
		const lifetime = meta.ttlMs ?? this.manager.ttlMs
		const tracked = meta.subject !== undefined || (meta.idleMs ?? this.manager.idleMs) !== undefined
		const record: SessionRecord<T> = {
			id: token(),
			familyId: previous?.familyId ?? previous?.id ?? token(),
			csrfToken: token(),
			data,
			createdAt: now,
			expiresAt: now + lifetime,
			signedInAt: meta.signedInAt ?? now,
			...(meta.ttlMs === undefined ? {} : { ttlMs: meta.ttlMs }),
			...(meta.subject === undefined ? {} : { subject: meta.subject }),
			...(tracked ? { lastSeenAt: now } : {}),
			...(meta.idleMs === undefined ? {} : { idleMs: meta.idleMs }),
			...(meta.userAgent === undefined ? {} : { userAgent: meta.userAgent }),
		}
		if (previous) {
			if (!this.manager.store.replace) throw new Error('Session storage does not support atomic rotation')
			if (!(await this.manager.store.replace(previous.id, record))) throw new Error('Session has expired or been revoked')
		} else await this.manager.store.set(record)
		this.hold(record)
		this.watch()
		this.pendingCookie = this.manager.serializeCookie(record.id, lifetime)
		// A family that just joined its user's index (a login) may push the oldest ones over the cap.
		if (meta.subject !== undefined && previous?.subject !== meta.subject) await capSubjectSessions(this.manager, meta.subject, familyOf(record))
		return record
	}
	/**
	 * Relee el store y lanza `SessionRevokedError` (`401 SESSION_REVOKED`) si esta sesión fue
	 * revocada, sustituida por una rotación o caducó. Llámelo antes de efectos irreversibles; sin
	 * sesión no hace nada.
	 */
	async verify(): Promise<void> {
		if (this.revocation?.signal.aborted) throw new SessionRevokedError()
		const current = this.current
		if (!current) return
		const stored = await this.manager.store.get(current.id)
		if (!stored || stored.id !== current.id || stored.expiresAt <= Date.now()) throw new SessionRevokedError()
	}
	private watch(): void {
		const held = this.held
		const familyId = held && familyOf(held)
		if (familyId === this.watched?.familyId) return
		this.unwatch()
		if (familyId !== undefined) this.watched = { familyId, ref: revocationRegistry(this.manager).track(familyId, this.revocationController()) }
	}
	private revocationController(): AbortController {
		if (!this.revocation) {
			this.revocation = new AbortController()
			signalControllers.set(this.revocation.signal, this.revocation)
		}
		return this.revocation
	}
	private unwatch(): void {
		if (this.watched) revocationRegistry(this.manager).untrack(this.watched.familyId, this.watched.ref)
		this.watched = undefined
	}
}

/**
 * Gestor de sesiones de la aplicación: cookies opacas `HttpOnly`, host-only y `Secure` por defecto,
 * rotación y revocación por familia, y comprobación de Origin y CSRF en las mutaciones
 * autenticadas. Se declara en `server/runtime.ts`.
 *
 * @typeParam T Datos de la aplicación en la sesión.
 * @example
 * ```ts
 * // server/runtime.ts
 * import { createClient } from "redis";
 * import { RedisSessionStore, SessionManager } from "@meekojs/meeko/server";
 *
 * export default defineServerRuntime(async ({ env, production, prerendering }) => {
 *   const redis = createClient({ url: env.MEEKO_REDIS_URL });
 *   await redis.connect();
 *   return {
 *     sessions: new SessionManager({ store: new RedisSessionStore(redis, { prefix: "app:prod:session:" }), production: production && !prerendering }),
 *     close: async () => { await redis.quit(); },
 *   };
 * });
 * ```
 * @see https://meekojs.com/docs/framework#sesiones-y-seguridad
 */
export class SessionManager<T = unknown> {
	/** Store de las sesiones. */
	readonly store: SessionStore<T>
	/** Duración por defecto de las sesiones en milisegundos; `create(data, { ttlMs })` la sustituye. */
	readonly ttlMs: number
	/**
	 * Inactividad máxima por defecto en milisegundos, o `undefined` si está desactivada (desde
	 * `1.15`); `create(data, { idleMs })` la sustituye.
	 */
	readonly idleMs: number | undefined
	/** Nombre de la cookie de sesión. */
	readonly cookieName: string
	/** Orígenes adicionales aceptados en las mutaciones de API y RPC, con o sin sesión, y en los formularios nativos. */
	readonly allowedOrigins: readonly string[]
	/**
	 * Sesiones activas como mucho por usuario (desde `1.15`); por defecto, 50. Al superarlo en un
	 * inicio de sesión se revocan las de actividad más antigua.
	 */
	readonly maxSessionsPerSubject: number;
	/** @internal Hosts that `meeko dev` accepts (`dev.allowedHosts`); `undefined` outside `meeko dev`. */
	[devAllowedHosts]?: DevAllowedHosts
	private readonly secure: boolean
	private readonly sameSite: 'Lax' | 'Strict' | 'None'
	private readonly production: boolean
	/**
	 * @param options Store, modo producción y política de la cookie.
	 * @throws {Error} En producción con un store no persistente o sin `replace` y `revokeFamily`, o con
	 * una combinación de cookie inválida (`SameSite=None` o `__Host-` sin `Secure`).
	 * @throws {Error} Con `idleMs` y un store sin `touch`, o si el store no tiene los métodos de una
	 * capacidad de `requires`.
	 * @throws {RangeError} Si `ttlMs`, `idleMs` o `maxSessionsPerSubject` no es un entero positivo.
	 * @throws {TypeError} Si el nombre de la cookie no es válido, o si `requires` no es una lista de
	 * capacidades conocidas.
	 */
	constructor(options: SessionOptions<T>) {
		if (options.production && (options.store.persistent !== true || !options.store.replace || !options.store.revokeFamily)) throw new Error('Persistent session storage with atomic rotation and family revocation is required in production')
		this.store = options.store
		this.ttlMs = options.ttlMs ?? 7 * 24 * 60 * 60 * 1000
		if (!Number.isSafeInteger(this.ttlMs) || this.ttlMs <= 0) throw new RangeError('Invalid session TTL')
		if (options.idleMs !== undefined && !validTtl(options.idleMs)) throw new RangeError('Invalid session idle timeout')
		this.idleMs = options.idleMs
		// Without touch, activity is never recorded and every session would close idleMs after login.
		if (this.idleMs !== undefined && typeof this.store.touch !== 'function') throw idleUnsupported()
		assertCapabilities(this.store, options.requires)
		this.secure = options.secure ?? true
		this.sameSite = options.sameSite ?? 'Lax'
		if (this.sameSite === 'None' && !this.secure) throw new Error('SameSite=None requires Secure')
		this.cookieName = options.cookieName ?? (this.secure ? '__Host-meeko.sid' : 'meeko.sid')
		if (!/^[A-Za-z0-9_.-]+$/.test(this.cookieName)) throw new TypeError('Invalid cookie name')
		if (this.cookieName.startsWith('__Host-') && !this.secure) throw new Error('__Host- cookies require Secure')
		this.allowedOrigins = options.allowedOrigins ?? []
		const maxSessions = options.maxSessionsPerSubject ?? defaultMaxSessionsPerSubject
		if (!validTtl(maxSessions)) throw new RangeError('Invalid maxSessionsPerSubject: use a positive integer')
		this.maxSessionsPerSubject = maxSessions
		this.production = options.production === true
		if (this.production) productionManagers.add(this)
	}
	/**
	 * @internal Accepts the Origins of `dev.allowedHosts` in this manager's checks. Only
	 * `createServerApp` calls it, outside production; a production manager ignores it.
	 */
	[allowDevHosts](hosts: DevAllowedHosts): void {
		if (this.production) return
		this[devAllowedHosts] = hosts
	}
	/** Serializa la cabecera `Set-Cookie` de la sesión con la política del gestor; `ttlMs` 0 la borra. */
	serializeCookie(value: string, ttlMs: number): string {
		const parts = [`${this.cookieName}=${value}`, 'Path=/', 'HttpOnly', `SameSite=${this.sameSite}`, `Max-Age=${Math.floor(ttlMs / 1000)}`]
		if (this.secure) parts.push('Secure')
		return parts.join('; ')
	}
	private revocations: Promise<Unsubscribe> | undefined
	/** Subscribes once to the store's revocations; a failed attempt is retried by the next load. */
	private listenForRevocations(): Promise<Unsubscribe> | undefined {
		const store = this.store
		if (!store.subscribeRevocations) return undefined
		const registry = revocationRegistry(this)
		const subscription = (this.revocations ??= Promise.resolve()
			.then(() => store.subscribeRevocations!((familyId) => registry.revoke(familyId)))
			.catch((error: unknown) => {
				if (this.revocations === subscription) this.revocations = undefined
				throw error
			}))
		return subscription
	}
	/**
	 * Lee la cookie de la petición y devuelve su {@link SessionHandle}, sin sesión si falta, no es
	 * válida o caducó. La primera llamada se suscribe a las revocaciones del store y espera la
	 * confirmación; si falla, rechaza y la siguiente lo reintenta.
	 *
	 * Desde `1.15`, una sesión sin actividad durante su `idleMs` cuenta como caducada: se revoca su
	 * familia y la petición queda sin sesión. Si no, se registra la actividad (`lastSeenAt`) como
	 * mucho una vez por `min(idleMs / 10, 1 min)`, o por minuto en las sesiones con `subject`. Las
	 * entregas de Socket del servidor al navegador releen la sesión sin registrar actividad, así que
	 * una pestaña que sólo recibe mensajes no mantiene viva una sesión inactiva.
	 */
	async load(request: Request): Promise<SessionHandle<T>> {
		return this.read(request, true)
	}
	/** @internal */
	async [loadWithoutActivity](request: Request): Promise<SessionHandle<T>> {
		// A subclass that replaces `load` (such as the manager of `sessions: false`) keeps its behaviour.
		if (this.load !== SessionManager.prototype.load) return this.load(request)
		return this.read(request, false)
	}
	private async read(request: Request, recordActivity: boolean): Promise<SessionHandle<T>> {
		// Revocations from other instances must be flowing before a request is authenticated.
		await this.listenForRevocations()
		const id = cookieValue(request.headers.get('cookie'), this.cookieName)
		const stored = id ? await this.store.get(id) : undefined
		const record = stored ? await this.activity(stored, recordActivity) : undefined
		return new SessionHandle(this, record)[bindSessionRequest](request)
	}
	/** The effective idle timeout of a record: its own, or the manager's. */
	private idleOf(record: SessionRecord<T>): number | undefined {
		return validTtl(record.idleMs) ? record.idleMs : this.idleMs
	}
	/**
	 * Applies the absolute and idle expiry to a record just read, and with `recordActivity` records
	 * activity when the last one is older than the throttling interval. A store failure rejects: the
	 * request fails closed instead of running without a session or with a stale one.
	 */
	private async activity(record: SessionRecord<T>, recordActivity: boolean): Promise<SessionRecord<T> | undefined> {
		const now = Date.now()
		if (record.expiresAt <= now) {
			await this.store.delete(record.id)
			return undefined
		}
		const idle = this.idleOf(record)
		const seen = lastSeenOf(record)
		if (idle !== undefined && now - seen >= idle) {
			// Idle is expired: the whole family ends, as with a logout, in every instance.
			const familyId = familyOf(record)
			if (this.store.revokeFamily) await this.store.revokeFamily(familyId)
			else await this.store.delete(record.id)
			revocationRegistry(this).revoke(familyId)
			return undefined
		}
		const touch = this.store.touch
		if (!recordActivity || typeof touch !== 'function' || (idle === undefined && record.subject === undefined) || now - seen < touchInterval(idle)) return record
		if (!(await touch.call(this.store, record.id, now, idle))) return undefined
		return { ...record, lastSeenAt: now }
	}
	/**
	 * Las sesiones activas del usuario `subject` (desde `1.15`), ordenadas de la actividad más reciente
	 * a la más antigua y como mucho `maxSessionsPerSubject`. Descarta las caducadas y las inactivas.
	 * `current` es siempre `false`; para marcar la de la petición, use `context.session.listSessions()`.
	 * @throws {TypeError} Si `subject` no es válido.
	 * @throws {Error} Si el store no implementa `listSubject` y `revokeSubject`.
	 */
	async listSessions(subject: string): Promise<SessionInfo[]> {
		const records = await this.subjectRecords(checkedSubject(subject))
		const sessions = await Promise.all(
			records.map(async (record): Promise<SessionInfo> => ({
				id: await publicSessionId(familyOf(record)),
				createdAt: record.createdAt,
				signedInAt: signedInOf(record),
				lastSeenAt: lastSeenOf(record),
				expiresAt: record.expiresAt,
				...(typeof record.userAgent === 'string' ? { userAgent: record.userAgent } : {}),
				current: false,
			})),
		)
		// A store without an atomic trim may briefly hold more after simultaneous logins.
		return sessions.sort((a, b) => b.lastSeenAt - a.lastSeenAt || b.createdAt - a.createdAt).slice(0, this.maxSessionsPerSubject)
	}
	/**
	 * Revoca todas las sesiones del usuario `subject` (desde `1.15`), salvo la familia
	 * `options.except`, con una operación atómica del store frente a las creaciones y rotaciones
	 * concurrentes. Cada familia revocada sigue el camino de `revoke()`: se abortan sus peticiones en
	 * curso y se cierran sus sockets con `1008`, en esta instancia y, si el store notifica, en las
	 * demás. Devuelve cuántas sesiones revocó. No toca cookies: úselo, por ejemplo, desde un panel de
	 * administración o tras un cambio de contraseña hecho por otro canal.
	 * @throws {TypeError} Si `subject` o `options.except` no son válidos.
	 * @throws {Error} Si el store no implementa `listSubject` y `revokeSubject`.
	 */
	async revokeSubject(subject: string, options: SessionRevokeSubjectOptions = {}): Promise<number> {
		const checked = checkedSubject(subject)
		if (options.except !== undefined && (typeof options.except !== 'string' || !options.except)) throw new TypeError('revokeSubject except must be a nonempty family id')
		const store = this.store
		if (!supportsSubjects(store)) throw subjectsUnsupported()
		const families = await store.revokeSubject(checked, options.except)
		if (!Array.isArray(families) || families.some((familyId) => typeof familyId !== 'string')) throw new TypeError('SessionStore.revokeSubject must resolve the revoked family ids')
		const registry = revocationRegistry(this)
		for (const familyId of families) registry.revoke(familyId)
		return families.length
	}
	/**
	 * Revoca la sesión `publicId` (un `SessionInfo.id`) del usuario `subject` (desde `1.15`), después
	 * de comprobar que es suya; como `revoke()`, aborta sus peticiones y cierra sus sockets. Resuelve
	 * `false`, sin revocar nada, si el ID no tiene el formato esperado o no corresponde a una sesión
	 * activa de ese usuario, así que admite el valor que envía el navegador.
	 * @throws {TypeError} Si `subject` no es válido.
	 * @throws {Error} Si el store no implementa `listSubject`, `revokeSubject` y `revokeFamily`.
	 */
	async revokeSession(subject: string, publicId: string): Promise<boolean> {
		const checked = checkedSubject(subject)
		if (typeof publicId !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(publicId)) return false
		if (!this.store.revokeFamily) throw new Error('Session storage does not support atomic family revocation')
		for (const record of await this.subjectRecords(checked)) {
			const familyId = familyOf(record)
			if ((await publicSessionId(familyId)) !== publicId) continue
			// A family never moves to another subject (SessionHandle starts a new one), so ownership holds.
			await this.store.revokeFamily(familyId)
			revocationRegistry(this).revoke(familyId)
			return true
		}
		return false
	}
	/** The live, non-idle records of `subject`. */
	private async subjectRecords(subject: string): Promise<SessionRecord<T>[]> {
		const store = this.store
		if (!supportsSubjects(store)) throw subjectsUnsupported()
		const now = Date.now()
		return (await store.listSubject(subject)).filter((record) => {
			if (record.subject !== subject || record.expiresAt <= now) return false
			const idle = this.idleOf(record)
			return idle === undefined || now - lastSeenOf(record) < idle
		})
	}
	/**
	 * Cuenta una petición en la ventana fija `key` (desde `1.2`): con `SessionStore.rateLimit` si el
	 * store lo tiene, o en la memoria de esta instancia, con un aviso en producción. Un fallo del
	 * store rechaza, de modo que la petición limitada no pasa.
	 */
	rateLimit(key: string, windowMs: number): Promise<RateLimitHit> {
		return countRateLimit(this.store, key, windowMs, this.production)
	}
	/** Cancela la suscripción a revocaciones y cierra el store; no cierra clientes externos como Redis. */
	async close(): Promise<void> {
		const subscription = this.revocations
		this.revocations = undefined
		const failures: unknown[] = []
		// A subscription that never started was already reported by `load`.
		const unsubscribe = subscription ? await subscription.catch(() => undefined) : undefined
		if (unsubscribe) {
			try {
				await unsubscribe()
			} catch (error) {
				failures.push(error)
			}
		}
		try {
			await this.store.close?.()
		} catch (error) {
			failures.push(error)
		}
		if (failures.length === 1) throw failures[0]
		if (failures.length > 1) throw new AggregateError(failures, 'Session revocation unsubscribe and store close failed')
	}
	/**
	 * Comprueba Origin y el token `x-meeko-csrf` en las mutaciones autenticadas con cookie. Las
	 * peticiones sin sesión o de lectura pasan.
	 * @throws {SessionSecurityError} `INVALID_ORIGIN` o `INVALID_CSRF`.
	 */
	assertMutationAllowed(request: Request, session: SessionHandle<T>, mutating = !['GET', 'HEAD', 'OPTIONS'].includes(request.method)): void {
		if (!session.current || !mutating) return
		if (!isSessionOriginAllowed(request, this)) throw new SessionSecurityError('INVALID_ORIGIN')
		// A stored record without a token matches nothing, not even an empty header.
		const { csrfToken } = session.current
		if (!csrfToken || !timingSafeEqual(request.headers.get('x-meeko-csrf'), csrfToken)) throw new SessionSecurityError('INVALID_CSRF')
		// This request may now replace its session: Origin and CSRF were both verified.
		session[settleSessionOrigin]?.('verified')
	}
}

/**
 * Keeps at most `manager.maxSessionsPerSubject` sessions of `subject` after a login, never evicting
 * `keepFamilyId`: atomically with `SessionStore.trimSubject`, or else with `listSubject` and
 * `revokeFamily` (best effort: simultaneous logins may each see the other's session). The evicted
 * families follow the path of `revoke()`: their requests are aborted and their sockets closed.
 */
async function capSubjectSessions<T>(manager: SessionManager<T>, subject: string, keepFamilyId: string): Promise<void> {
	const store = manager.store
	const max = manager.maxSessionsPerSubject
	let evicted: string[]
	if (typeof store.trimSubject === 'function') {
		evicted = await store.trimSubject(subject, max, keepFamilyId)
		if (!Array.isArray(evicted) || evicted.some((familyId) => typeof familyId !== 'string')) throw new TypeError('SessionStore.trimSubject must resolve the revoked family ids')
	} else {
		if (!supportsSubjects(store)) throw subjectsUnsupported()
		const now = Date.now()
		const live = (await store.listSubject(subject)).filter((record) => record.subject === subject && record.expiresAt > now)
		evicted = []
		let excess = live.length - max
		for (const record of live.sort(byOldestActivity)) {
			if (excess <= 0) break
			const familyId = familyOf(record)
			if (familyId === keepFamilyId) continue
			if (store.revokeFamily) await store.revokeFamily(familyId)
			else await store.delete(record.id)
			evicted.push(familyId)
			excess--
		}
	}
	const registry = revocationRegistry(manager)
	for (const familyId of evicted) registry.revoke(familyId)
}

/** Handles of a manager that stands for `sessions: false`: `context.session` throws on use. */
const disabledHandles = new WeakSet<SessionHandle<unknown>>()
const disabledManagers = new WeakSet<SessionManager<unknown>>()

/** Whether `handle` belongs to an application that disables Meeko sessions. */
export function isDisabledSession(handle: unknown): boolean {
	return typeof handle === 'object' && handle !== null && disabledHandles.has(handle as SessionHandle<unknown>)
}

/** Whether `sessions` stands for `sessions: false`. */
export function sessionsDisabled(sessions: unknown): boolean {
	return typeof sessions === 'object' && sessions !== null && disabledManagers.has(sessions as SessionManager<unknown>)
}

/** The error of every use of `context.session` in an application without Meeko sessions. */
export function disabledSessionError(): Error {
	return new Error('context.session is not available: server/runtime.ts disables Meeko sessions with sessions: false. Read the user from your own authentication (context.services, context.cookies), or declare isAuthenticated in server/runtime.ts for auth: "required".')
}

function disabledStore(): SessionStore<never> {
	const fail = (): never => {
		throw disabledSessionError()
	}
	return { persistent: false, get: async () => fail(), set: async () => fail(), delete: async () => fail() }
}

/**
 * The manager of `sessions: false`: it keeps the Origin checks of every mutation (with the
 * runtime's `allowedOrigins`) and counts `rateLimit` in memory, but never reads a session cookie,
 * so each request gets a handle without a session that `context.session` refuses to expose.
 */
class DisabledSessionManager extends SessionManager<unknown> {
	constructor(
		allowedOrigins: readonly string[],
		private readonly serving: boolean,
	) {
		super({ store: disabledStore(), production: false, allowedOrigins })
		disabledManagers.add(this)
	}
	override async load(request: Request): Promise<SessionHandle<unknown>> {
		const handle = new SessionHandle<unknown>(this)[bindSessionRequest](request)
		disabledHandles.add(handle)
		return handle
	}
	override rateLimit(key: string, windowMs: number): Promise<RateLimitHit> {
		if (this.serving) warnOnce('rate-limit:memory-disabled', '[meeko] Sin sesiones de Meeko (sessions: false), los límites de rateLimit se cuentan en la memoria de cada instancia.')
		return countRateLimit(undefined, key, windowMs, false)
	}
}

/**
 * @internal The manager of an application whose `server/runtime.ts` returns `sessions: false`.
 * `serving` is production outside prerendering, for the memory rate limit warning.
 */
export function createDisabledSessions(allowedOrigins: readonly string[], serving: boolean): SessionManager<unknown> {
	return new DisabledSessionManager(allowedOrigins, serving)
}

/** What `auth: "required"` asks when the application declares `isAuthenticated`. */
export type Authenticator = (context: RequestContext<unknown, unknown>) => boolean | Promise<boolean>

const authenticators = new WeakMap<SessionManager<unknown>, Authenticator>()

/** @internal Gives `auth: "required"` of the API, RPC and Socket of `sessions` the application's check. */
export function setAuthenticator(sessions: SessionManager<unknown>, authenticator: Authenticator): void {
	authenticators.set(sessions, authenticator)
}

/** Whether the application declares its own `isAuthenticated` for these sessions. */
export function hasAuthenticator(sessions: SessionManager<unknown>): boolean {
	return authenticators.has(sessions)
}

/**
 * `auth: "required"`: the application's `isAuthenticated` if it declares one, or a current Meeko
 * session. Without both, it is a configuration error, never a silent `401`.
 */
export async function isAuthenticated(context: RequestContext<unknown, unknown> | undefined, session: SessionHandle<unknown>, sessions: SessionManager<unknown>): Promise<boolean> {
	const authenticator = authenticators.get(sessions)
	if (authenticator) {
		if (!context) throw new Error('isAuthenticated needs a request context')
		return (await authenticator(context)) === true
	}
	if (sessionsDisabled(sessions) || isDisabledSession(session)) throw new Error('auth: "required" has no way to know the user: server/runtime.ts disables Meeko sessions (sessions: false) and does not declare isAuthenticated. Declare isAuthenticated, or use authorize.')
	return session.current !== undefined
}
