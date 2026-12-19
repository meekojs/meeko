import type { WebPushSubscription } from '../shared/push'

import { utf8 } from '../auth/webauthn/bytes'
import { safeFetch } from '../server/safe-fetch/safe-fetch'
import { encryptPushMessage, maxPayloadBytes } from './encryption'
import { assertPushHosts, webPushServiceHosts } from './endpoint'
import { decodeSubscription } from './subscription'
import { decodePublicKey, generateVapidKeys, isPrivateKey, isVapidSubject, vapidAuthorization } from './vapid'

/** Four weeks, the longest time the push services keep a message. */
const defaultTtlSeconds = 28 * 24 * 60 * 60
const requestTimeoutMs = 10_000
/** Push services answer with an empty body or a short error; nobody reads more. */
const maxResponseBytes = 64 * 1024

/** The `fetch` that sends a message; tests replace it, because the real one connects to a push service. */
export const pushTransport: { fetch: typeof safeFetch } = { fetch: safeFetch }
/** Responses of a subscription that no longer exists (RFC 8030, 7.3). */
const goneStatuses: ReadonlySet<number> = new Set([404, 410])
const urgencies: ReadonlySet<string> = new Set(['very-low', 'low', 'normal', 'high'])
/** RFC 8030, 5.4: up to 32 characters of the base64url alphabet. */
const topicPattern = /^[\w-]{1,32}$/

/** Variables of the environment that {@link webPushConfigFromEnv} reads. */
const environmentNames = { publicKey: 'WEB_PUSH_PUBLIC_KEY', privateKey: 'WEB_PUSH_PRIVATE_KEY', subject: 'WEB_PUSH_SUBJECT' } as const

/**
 * Identidad del servidor ante los servicios push (VAPID, RFC 8292). Reutiliza el mismo objeto en
 * todos los envíos: la firma se guarda por objeto y sólo se calcula una vez por servicio.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { WebPushConfig } from "@meekojs/meeko/push";
 *
 * const config: WebPushConfig = {
 *   publicKey: process.env.WEB_PUSH_PUBLIC_KEY!,
 *   privateKey: process.env.WEB_PUSH_PRIVATE_KEY!,
 *   subject: "mailto:avisos@example.com",
 * };
 * ```
 */
export interface WebPushConfig {
	/** Clave pública en base64url; la misma que recibe `usePushSubscription`. No es secreta. */
	readonly publicKey: string
	/** Clave privada en base64url. Secreta: sólo en el servidor, en una variable de entorno. */
	readonly privateKey: string
	/** Contacto para el servicio push: `mailto:` con un correo o una URL `https:`. */
	readonly subject: string
	/** Servicios push admitidos en vez de los de los navegadores; véase {@link createWebPushSubscriptionSchema}. */
	readonly hosts?: readonly string[]
}

/**
 * Opciones de {@link webPushSend}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { WebPushSendOptions } from "@meekojs/meeko/push";
 *
 * // Un código de acceso no sirve pasados cinco minutos.
 * const options: WebPushSendOptions = { ttl: 300, urgency: "high" };
 * ```
 */
export interface WebPushSendOptions {
	/** Segundos que el servicio guarda el mensaje si el dispositivo no está conectado. Por defecto, 4 semanas; con `0` se entrega al momento o se pierde. */
	readonly ttl?: number
	/** Prioridad: `"high"` despierta al dispositivo; las bajas esperan a que haya red o batería. Por defecto, `"normal"`. */
	readonly urgency?: 'very-low' | 'low' | 'normal' | 'high'
	/** Un mensaje pendiente con el mismo tema se sustituye. Hasta 32 caracteres: letras, números, `-` y `_`. */
	readonly topic?: string
}

/**
 * Resultado de {@link webPushSend}: `sent` si el servicio aceptó el mensaje; `gone` si la
 * suscripción ya no existe y hay que borrarla, y `failed` con el código HTTP, o `0` si no hubo
 * respuesta, en lo demás. Un `429` o un `5xx` se puede reintentar más tarde.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { WebPushResult } from "@meekojs/meeko/push";
 *
 * const canRetry = (result: WebPushResult): boolean =>
 *   result.type === "failed" && (result.status === 0 || result.status === 429 || result.status >= 500);
 * ```
 */
export type WebPushResult =
	| {
			/** El servicio push aceptó el mensaje. */
			readonly type: 'sent'
	  }
	| {
			/** La suscripción caducó o el usuario la canceló: bórrala. */
			readonly type: 'gone'
	  }
	| {
			/** El servicio push rechazó el mensaje o no respondió. */
			readonly type: 'failed'
			/** Código HTTP de la respuesta, o `0` sin respuesta. */
			readonly status: number
	  }

function assertConfig(config: WebPushConfig): void {
	const problem = !decodePublicKey(config.publicKey) ? 'la clave pública' : !isPrivateKey(config.privateKey) ? 'la clave privada' : !isVapidSubject(config.subject) ? 'el subject' : undefined
	if (problem) throw new TypeError(`Web Push: ${problem} no es válid${problem === 'el subject' ? 'o: usa "mailto:correo@example.com" o una URL https:' : 'a; créala con webPushGenerateKeys()'}`)
	if (config.hosts) assertPushHosts(config.hosts)
}

/**
 * Lee la configuración de las variables `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` y
 * `WEB_PUSH_SUBJECT`.
 *
 * @param env Variables de entorno: `process.env` o los bindings de un Worker.
 * @returns La configuración, o `null` si no hay ninguna de las tres: el proyecto no envía avisos.
 * @throws {TypeError} Si falta sólo alguna o un valor no es válido. El mensaje no incluye los valores.
 * @since 2.0.0
 * @example
 * ```ts
 * // server/utils/push.ts
 * import { webPushConfigFromEnv } from "@meekojs/meeko/push";
 *
 * export const pushConfig = webPushConfigFromEnv(process.env);
 * ```
 */
export function webPushConfigFromEnv(env: Readonly<Record<string, string | undefined>>): WebPushConfig | null {
	const read = (name: string): string => env[name]?.trim() ?? ''
	const config = { publicKey: read(environmentNames.publicKey), privateKey: read(environmentNames.privateKey), subject: read(environmentNames.subject) }
	const missing = (Object.keys(environmentNames) as (keyof typeof environmentNames)[]).filter((key) => !config[key]).map((key) => environmentNames[key])
	if (missing.length === Object.keys(environmentNames).length) return null
	if (missing.length) throw new TypeError(`Web Push: falta ${missing.join(' y ')} en el entorno`)
	assertConfig(config)
	return config
}

/**
 * Crea el par de claves VAPID del servidor. Hazlo una vez por proyecto y guarda el resultado en el
 * entorno: si cambias las claves, las suscripciones existentes dejan de recibir mensajes.
 *
 * @returns Las claves en base64url, en el formato de {@link WebPushConfig}.
 * @since 2.0.0
 * @example
 * ```ts
 * // node --input-type=module -e 'import { webPushGenerateKeys } from "@meekojs/meeko/push"; console.log(await webPushGenerateKeys())'
 * import { webPushGenerateKeys } from "@meekojs/meeko/push";
 *
 * const { publicKey, privateKey } = await webPushGenerateKeys();
 * ```
 */
export function webPushGenerateKeys(): Promise<{ readonly publicKey: string; readonly privateKey: string }> {
	return generateVapidKeys()
}

function requestHeaders(options: WebPushSendOptions): Record<string, string> {
	const { topic, ttl = defaultTtlSeconds, urgency } = options
	if (!Number.isSafeInteger(ttl) || ttl < 0) throw new RangeError('Web Push: ttl debe ser un número entero de segundos, 0 o más')
	if (urgency !== undefined && !urgencies.has(urgency)) throw new TypeError(`Web Push: urgency debe ser ${[...urgencies].join(', ')}`)
	if (topic !== undefined && !topicPattern.test(topic)) throw new TypeError('Web Push: topic admite hasta 32 letras, números, "-" y "_"')
	return { ttl: String(ttl), ...(urgency ? { urgency } : {}), ...(topic ? { topic } : {}) }
}

/**
 * Cifra `payload` para un navegador (RFC 8291) y lo entrega a su servicio push, firmado con las
 * claves del servidor (RFC 8292). Sólo usa Web Crypto y {@link safeFetch}, que rechaza un host que resuelve a una dirección que no es de Internet: funciona en Node, Bun, Deno y
 * Cloudflare Workers. No sigue redirecciones y abandona a los 10 segundos.
 *
 * @param target Suscripción guardada, validada al recibirla con {@link webPushSubscriptionSchema}.
 * @param payload Texto del mensaje, de hasta 3993 bytes. Para el service worker de la opción `pwa`,
 * un {@link WebPushNotification} en JSON.
 * @param config Claves y contacto del servidor.
 * @param options Caducidad, prioridad y tema.
 * @returns Qué pasó con el mensaje. Un fallo del servicio o de la red no lanza.
 * @throws {TypeError} Si la configuración, las opciones o la suscripción no son válidas.
 * @throws {RangeError} Si el mensaje es demasiado largo.
 * @since 2.0.0
 * @example
 * ```ts
 * import { webPushSend } from "@meekojs/meeko/push";
 *
 * const result = await webPushSend(subscription, JSON.stringify({ title: "Mensaje nuevo", url: "/panel" }), pushConfig);
 * if (result.type === "gone") await removeSubscription(subscription.endpoint);
 * ```
 */
export async function webPushSend(target: WebPushSubscription, payload: string, config: WebPushConfig, options: WebPushSendOptions = {}): Promise<WebPushResult> {
	assertConfig(config)
	const headers = requestHeaders(options)
	const plaintext = utf8(payload)
	if (plaintext.length > maxPayloadBytes) throw new RangeError(`Web Push: el mensaje ocupa ${plaintext.length} bytes y el máximo es ${maxPayloadBytes}`)
	const decoded = decodeSubscription(target, config.hosts)
	// The message says which field is wrong, never its value: an endpoint identifies a device.
	if (!('url' in decoded)) throw new TypeError(`Web Push: suscripción no válida. ${decoded.map((issue) => issue.message).join(' ')}`)
	const [body, authorization] = await Promise.all([encryptPushMessage(plaintext, decoded.p256dh, decoded.auth), vapidAuthorization(config, decoded.url.origin)])
	let response: Response
	try {
		response = await pushTransport.fetch(decoded.url, {
			method: 'POST',
			headers: { ...headers, authorization, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream' },
			body,
			// A known push service never redirects; following one would leave the list of hosts.
			redirect: 'manual',
			// Defense in depth: the endpoint was checked against the hosts, and safeFetch still refuses a
			// name that resolves to a private address or a response that outgrows what a push service sends.
			allowedHosts: config.hosts ?? webPushServiceHosts,
			protocols: ['https:'],
			maxRedirects: 0,
			maxBytes: maxResponseBytes,
			timeoutMs: requestTimeoutMs,
		})
	} catch {
		return { type: 'failed', status: 0 }
	}
	// Nobody reads the body: releasing it frees the connection.
	await response.body?.cancel().catch(() => {})
	if (response.ok) return { type: 'sent' }
	return goneStatuses.has(response.status) ? { type: 'gone' } : { type: 'failed', status: response.status }
}
