import type { Schema } from '../server/schema'
import type { WebPushSubscription } from '../shared/push'

import { decodeBase64Url } from '../auth/webauthn/bytes'
import { authSecretBytes, importSubscriptionKey } from './encryption'
import { assertPushHosts, pushEndpoint, webPushServiceHosts } from './endpoint'
import { decodePublicKey } from './vapid'

/** A subscription ready to send to: its checked URL and its keys as bytes. */
export interface DecodedSubscription {
	readonly url: URL
	readonly p256dh: Uint8Array<ArrayBuffer>
	readonly auth: Uint8Array<ArrayBuffer>
}

interface SubscriptionIssue {
	readonly message: string
	readonly path: readonly string[]
}

function record(value: unknown): Record<string, unknown> | undefined {
	return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

/** Reads a subscription from outside, or says what is wrong without repeating its values. */
export function decodeSubscription(value: unknown, hosts: readonly string[] = webPushServiceHosts): DecodedSubscription | readonly SubscriptionIssue[] {
	const input = record(value)
	const keys = record(input?.keys)
	const url = pushEndpoint(input?.endpoint, hosts)
	const p256dh = decodePublicKey(keys?.p256dh)
	const auth = decodeBase64Url(keys?.auth, authSecretBytes)
	if (url && p256dh && auth?.length === authSecretBytes) return { url, p256dh, auth }
	return [
		...(url ? [] : [{ message: 'El endpoint no es de un servicio push admitido.', path: ['endpoint'] }]),
		...(p256dh ? [] : [{ message: 'La clave pública de la suscripción no es válida.', path: ['keys', 'p256dh'] }]),
		...(auth?.length === authSecretBytes ? [] : [{ message: 'El secreto de la suscripción no es válido.', path: ['keys', 'auth'] }]),
	]
}

/**
 * Crea un schema como {@link webPushSubscriptionSchema} que admite otros servicios push, por ejemplo
 * uno propio. La lista sustituye a la de por defecto; pon la misma en `hosts` de la configuración.
 *
 * @param hosts Hosts admitidos: un nombre completo (`"push.example.com"`) o todos los subdominios de
 * uno (`"*.example.com"`). El servidor hace peticiones a ellos: pon sólo servicios push de confianza.
 * @returns El schema (Standard Schema v1).
 * @throws {TypeError} Si un host no es un nombre completo, como una IP o `localhost`.
 * @since 2.0.0
 * @example
 * ```ts
 * import { createWebPushSubscriptionSchema, webPushServiceHosts } from "@meekojs/meeko/push";
 *
 * export const subscriptionSchema = createWebPushSubscriptionSchema([...webPushServiceHosts, "push.example.com"]);
 * ```
 */
export function createWebPushSubscriptionSchema(hosts: readonly string[]): Schema<WebPushSubscription> {
	assertPushHosts(hosts)
	return {
		'~standard': {
			version: 1,
			async validate(value) {
				const decoded = decodeSubscription(value, hosts)
				if (!('url' in decoded)) return { issues: decoded }
				try {
					await importSubscriptionKey(decoded.p256dh)
				} catch {
					return { issues: [{ message: 'La clave pública de la suscripción no es válida.', path: ['keys', 'p256dh'] }] }
				}
				const { endpoint, keys } = value as WebPushSubscription
				return { value: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } } }
			},
		},
	}
}

/**
 * Schema (Standard Schema v1) del cuerpo de la ruta que guarda la suscripción de un navegador. Exige
 * un `endpoint` `https:` de un servicio push conocido ({@link webPushServiceHosts}), para que nadie
 * use el servidor para llamar a otra dirección, y unas claves válidas. Descarta los demás campos.
 * Valida de forma asíncrona.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * // server/api/push/subscription.post.ts
 * import { webPushSubscriptionSchema } from "@meekojs/meeko/push";
 *
 * export default defineApiRoute({
 *   auth: "required",
 *   body: webPushSubscriptionSchema,
 *   rateLimit: { limit: 10, window: "1m" },
 *   handler: async ({ body, session }) => {
 *     const { userId } = session.current?.data as { userId: string };
 *     await saveSubscription(userId, body);
 *     return { ok: true };
 *   },
 * });
 * ```
 */
export const webPushSubscriptionSchema: Schema<WebPushSubscription> = createWebPushSubscriptionSchema(webPushServiceHosts)
