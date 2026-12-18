import assert from 'node:assert/strict'
import test, { afterEach, describe } from 'node:test'

import type { PushMessageListener, PushSubscriptionErrorCode, PushSubscriptionState, UsePushSubscriptionOptions } from '../src/push-client.ts'

import { collectMounted, runMounted } from '../src/app/runtime/lifecycle.ts'
import { onPushMessage, PushSubscriptionError, usePushSubscription } from '../src/push-client.ts'

const publicKey = Buffer.from([4, ...new Uint8Array(64).fill(1)]).toString('base64url')
const otherKey = Uint8Array.from([4, ...new Uint8Array(64).fill(2)])
const origin = 'https://example.com'
const subscriptionJson = { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }

interface BrowserOptions {
	readonly answer?: NotificationPermission
	readonly current?: Uint8Array
	readonly subscribe?: () => Promise<unknown>
	readonly navigator?: object
	readonly supported?: boolean
}

const globals = ['window', 'navigator', 'location', 'Notification', 'PushManager'] as const
const original = globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)

afterEach(() => {
	for (const [name, descriptor] of original) {
		if (descriptor) Object.defineProperty(globalThis, name, descriptor)
		else Reflect.deleteProperty(globalThis, name)
	}
})

/** Installs a fake browser and returns what the page did with it. */
function browser(options: BrowserOptions = {}): { readonly calls: string[]; readonly registered: unknown[] } {
	const calls: string[] = []
	const registered: unknown[] = []
	const subscription = (key: Uint8Array) => ({
		endpoint: subscriptionJson.endpoint,
		options: { applicationServerKey: Uint8Array.from(key).buffer },
		toJSON: () => ({ ...subscriptionJson, expirationTime: null }),
		unsubscribe: async () => {
			calls.push('unsubscribe')
			current = null
			return true
		},
	})
	let current = options.current ? subscription(options.current) : null
	const registration = {
		scope: `${origin}/`,
		active: { state: 'activated', addEventListener() {}, removeEventListener() {} },
		pushManager: {
			getSubscription: async () => current,
			async subscribe({ applicationServerKey }: { applicationServerKey: ArrayBuffer }) {
				calls.push('subscribe')
				if (options.subscribe) return options.subscribe()
				return (current = subscription(new Uint8Array(applicationServerKey)))
			},
		},
	}
	const install = (name: (typeof globals)[number], value: unknown): void => void Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
	const supported = options.supported ?? true
	const Notification = {
		permission: 'default',
		async requestPermission() {
			calls.push('permission')
			return (Notification.permission = options.answer ?? 'granted')
		},
	}
	install('location', { href: `${origin}/panel` })
	install('window', { isSecureContext: true, ...(supported ? { PushManager: class {}, Notification } : {}) })
	install('Notification', Notification)
	install('navigator', {
		userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
		maxTouchPoints: 0,
		...(supported
			? {
					serviceWorker: {
						getRegistration: async () => (options.current ? registration : undefined),
						async register(url: string, settings: object) {
							calls.push('register')
							registered.push([url, settings])
							return registration
						},
					},
				}
			: {}),
		...options.navigator,
	})
	return { calls, registered }
}

/** Runs the composable in a mounted component and waits for what it reads on mount. */
async function mount(options: Partial<UsePushSubscriptionOptions> = {}): Promise<PushSubscriptionState> {
	const queue: Parameters<typeof runMounted>[0] = []
	const state = collectMounted(queue, () => usePushSubscription({ publicKey, ...options }))
	assert.equal(state.support.value, 'checking', 'the first render matches the server')
	runMounted(queue)
	await new Promise((resolve) => setImmediate(resolve))
	return state
}

const failsWith = (code: PushSubscriptionErrorCode) => (error: unknown) => error instanceof PushSubscriptionError && error.code === code

const iphone = (version: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${version} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`
const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'

for (const [name, navigator, expected] of [
	['an iPhone in Safari', { userAgent: iphone('17_4') }, 'needs-install'],
	['an iPhone with a two-digit minor version', { userAgent: iphone('16_10') }, 'needs-install'],
	['an iPad that looks like a Mac', { userAgent: ipad, maxTouchPoints: 5 }, 'needs-install'],
	['an old iPhone', { userAgent: iphone('16_3') }, 'unsupported'],
	['an installed site without Web Push', { userAgent: iphone('17_4'), standalone: true }, 'unsupported'],
	['a Mac without Web Push', { userAgent: ipad }, 'unsupported'],
] as const) {
	test(`${name} is ${expected}`, async () => {
		browser({ supported: false, navigator })
		const push = await mount()
		assert.equal(push.support.value, expected)
		await assert.rejects(push.subscribe(), failsWith(expected === 'needs-install' ? 'PUSH_NEEDS_INSTALL' : 'PUSH_UNSUPPORTED'))
	})
}

test('mounting asks for nothing, and subscribe() registers the worker and returns what the server saves', async () => {
	const { calls, registered } = browser()
	const push = await mount()
	assert.deepEqual([push.support.value, push.permission.value, push.subscription.value, calls], ['supported', 'default', null, []])
	const subscribing = push.subscribe()
	assert.equal(push.pending.value, true)
	assert.deepEqual(await subscribing, subscriptionJson)
	assert.deepEqual(calls, ['permission', 'register', 'subscribe'])
	assert.deepEqual(registered, [['/sw.js', { scope: '/', updateViaCache: 'none' }]])
	assert.deepEqual([push.permission.value, push.subscription.value, push.pending.value], ['granted', subscriptionJson, false])
})

test('a subscription of this server is kept, and one of another key is replaced', async () => {
	const same = browser({ current: new Uint8Array(Buffer.from(publicKey, 'base64url')) })
	const push = await mount()
	assert.deepEqual(push.subscription.value, subscriptionJson)
	await push.subscribe()
	assert.ok(!same.calls.includes('subscribe'))
	const other = browser({ current: otherKey })
	await (await mount()).subscribe()
	assert.deepEqual(other.calls.slice(-2), ['unsubscribe', 'subscribe'])
})

for (const [answer, code] of [
	['denied', 'PUSH_DENIED'],
	['default', 'PUSH_DISMISSED'],
] as const) {
	test(`the answer "${answer}" to the permission rejects with ${code}`, async () => {
		const { calls } = browser({ answer })
		const push = await mount()
		await assert.rejects(push.subscribe(), failsWith(code))
		assert.deepEqual([push.permission.value, push.pending.value, calls], [answer, false, ['permission']])
	})
}

test('a browser that never answers rejects with PUSH_TIMEOUT', async () => {
	browser({ subscribe: () => new Promise(() => {}) })
	const push = await mount({ timeout: 5 })
	await assert.rejects(push.subscribe(), failsWith('PUSH_TIMEOUT'))
	assert.equal(push.pending.value, false)
})

test('a failure of the browser keeps its cause', async () => {
	const cause = new Error('push service error')
	browser({ subscribe: () => Promise.reject(cause) })
	await assert.rejects((await mount()).subscribe(), (error: unknown) => failsWith('PUSH_FAILED')(error) && (error as Error).cause === cause)
})

test('unsubscribe() gives the endpoint that the server deletes', async () => {
	browser({ current: otherKey })
	const push = await mount()
	assert.equal(await push.unsubscribe(), subscriptionJson.endpoint)
	assert.equal(push.subscription.value, null)
	assert.equal(await push.unsubscribe(), null)
})

describe('onPushMessage', () => {
	/** A page whose service worker container records its listeners; `push` sends what the worker of `pwa` sends. */
	function page() {
		const listeners = new Set<(event: object) => void>()
		const serviceWorker = { addEventListener: (_type: string, listener: (event: object) => void) => void listeners.add(listener), removeEventListener: (_type: string, listener: (event: object) => void) => void listeners.delete(listener) }
		Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker }, configurable: true, writable: true })
		return {
			listeners,
			/** The answer of the page, or `undefined` when it leaves the message alone. */
			push(data: unknown, withPort = true): Promise<unknown> {
				return new Promise((resolve) => {
					const ports = withPort ? [{ postMessage: resolve }] : []
					for (const listener of listeners) listener({ data, ports })
					setImmediate(() => resolve(undefined))
				})
			},
		}
	}
	const message = { title: 'Hola', url: '/m/7', data: { sound: 'ding' } }
	const pushed = { type: 'meeko:push', message }

	test('gives each listener the message and keeps the notification silent if one asks', async () => {
		const { push } = page()
		const heard: unknown[] = []
		const stops = [onPushMessage((received) => void heard.push(received)), onPushMessage(async () => ({ silent: true }))]
		assert.deepEqual(await push(pushed), { silent: true })
		assert.deepEqual(heard, [message])
		for (const stop of stops) stop()
	})

	for (const [name, listener] of [
		['no listener asks for it', () => ({ silent: false })],
		['a listener fails', () => Promise.reject(new Error('no sound'))],
	] as const) {
		test(`lets the notification sound when ${name}`, async (context) => {
			const { push } = page()
			context.mock.method(console, 'error', () => {})
			const stop = onPushMessage(listener as PushMessageListener)
			assert.deepEqual(await push(pushed), { silent: false })
			stop()
		})
	}

	test('stops listening with the function it returns, and still answers the worker', async () => {
		const { push } = page()
		let calls = 0
		onPushMessage(() => {
			calls++
			return { silent: true }
		})()
		assert.deepEqual([await push(pushed), calls], [{ silent: false }, 0])
	})

	for (const [name, data, withPort] of [
		['another message', { type: 'meeko:notificationclick', url: '/m/7' }, true],
		['a message without a port', pushed, false],
		['a push without its message', { type: 'meeko:push', message: 'Hola' }, true],
	] as const) {
		test(`leaves ${name} alone`, async () => {
			const { push } = page()
			let calls = 0
			const stop = onPushMessage(() => void calls++)
			assert.deepEqual([await push(data, withPort), calls], [undefined, 0])
			stop()
		})
	}

	test('does nothing without service workers', () => {
		Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true })
		onPushMessage(() => ({ silent: true }))()
	})
})
