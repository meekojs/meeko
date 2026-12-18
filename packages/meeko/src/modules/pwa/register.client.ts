import { definePlugin } from '../../app/definitions/define-plugin'
import { serviceWorkerPath } from '../../shared/pwa'
import { followNotificationClicks } from './notification-clicks'

/**
 * Registers the worker of the `pwa` option once the page has loaded, so it never competes with it,
 * and lets the worker take this window to the page of a clicked notification.
 */
export default definePlugin(() => {
	if (!('serviceWorker' in navigator)) return
	followNotificationClicks(navigator.serviceWorker, location.origin)
	const register = (): void => {
		// `updateViaCache`: a new version is found even when the host caches the file.
		navigator.serviceWorker.register(serviceWorkerPath, { updateViaCache: 'none' }).catch((error: unknown) => console.warn('Meeko could not register the service worker', error))
	}
	if (document.readyState === 'complete') register()
	else window.addEventListener('load', register, { once: true })
})
