/** Path of the service worker that the `pwa` option generates, and the default of `usePushSubscription`. */
export const serviceWorkerPath = '/sw.js'
/** Path of the manifest that the `pwa` option generates. */
export const webManifestPath = '/manifest.webmanifest'

/**
 * Type of the message with which the worker of `pwa` tells each visible window that a push
 * arrived: `{ type, message }`, with the payload as the server sent it and a `MessagePort` that
 * answers `{ silent: boolean }`. `onPushMessage` of `@meekojs/meeko/push/client` listens to it.
 */
export const pushMessageType = 'meeko:push'

/**
 * Type of the message with which the worker of `pwa` asks an open window to show the page of a
 * clicked notification: `{ type, url }`, with an absolute URL of the same origin and a `MessagePort`
 * that answers `{ navigated: true }` once the client router takes it.
 */
export const notificationClickMessageType = 'meeko:notificationclick'
