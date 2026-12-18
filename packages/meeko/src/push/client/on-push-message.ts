import type { WebPushNotification } from '../../shared/push'

import { pushMessageType } from '../../shared/pwa'

/**
 * Mensaje push tal como lo envió el servidor, que el service worker de `pwa` pasa a la página
 * visible antes de mostrar la notificación. Lleva los campos de {@link WebPushNotification}; un
 * mensaje que no era JSON llega como `{ body }`. Viene del servidor: compruébalo antes de usar
 * `data`.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { PushMessage } from "@meekojs/meeko/push/client";
 *
 * const isChat = (message: PushMessage): boolean => message.tag?.startsWith("chat-") === true;
 * ```
 */
export type PushMessage = Partial<WebPushNotification>

/**
 * Respuesta de un {@link PushMessageListener}: con `silent: true`, la notificación del sistema se
 * muestra sin sonido ni vibración, porque la página ya avisó a su manera.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { PushMessageResult } from "@meekojs/meeko/push/client";
 *
 * const quiet: PushMessageResult = { silent: true };
 * ```
 */
export interface PushMessageResult {
	/** `true` para que la notificación del sistema no suene ni vibre. */
	readonly silent?: boolean
}

/**
 * Función que recibe cada mensaje push mientras la página está a la vista. Puede ser asíncrona,
 * pero el worker sólo espera unos 300 ms: pasado ese plazo muestra la notificación con sonido.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { PushMessageListener } from "@meekojs/meeko/push/client";
 *
 * const listener: PushMessageListener = (message) => {
 *   console.log("aviso nuevo", message.title);
 * };
 * ```
 */
export type PushMessageListener = (message: PushMessage) => PushMessageResult | void | Promise<PushMessageResult | void>

const listeners = new Set<PushMessageListener>()
/** The container this module listens to: a test, or a new page, may bring another. */
let listening: ServiceWorkerContainer | undefined

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null
}

async function answer(port: MessagePort, message: PushMessage): Promise<void> {
	const results = await Promise.allSettled([...listeners].map(async (listener) => listener(message)))
	let silent = false
	for (const result of results) {
		if (result.status === 'rejected') console.error('Meeko: an onPushMessage listener failed', result.reason)
		else if (result.value?.silent === true) silent = true
	}
	port.postMessage({ silent })
}

function receive(event: MessageEvent): void {
	const [port] = event.ports
	const { data } = event
	if (!port || !isRecord(data) || data.type !== pushMessageType || !isRecord(data.message)) return
	void answer(port, data.message as PushMessage)
}

/**
 * Escucha los mensajes push que llegan mientras una ventana de la aplicación está a la vista. El
 * service worker de la opción `pwa` los pasa a la página antes de mostrar la notificación del
 * sistema, que sigue mostrándose: si algún `listener` devuelve `{ silent: true }`, sale sin sonido
 * ni vibración, por ejemplo porque la página reproduce el suyo. Con la página oculta o cerrada no
 * se llama. En el servidor y sin service workers no hace nada.
 *
 * Llámalo dentro de `onMounted` y devuelve su resultado, para dejar de escuchar al desmontar el
 * componente.
 *
 * @param listener Función que recibe cada mensaje; puede pedir que la notificación no suene.
 * @returns Función que deja de escuchar.
 * @since 2.4.0
 * @example
 * ```html
 * <script lang="ts">
 * import { onPushMessage } from "@meekojs/meeko/push/client";
 *
 * const ding = new Audio("/ding.mp3");
 * onMounted(() =>
 *   onPushMessage((message) => {
 *     if (message.tag?.startsWith("chat-") !== true) return;
 *     void ding.play();
 *     return { silent: true };
 *   }),
 * );
 * </script>
 * ```
 */
export function onPushMessage(listener: PushMessageListener): () => void {
	if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => {}
	const container = navigator.serviceWorker
	if (listening !== container) {
		listening?.removeEventListener('message', receive)
		container.addEventListener('message', receive)
		listening = container
	}
	listeners.add(listener)
	return () => void listeners.delete(listener)
}
