import { appNavigationAvailable, currentAppNavigation, navigateApp } from '../../app/runtime/navigate'
import { notificationClickMessageType } from '../../shared/pwa'

/** The part of `navigator.serviceWorker` that hears the worker. */
type WorkerMessages = Pick<ServiceWorkerContainer, 'addEventListener'>

/**
 * Takes this window to the page of a notification that the worker of `pwa` sends after a click,
 * through the client router of the mounted application. Only a URL of this origin is followed;
 * without an application, the worker gets no answer and loads the page itself.
 */
export function followNotificationClicks(container: WorkerMessages, origin: string): void {
	container.addEventListener('message', (event) => {
		const { data, ports } = event
		const [port] = ports
		if (!port || typeof data !== 'object' || data === null || (data as { type?: unknown }).type !== notificationClickMessageType) return
		const { url } = data as { url?: unknown }
		if (typeof url !== 'string' || !URL.canParse(url) || new URL(url).origin !== origin || !appNavigationAvailable()) return
		const app = currentAppNavigation('pwa')
		port.postMessage({ navigated: true })
		navigateApp(app, url).catch(app.report)
	})
}
