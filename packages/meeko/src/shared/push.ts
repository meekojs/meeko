/**
 * Suscripción de un navegador a las notificaciones, tal como la da `PushSubscription.toJSON()`: lo
 * que el navegador envía al servidor y el servidor guarda. `endpoint` identifica al dispositivo y
 * quien lo tiene puede intentar escribirle: trátalo como un dato personal y no lo registres.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { WebPushSubscription } from "@meekojs/meeko/push";
 *
 * const subscriptionOf = (row: { endpoint: string; p256dh: string; auth: string }): WebPushSubscription => ({
 *   endpoint: row.endpoint,
 *   keys: { p256dh: row.p256dh, auth: row.auth },
 * });
 * ```
 */
export interface WebPushSubscription {
	/** URL `https:` del servicio push del navegador a la que se envían los mensajes. */
	readonly endpoint: string
	/** Claves del navegador, en base64url, con las que se cifra cada mensaje. */
	readonly keys: {
		/** Clave pública P-256 del navegador. */
		readonly p256dh: string
		/** Secreto de autenticación de la suscripción. */
		readonly auth: string
	}
}

/**
 * Mensaje que entiende el service worker que genera la opción `pwa`: envíalo como JSON con
 * `webPushSend`. Los campos son los de `Notification`, más `url`, la página que se abre al pulsarla
 * (en la ventana de la aplicación que ya esté abierta, si hay una), y `data`, para la página.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { WebPushNotification } from "@meekojs/meeko/push";
 *
 * const notification: WebPushNotification = { title: "Mensaje nuevo", body: "Ana: ¿quedamos?", url: "/panel/mensajes/7", tag: "chat-7" };
 * ```
 */
export interface WebPushNotification {
	/** Título; sin él, el worker usa el nombre de la aplicación. */
	readonly title: string
	/** Texto de la notificación. */
	readonly body?: string
	/**
	 * Página que se abre al pulsarla. Sólo se admite el mismo origen; por defecto, `start_url`. Si la
	 * aplicación ya está abierta en otra página, esa ventana navega a ella sin recargar.
	 */
	readonly url?: string
	/** Las notificaciones con el mismo `tag` se sustituyen en vez de acumularse. */
	readonly tag?: string
	/** Vuelve a avisar (sonido, vibración) al sustituir una notificación con el mismo `tag`. */
	readonly renotify?: boolean
	/** URL del icono; por defecto, el mayor de los del manifest. */
	readonly icon?: string
	/** URL del icono monocromo de la barra de estado de Android. */
	readonly badge?: string
	/** URL de una imagen grande, en los navegadores que la muestran. */
	readonly image?: string
	/** Idioma del texto, como `"es"`. */
	readonly lang?: string
	/** Dirección del texto. */
	readonly dir?: 'auto' | 'ltr' | 'rtl'
	/** La notificación espera a que el usuario la cierre o la pulse. */
	readonly requireInteraction?: boolean
	/** Sin sonido ni vibración. */
	readonly silent?: boolean
	/** Momento del suceso, en milisegundos. */
	readonly timestamp?: number
	/**
	 * Datos propios para la página que está a la vista, que los recibe con `onPushMessage`. No se
	 * muestran en la notificación.
	 *
	 * @since 2.4.0
	 */
	readonly data?: unknown
}
