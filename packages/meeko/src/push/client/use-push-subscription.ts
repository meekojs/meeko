import type { ReadonlySignal, Signal } from '../../core/reactivity'
import type { WebPushSubscription } from '../../shared/push'

import { onMounted } from '../../app/runtime/lifecycle'
import { fromBase64Url, toBase64Url } from '../../auth/client/base64url'
import { markExternalSignal, signal } from '../../core/reactivity'
import { serviceWorkerPath } from '../../shared/pwa'

const defaultTimeoutMs = 20_000
/** Safari accepts Web Push from iOS and iPadOS 16.4, and only in an installed application. */
const iosPushVersion = { major: 16, minor: 4 } as const

/**
 * Si este navegador puede recibir avisos: `checking` en el servidor y hasta que el componente se
 * monta; `supported`; `needs-install` en un iPhone o iPad donde la web todavía no está en la pantalla
 * de inicio (explica cómo añadirla en vez de enseñar el botón), o `unsupported`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { PushSupport } from "@meekojs/meeko/push/client";
 *
 * const messages: Partial<Record<PushSupport, string>> = {
 *   "needs-install": "Para recibir avisos, pulsa Compartir y «Añadir a pantalla de inicio».",
 *   unsupported: "Este navegador no admite avisos.",
 * };
 * ```
 */
export type PushSupport = 'checking' | 'needs-install' | 'supported' | 'unsupported'

/**
 * Códigos estables de {@link PushSubscriptionError}, para mostrar un mensaje propio:
 *
 * | Código               | Cuándo                                                                                  |
 * | -------------------- | --------------------------------------------------------------------------------------- |
 * | `PUSH_UNSUPPORTED`   | El navegador no admite Web Push o la página no es segura (HTTPS o `localhost`).         |
 * | `PUSH_NEEDS_INSTALL` | En iOS y iPadOS, la web todavía no está en la pantalla de inicio.                       |
 * | `PUSH_DENIED`        | El usuario bloqueó los avisos: sólo puede cambiarlo en los ajustes del navegador.       |
 * | `PUSH_DISMISSED`     | El usuario cerró la petición de permiso sin responder; se puede volver a pedir.         |
 * | `PUSH_TIMEOUT`       | El navegador no respondió a tiempo, por ejemplo sin conexión con su servicio push.      |
 * | `PUSH_FAILED`        | Cualquier otro fallo, como una clave pública no válida; `cause` conserva el original.   |
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { PushSubscriptionErrorCode } from "@meekojs/meeko/push/client";
 *
 * const messages: Partial<Record<PushSubscriptionErrorCode, string>> = {
 *   PUSH_DENIED: "Los avisos están bloqueados. Actívalos en los ajustes del navegador.",
 *   PUSH_TIMEOUT: "El navegador no respondió. Inténtalo de nuevo.",
 * };
 * ```
 */
export type PushSubscriptionErrorCode = 'PUSH_DENIED' | 'PUSH_DISMISSED' | 'PUSH_FAILED' | 'PUSH_NEEDS_INSTALL' | 'PUSH_TIMEOUT' | 'PUSH_UNSUPPORTED'

/**
 * Fallo al activar o desactivar los avisos, con un `code` estable (véase
 * {@link PushSubscriptionErrorCode}) y el error del navegador en `cause`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { PushSubscriptionError } from "@meekojs/meeko/push/client";
 *
 * try {
 *   await push.subscribe();
 * } catch (error) {
 *   if (!(error instanceof PushSubscriptionError)) throw error;
 *   if (error.code !== "PUSH_DISMISSED") message.value = "No se pudieron activar los avisos.";
 * }
 * ```
 */
export class PushSubscriptionError extends Error {
	/** Código estable del fallo. */
	readonly code: PushSubscriptionErrorCode
	/**
	 * @param code Código estable del fallo.
	 * @param message Mensaje técnico, en inglés.
	 * @param options `cause`, el error original del navegador.
	 */
	constructor(code: PushSubscriptionErrorCode, message: string, options?: ErrorOptions) {
		super(message, options)
		this.name = 'PushSubscriptionError'
		this.code = code
	}
}

/**
 * Opciones de {@link usePushSubscription}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { UsePushSubscriptionOptions } from "@meekojs/meeko/push/client";
 *
 * const options: UsePushSubscriptionOptions = { publicKey: data.pushKey, timeout: 30_000 };
 * ```
 */
export interface UsePushSubscriptionOptions {
	/** Clave pública del servidor (`WebPushConfig.publicKey`), en base64url. */
	readonly publicKey: string
	/** Ámbito del service worker. Por defecto, `"/"`. */
	readonly scope?: string
	/** URL del service worker. Por defecto, `"/sw.js"`, el que genera la opción `pwa`. */
	readonly worker?: string
	/** Milisegundos que se espera al navegador, sin contar la petición de permiso. Por defecto, 20 000. */
	readonly timeout?: number
}

/**
 * Estado y acciones de {@link usePushSubscription}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { PushSubscriptionState } from "@meekojs/meeko/push/client";
 *
 * const canActivate = (push: PushSubscriptionState): boolean =>
 *   push.support.value === "supported" && push.permission.value !== "denied" && !push.subscription.value;
 * ```
 */
export interface PushSubscriptionState {
	/** Si este navegador puede recibir avisos. */
	readonly support: ReadonlySignal<PushSupport>
	/** Permiso del usuario: `"default"` hasta que responde. */
	readonly permission: ReadonlySignal<NotificationPermission>
	/** La suscripción de este navegador, o `null`. Al cargar la página, vuelve a guardarla en el servidor: el navegador puede renovarla. */
	readonly subscription: ReadonlySignal<WebPushSubscription | null>
	/** `true` mientras `subscribe` o `unsubscribe` trabajan. */
	readonly pending: ReadonlySignal<boolean>
	/**
	 * Pide permiso y suscribe este navegador. Llámala al pulsar un botón: los navegadores ignoran la
	 * petición si no viene de un gesto del usuario.
	 *
	 * @returns La suscripción, para enviarla al servidor.
	 * @throws {PushSubscriptionError} Si no es posible o el usuario no lo permite.
	 */
	subscribe(): Promise<WebPushSubscription>
	/**
	 * Cancela la suscripción de este navegador.
	 *
	 * @returns El `endpoint` cancelado, para borrarlo en el servidor, o `null` si no había ninguna.
	 * @throws {PushSubscriptionError} Si el navegador falla o no responde.
	 */
	unsubscribe(): Promise<string | null>
}

/** Whether an iPhone or iPad could receive messages once the site is installed; `false` on any other device. */
function canInstallForPush(browser: Navigator): boolean {
	// An iPad presents itself as a Mac with a touch screen.
	const ios = /iPhone|iPad|iPod/.test(browser.userAgent) || (/Macintosh/.test(browser.userAgent) && browser.maxTouchPoints > 1)
	if (!ios || (browser as { standalone?: boolean }).standalone === true) return false
	const version = /(?:(?:iPhone|CPU) OS |Version\/)(\d+)[._](\d+)/.exec(browser.userAgent)
	if (!version) return true
	const [major, minor] = [Number(version[1]), Number(version[2])]
	return major > iosPushVersion.major || (major === iosPushVersion.major && minor >= iosPushVersion.minor)
}

function detectSupport(): PushSupport {
	if (!window.isSecureContext) return 'unsupported'
	if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'supported'
	return canInstallForPush(navigator) ? 'needs-install' : 'unsupported'
}

function serialize(subscription: PushSubscription): WebPushSubscription {
	const { endpoint, keys } = subscription.toJSON()
	if (!endpoint || !keys?.p256dh || !keys.auth) throw new PushSubscriptionError('PUSH_FAILED', 'The browser returned a push subscription without keys')
	return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
}

/** Rejects with `PUSH_TIMEOUT` when `work` takes too long: some browsers never answer. */
async function within<T>(work: Promise<T>, timeout: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined
	const expired = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(new PushSubscriptionError('PUSH_TIMEOUT', `The browser did not answer in ${timeout} ms`)), timeout)
	})
	try {
		return await Promise.race([work, expired])
	} finally {
		clearTimeout(timer)
	}
}

/** Waits for the worker of `registration`; `serviceWorker.ready` only follows the scope of the page. */
function activated(registration: ServiceWorkerRegistration): Promise<ServiceWorkerRegistration> {
	const worker = registration.active ?? registration.waiting ?? registration.installing
	if (!worker) return Promise.reject(new Error('The service worker was not installed'))
	return new Promise((resolve, reject) => {
		const check = (): void => {
			if (worker.state === 'activated') resolve(registration)
			else if (worker.state === 'redundant') reject(new Error('The service worker could not be installed'))
			else return
			worker.removeEventListener('statechange', check)
		}
		worker.addEventListener('statechange', check)
		check()
	})
}

/** The registration of exactly `scope`: `getRegistration` also answers with one of a wider scope. */
async function registrationOf(scope: string): Promise<ServiceWorkerRegistration | undefined> {
	const url = new URL(scope, location.href).href
	const registration = await navigator.serviceWorker.getRegistration(url)
	return registration?.scope === url ? registration : undefined
}

async function subscribeWith(registration: ServiceWorkerRegistration, publicKey: string): Promise<PushSubscription> {
	const current = await registration.pushManager.getSubscription()
	if (current) {
		const key = current.options.applicationServerKey
		if (key && toBase64Url(key) === publicKey) return current
		// Made for another key of the server: its messages would be rejected.
		await current.unsubscribe()
	}
	return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(publicKey) })
}

/** A signal of the browser's state: the SSR payload and HMR leave it out. */
function browserSignal<T>(value: T): Signal<T> {
	const result = signal(value)
	markExternalSignal(result as Signal<unknown>)
	return result
}

/**
 * Suscribe el navegador a las notificaciones Web Push del servidor. Llámalo en el script de un
 * componente; en el servidor no hace nada. Nunca pide permiso por su cuenta: eso lo hace
 * `subscribe()`, al pulsar un botón. Registra el service worker sólo al suscribirse.
 *
 * Envía la suscripción a una ruta propia que la valide con `webPushSubscriptionSchema` y la guarde
 * con el usuario de la sesión. Al cerrar sesión en un equipo compartido, llama a `unsubscribe()`.
 *
 * @param options Clave pública del servidor, service worker y tiempo límite.
 * @returns El estado del navegador, en señales, y las acciones.
 * @throws {Error} Fuera del script de un componente.
 * @since 2.0.0
 * @example
 * ```html
 * <script lang="ts">
 * import { usePushSubscription } from "@meekojs/meeko/push/client";
 *
 * const { publicKey } = defineProps<{ publicKey: string }>();
 * const push = usePushSubscription({ publicKey });
 * const activate = async (): Promise<void> => {
 *   await api.push.subscription.post({ body: await push.subscribe() });
 * };
 * </script>
 * <template>
 *   {#if push.support.value === "needs-install"}<p>Añade la web a la pantalla de inicio para recibir avisos.</p>{/if}
 *   {#if push.support.value === "supported" && !push.subscription.value}
 *     <button type="button" on:click="activate" bind:disabled="push.pending.value">Activar avisos</button>
 *   {/if}
 * </template>
 * ```
 */
export function usePushSubscription(options: UsePushSubscriptionOptions): PushSubscriptionState {
	const { publicKey, scope = '/', timeout = defaultTimeoutMs, worker = serviceWorkerPath } = options
	const support = browserSignal<PushSupport>('checking')
	const permission = browserSignal<NotificationPermission>('default')
	const subscription = browserSignal<WebPushSubscription | null>(null)
	const pending = browserSignal(false)
	let running: Promise<unknown> | undefined

	/** Runs `work` after any earlier action, so two quick clicks never overlap. */
	async function exclusive<T>(work: () => Promise<T>): Promise<T> {
		const previous = running
		const current = (async () => {
			await previous?.catch(() => {})
			return await work()
		})()
		running = current
		pending.value = true
		try {
			return await current
		} catch (error) {
			throw error instanceof PushSubscriptionError ? error : new PushSubscriptionError('PUSH_FAILED', 'The browser could not change the push subscription', { cause: error })
		} finally {
			if (running === current) {
				running = undefined
				pending.value = false
			}
		}
	}

	onMounted(async () => {
		support.value = detectSupport()
		if (support.value !== 'supported') return
		permission.value = Notification.permission
		try {
			const current = await (await registrationOf(scope))?.pushManager.getSubscription()
			// An action that started meanwhile knows better.
			if (current && !running) subscription.value = serialize(current)
		} catch {
			// The browser blocks service workers here, as some private windows do.
			support.value = 'unsupported'
		}
	})

	return {
		support,
		permission,
		subscription,
		pending,
		subscribe: () =>
			exclusive(async () => {
				const found = detectSupport()
				if (found !== 'supported') throw new PushSubscriptionError(found === 'needs-install' ? 'PUSH_NEEDS_INSTALL' : 'PUSH_UNSUPPORTED', `Push notifications are not available: ${found}`)
				// The user decides without a time limit.
				permission.value = await Notification.requestPermission()
				if (permission.value !== 'granted') throw new PushSubscriptionError(permission.value === 'denied' ? 'PUSH_DENIED' : 'PUSH_DISMISSED', 'The user did not allow notifications')
				const result = await within(
					(async () => {
						const registration = await navigator.serviceWorker.register(worker, { scope, updateViaCache: 'none' })
						return serialize(await subscribeWith(await activated(registration), publicKey))
					})(),
					timeout,
				)
				subscription.value = result
				return result
			}),
		unsubscribe: () =>
			exclusive(async () => {
				if (detectSupport() !== 'supported') return null
				const endpoint = await within(
					(async () => {
						const current = await (await registrationOf(scope))?.pushManager.getSubscription()
						if (current) await current.unsubscribe()
						return current?.endpoint ?? null
					})(),
					timeout,
				)
				subscription.value = null
				return endpoint
			}),
	}
}
