import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto'
import test, { describe } from 'node:test'

import type { WebPushConfig, WebPushSendOptions, WebPushSubscription } from '../src/push.ts'

import { createWebPushSubscriptionSchema, setWebPushTransport, webPushConfigFromEnv, webPushGenerateKeys, webPushSend, webPushServiceHosts, webPushSubscriptionSchema } from '../src/push.ts'
import { encryptAes128Gcm, encryptPushMessage } from '../src/push/encryption.ts'

const endpoint = 'https://fcm.googleapis.com/fcm/send/device-1'
const subject = 'mailto:push@example.com'

const bytes = (encoded: string): Uint8Array<ArrayBuffer> => Uint8Array.from(Buffer.from(encoded.replace(/\s/g, ''), 'base64url'))
const encode = (value: Uint8Array): string => Buffer.from(value).toString('base64url')

/** A browser: its subscription and what its own keys read of a message. */
function createBrowser(target = endpoint): { readonly subscription: WebPushSubscription; readonly read: (body: Uint8Array) => string } {
	const ecdh = createECDH('prime256v1')
	const publicKey = ecdh.generateKeys()
	const auth = crypto.getRandomValues(new Uint8Array(16))
	return {
		subscription: { endpoint: target, keys: { p256dh: encode(publicKey), auth: encode(auth) } },
		read(body) {
			const keyLength = body[20]!
			const [salt, serverKey, ciphertext] = [body.subarray(0, 16), body.subarray(21, 21 + keyLength), body.subarray(21 + keyLength)]
			const derive = (secret: Uint8Array, saltOf: Uint8Array, info: string | Uint8Array, length: number): Buffer => Buffer.from(hkdfSync('sha256', secret, saltOf, info, length))
			const inputKey = derive(ecdh.computeSecret(serverKey), auth, Buffer.concat([Buffer.from('WebPush: info\0'), publicKey, serverKey]), 32)
			const decipher = createDecipheriv('aes-128-gcm', derive(inputKey, salt, 'Content-Encoding: aes128gcm\0', 16), derive(inputKey, salt, 'Content-Encoding: nonce\0', 12))
			decipher.setAuthTag(ciphertext.subarray(-16))
			const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()])
			assert.equal(plain.at(-1), 2, 'the last record ends with its delimiter')
			return plain.subarray(0, -1).toString('utf8')
		},
	}
}

/** The claims of a VAPID `Authorization` whose signature matches its own public key, as a push service checks it. */
function readVapid(header: string): { readonly claims: { aud: string; exp: number; sub: string }; readonly header: unknown; readonly publicKey: string } {
	const match = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), ?k=([\w-]+)$/.exec(header)
	assert.ok(match, 'the header has the vapid scheme')
	const [, head, claims, signature, publicKey] = match as unknown as [string, string, string, string, string]
	const point = Buffer.from(publicKey, 'base64url')
	const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } })
	assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')), 'the signature matches the key')
	const parse = (part: string): unknown => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
	return { claims: parse(claims) as { aud: string; exp: number; sub: string }, header: parse(head), publicKey }
}

async function createConfig(extra: Partial<WebPushConfig> = {}): Promise<WebPushConfig> {
	return { ...(await webPushGenerateKeys()), subject, ...extra }
}

interface PushRequest {
	readonly url: string
	readonly headers: Headers
	readonly body: Uint8Array
	readonly redirect: RequestRedirect | undefined
}

/** A push service that answers with `respond` and keeps what it receives. */
function pushService(context: TestContext, respond: () => Response | Promise<Response> = () => new Response(null, { status: 201 })): PushRequest[] {
	const requests: PushRequest[] = []
	const restore = setWebPushTransport(async (url, init) => {
		requests.push({ url: String(url instanceof Request ? url.url : url), headers: new Headers(init?.headers), body: init?.body as Uint8Array, redirect: init?.redirect })
		return respond()
	})
	context.after(restore)
	return requests
}

describe('the test vectors of the RFCs', () => {
	test('RFC 8188, 3.1: one aes128gcm record', async () => {
		const body = await encryptAes128Gcm(Buffer.from('I am the walrus'), bytes('yqdlZ-tYemfogSmv7Ws5PQ'), bytes('I1BsxtFttlv3u_Oo94xnmw'), new Uint8Array())
		assert.equal(encode(body), 'I1BsxtFttlv3u_Oo94xnmwAAEAAA-NAVub2qFgBEuQKRapoZu-IxkIva3MEB1PD-ly8Thjg')
	})

	test('RFC 8291, appendix A: a message for a browser', async () => {
		const point = bytes('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8')
		const curve = { name: 'ECDH', namedCurve: 'P-256' }
		const jwk = { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: encode(point.subarray(1, 33)), y: encode(point.subarray(33)) }
		const body = await encryptPushMessage(bytes('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24'), bytes('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'), bytes('BTBZMqHH6r4Tts7J_aSIgg'), {
			salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'),
			serverKeys: { publicKey: await crypto.subtle.importKey('raw', point, curve, true, []), privateKey: await crypto.subtle.importKey('jwk', jwk, curve, false, ['deriveBits']) },
		})
		assert.equal(encode(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
	})

	// ECDSA signatures are random, so the example proves the reader that checks our own tokens.
	test('RFC 8292, 2.4: the example token and ours read the same way', async (context) => {
		const example = readVapid('vapid t=eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1haWx0bzpwdXNoQGV4YW1wbGUuY29tIn0.i3CYb7t4xfxCDquptFOepC9GAu_HLGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA, k=BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs')
		const requests = pushService(context)
		const config = await createConfig()
		await webPushSend(createBrowser().subscription, 'x', config)
		const own = readVapid(requests[0]!.headers.get('authorization')!)
		assert.deepEqual(own.header, example.header)
		assert.deepEqual(Object.keys(own.claims), Object.keys(example.claims))
		assert.equal(own.claims.sub, example.claims.sub)
		assert.equal(own.claims.aud, 'https://fcm.googleapis.com')
		assert.equal(own.publicKey, config.publicKey)
		const seconds = own.claims.exp - Date.now() / 1000
		assert.ok(seconds > 0 && seconds <= 24 * 60 * 60, 'the token lasts at most a day')
	})
})

describe('setWebPushTransport', () => {
	test('replaces the delivery until the returned function restores the guarded one', async (context) => {
		const connections = context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }))
		const config = { ...(await createConfig()), hosts: ['push.localhost'] }
		const subscription = createBrowser('https://push.localhost/send/1').subscription
		const restore = setWebPushTransport(async () => new Response(null, { status: 201 }))
		assert.deepEqual(await webPushSend(subscription, 'x', config), { type: 'sent' })
		restore()
		assert.deepEqual(await webPushSend(subscription, 'x', config), { type: 'failed', status: 0 })
		assert.equal(connections.mock.callCount(), 0)
	})

	test('refuses to replace the delivery in production', (context) => {
		const previous = process.env.NODE_ENV
		process.env.NODE_ENV = 'production'
		context.after(() => {
			if (previous === undefined) delete process.env.NODE_ENV
			else process.env.NODE_ENV = previous
		})
		assert.throws(() => setWebPushTransport(async () => new Response(null, { status: 201 })), /NODE_ENV=production/)
	})
})

describe('webPushSend', () => {
	test('only the browser of the subscription reads the message, and each one is encrypted anew', async (context) => {
		const requests = pushService(context)
		const config = await createConfig()
		const browser = createBrowser()
		const message = JSON.stringify({ title: 'Mañana a las 9 ☕', url: '/panel' })
		assert.deepEqual(await webPushSend(browser.subscription, message, config, { ttl: 60, urgency: 'high', topic: 'cita-7' }), { type: 'sent' })
		await webPushSend(browser.subscription, message, config)
		const [first, second] = requests as [PushRequest, PushRequest]
		assert.equal(first.url, endpoint)
		assert.equal(first.redirect, 'manual')
		assert.equal(browser.read(first.body), message)
		assert.notDeepEqual(first.body, second.body)
		assert.throws(() => createBrowser().read(first.body))
		assert.deepEqual(
			['content-encoding', 'ttl', 'urgency', 'topic'].map((name) => first.headers.get(name)),
			['aes128gcm', '60', 'high', 'cita-7'],
		)
		assert.equal(first.headers.get('authorization'), second.headers.get('authorization'), 'the signature is reused')
	})

	test('does not reach a host that is loopback, even if the project allows its name', async (context) => {
		// The real transport: `push.localhost` passes the shape of a host but is loopback by RFC 6761.
		const connections = context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }))
		const config = { ...(await createConfig()), hosts: ['push.localhost'] }
		const browser = createBrowser('https://push.localhost/send/1')
		assert.deepEqual(await webPushSend(browser.subscription, 'x', config), { type: 'failed', status: 0 })
		assert.equal(connections.mock.callCount(), 0)
	})

	for (const [answer, respond, expected] of [
		['202', () => new Response(null, { status: 202 }), { type: 'sent' }],
		['404', () => new Response('gone', { status: 404 }), { type: 'gone' }],
		['410', () => new Response(null, { status: 410 }), { type: 'gone' }],
		['429', () => new Response('slow down', { status: 429 }), { type: 'failed', status: 429 }],
		['a redirect', () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }), { type: 'failed', status: 302 }],
		['a network error', () => Promise.reject(new TypeError('fetch failed')), { type: 'failed', status: 0 }],
	] as const) {
		test(`answers ${JSON.stringify(expected)} to ${answer}`, async (context) => {
			const requests = pushService(context, respond)
			assert.deepEqual(await webPushSend(createBrowser().subscription, 'x', await createConfig()), expected)
			assert.equal(requests.length, 1)
		})
	}

	for (const [name, options] of [
		['a negative ttl', { ttl: -1 }],
		['an unknown urgency', { urgency: 'now' }],
		['a topic with a line break', { topic: 'a\r\nx-injected: 1' }],
	] as const) {
		test(`rejects ${name} before it calls anyone`, async (context) => {
			const requests = pushService(context)
			await assert.rejects(webPushSend(createBrowser().subscription, 'x', await createConfig(), options as WebPushSendOptions), /Web Push: (?:ttl|urgency|topic)/)
			assert.equal(requests.length, 0)
		})
	}

	test('the longest message fits in 4096 bytes and one more byte is rejected', async (context) => {
		const requests = pushService(context)
		const config = await createConfig()
		const browser = createBrowser()
		await webPushSend(browser.subscription, 'a'.repeat(3993), config)
		assert.equal(requests[0]!.body.length, 4096)
		await assert.rejects(webPushSend(browser.subscription, 'a'.repeat(3994), config), RangeError)
	})

	test('does not call an address outside the push services, nor repeats it in the error', async (context) => {
		const requests = pushService(context)
		await assert.rejects(webPushSend(createBrowser('https://169.254.169.254/latest/secret').subscription, 'x', await createConfig()), (error: Error) => error instanceof TypeError && !/169\.254|secret/.test(error.message))
		assert.equal(requests.length, 0)
	})

	test('sends to the hosts of the configuration', async (context) => {
		const requests = pushService(context)
		const own = 'https://push.example.com/1'
		assert.deepEqual(await webPushSend(createBrowser(own).subscription, 'x', await createConfig({ hosts: ['push.example.com'] })), { type: 'sent' })
		assert.equal(requests[0]!.url, own)
	})
})

describe('webPushSubscriptionSchema', () => {
	const validate = async (value: unknown, schema = webPushSubscriptionSchema) => schema['~standard'].validate(value)

	for (const host of ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'wns2-par02p.notify.windows.com', 'web.push.apple.com']) {
		test(`accepts ${host} and drops the other fields`, async () => {
			const { subscription } = createBrowser(`https://${host}/send/abc`)
			assert.deepEqual(await validate({ ...subscription, expirationTime: null, admin: true }), { value: subscription })
		})
	}

	for (const [name, target] of [
		['http', 'http://fcm.googleapis.com/send/1'],
		['loopback', 'https://127.0.0.1/send/1'],
		['a metadata address', 'https://169.254.169.254/latest/meta-data'],
		['IPv6 loopback', 'https://[::1]/send/1'],
		['localhost', 'https://localhost/send/1'],
		['an internal name', 'https://postgres:5432/'],
		['another domain', 'https://example.com/send/1'],
		['a domain that ends like a push service', 'https://evilfcm.googleapis.com/send/1'],
		['a push service as a prefix', 'https://fcm.googleapis.com.example.com/send/1'],
		['a suffix without its dot', 'https://evilpush.apple.com/send/1'],
		['credentials', 'https://fcm.googleapis.com@example.com/send/1'],
		['user info', 'https://user:pass@fcm.googleapis.com/send/1'],
		['another port', 'https://fcm.googleapis.com:8443/send/1'],
		['a huge URL', `https://fcm.googleapis.com/${'a'.repeat(3000)}`],
		['no URL', 'fcm.googleapis.com'],
	] as const) {
		test(`rejects an endpoint with ${name}`, async () => {
			const result = await validate(createBrowser(target).subscription)
			assert.deepEqual(
				(result as { issues: { path: string[] }[] }).issues.map((issue) => issue.path),
				[['endpoint']],
			)
		})
	}

	const valid = createBrowser().subscription
	for (const [name, keys, path] of [
		['a short public key', { ...valid.keys, p256dh: 'BAAA' }, ['keys', 'p256dh']],
		['a point outside the curve', { ...valid.keys, p256dh: encode(Uint8Array.from([4, ...new Uint8Array(64).fill(7)])) }, ['keys', 'p256dh']],
		['a long secret', { ...valid.keys, auth: encode(new Uint8Array(32)) }, ['keys', 'auth']],
	] as const) {
		test(`rejects ${name}`, async () => {
			const result = await validate({ endpoint, keys })
			assert.deepEqual(
				(result as { issues: { path: readonly string[] }[] }).issues.map((issue) => issue.path),
				[path],
			)
		})
	}

	test('rejects what is not a subscription', async () => {
		for (const value of [null, 'x', [], {}, { endpoint }]) assert.ok('issues' in (await validate(value)))
	})

	test('a project adds its own push service, but never an address', async () => {
		const schema = createWebPushSubscriptionSchema([...webPushServiceHosts, '*.push.example.com'])
		assert.ok('value' in (await validate(createBrowser('https://eu.push.example.com/1').subscription, schema)))
		for (const host of ['127.0.0.1', 'localhost', '*', '*.com', 'https://push.example.com']) assert.throws(() => createWebPushSubscriptionSchema([host]), TypeError, host)
	})
})

describe('webPushConfigFromEnv', () => {
	const environment = async (changes: Record<string, string | undefined> = {}): Promise<Record<string, string | undefined>> => {
		const keys = await webPushGenerateKeys()
		return { WEB_PUSH_PUBLIC_KEY: keys.publicKey, WEB_PUSH_PRIVATE_KEY: keys.privateKey, WEB_PUSH_SUBJECT: subject, ...changes }
	}

	test('reads the generated keys, and gives null without any variable', async () => {
		const env = await environment()
		assert.deepEqual(webPushConfigFromEnv(env), { publicKey: env.WEB_PUSH_PUBLIC_KEY, privateKey: env.WEB_PUSH_PRIVATE_KEY, subject })
		assert.equal(webPushConfigFromEnv({ PATH: '/bin' }), null)
	})

	for (const [name, changes, message] of [
		['a missing variable', { WEB_PUSH_PRIVATE_KEY: undefined }, /falta WEB_PUSH_PRIVATE_KEY/],
		['an invalid private key', { WEB_PUSH_PRIVATE_KEY: 'super-secret' }, /clave privada/],
		['an invalid public key', { WEB_PUSH_PUBLIC_KEY: 'abc' }, /clave pública/],
		['an invalid subject', { WEB_PUSH_SUBJECT: 'push@example.com' }, /subject/],
	] as const) {
		test(`names ${name} without its value`, async () => {
			const env = await environment(changes)
			assert.throws(
				() => webPushConfigFromEnv(env),
				(error: Error) => error instanceof TypeError && message.test(error.message) && !error.message.includes('super-secret'),
			)
		})
	}
})
