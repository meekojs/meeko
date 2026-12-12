import assert from 'node:assert/strict'
import test from 'node:test'

import type { Schema } from '../src/framework-server.ts'

import { apiClientFor, apiKeyAuth, createApiKey, createRequestContext, defineApiRoute, dispatchApiRoute, MemoryApiKeyStore, MemorySessionStore, parseApiKeys, SessionManager, verifyApiKey } from '../src/framework-server.ts'

const acmeKey = `acme_${'a'.repeat(32)}`
const globexKey = `globex_${'b'.repeat(32)}`
const clients = parseApiKeys(`acme:${acmeKey}, globex:${globexKey}`, 'PARTNER_API_KEYS')

test('parseApiKeys reads the clients of a name:key list', () => {
	assert.deepEqual(
		clients.map((client) => client.name),
		['acme', 'globex'],
	)
	// The key never travels with the client, so logging it does not leak the key.
	assert.doesNotMatch(JSON.stringify(clients), /aaaa/)
})

test('parseApiKeys rejects a malformed list without naming the key', () => {
	const secret = 'c'.repeat(40)
	const cases: [string, RegExp][] = [
		['', /vacía/],
		[`acme:${secret},`, /entrada 2 está vacía/],
		[`acme${secret}`, /nombre:clave/],
		[`:${secret}`, /nombre de cliente/],
		[`ac me:${secret}`, /nombre de cliente/],
		['acme:short-key', /al menos 32/],
		[`acme:${secret} ${secret}`, /visibles/],
		[`acme:${secret},acme:${'d'.repeat(40)}`, /«acme» aparece dos veces/],
		[`acme:${secret},globex:${secret}`, /«globex» usa la misma clave que «acme»/],
	]
	for (const [value, message] of cases) {
		assert.throws(
			() => parseApiKeys(value, 'PARTNER_API_KEYS'),
			(error: Error) => message.test(error.message) && error.message.includes('PARTNER_API_KEYS') && !error.message.includes(secret),
			value,
		)
	}
})

test('apiClientFor finds the client of X-API-Key or Authorization: Bearer', async () => {
	const cases: [HeadersInit, string | null][] = [
		[{ 'x-api-key': acmeKey }, 'acme'],
		[{ authorization: `Bearer ${globexKey}` }, 'globex'],
		[{ authorization: `bearer  ${acmeKey}` }, 'acme'],
		[{ 'x-api-key': `${acmeKey}x` }, null],
		[{ authorization: `Basic ${acmeKey}` }, null],
		[{}, null],
	]
	for (const [headers, client] of cases) assert.equal(await apiClientFor(new Request('http://localhost/', { headers }), clients), client, JSON.stringify(headers))
	assert.equal(await apiClientFor(new Headers({ 'x-partner-key': globexKey }), clients, { header: 'x-partner-key' }), 'globex')
	// With its own header, the default ones are not read.
	assert.equal(await apiClientFor(new Headers({ 'x-api-key': globexKey }), clients, { header: 'x-partner-key' }), null)
})

test('apiKeyAuth lets a known client through with its name as the subject, and answers 401 otherwise', async () => {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const body: Schema<{ amount: number }> = { '~standard': { version: 1, validate: (value) => (typeof (value as { amount?: unknown } | null)?.amount === 'number' ? { value: value as { amount: number } } : { issues: [{ message: 'amount' }] }) } }
	const text: Schema<string> = { '~standard': { version: 1, validate: (value) => (typeof value === 'string' ? { value } : { issues: [{ message: 'text' }] }) } }
	const route = defineApiRoute({
		origin: 'none',
		body,
		response: text,
		authorize: apiKeyAuth(clients),
		handler: ({ body, context }) => {
			const client: string = context.auth.subject.client
			return `${client}:${body.amount}`
		},
	})
	const send = async (headers: Record<string, string>, payload = '{"amount":5}') => {
		const request = new Request('http://localhost/api/payments', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: payload })
		const response = await dispatchApiRoute(route, createRequestContext(request, {}, await sessions.load(request)), sessions)
		return [response.status, await response.json()]
	}

	assert.deepEqual(await send({ 'x-api-key': acmeKey }), [200, 'acme:5'])
	// Without a valid key, the 401 comes before the body is read.
	for (const headers of [{}, { 'x-api-key': 'wrong' }]) {
		const [status, error] = await send(headers, '{}')
		assert.equal(status, 401)
		assert.equal((error as { code: string }).code, 'UNAUTHENTICATED')
	}
})

test('createApiKey stores only the digest of a prefixed key, which verifyApiKey finds', async () => {
	const store = new MemoryApiKeyStore()
	const { key, record } = await createApiKey(store, { client: 'acme', prefix: 'shop', permissions: ['orders:write'] })

	assert.match(key, /^shop_[\w-]{43}$/)
	assert.ok(!JSON.stringify(await store.list()).includes(key.slice('shop_'.length)))
	const found = await verifyApiKey(new Headers({ authorization: `Bearer ${key}` }), store)
	assert.equal(found?.id, record.id)
})

test('createApiKey rejects names that are not safe to store or show', async () => {
	const store = new MemoryApiKeyStore()
	const cases = [
		{ client: '' },
		{ client: 'ac me' },
		{ client: 'acme', prefix: 'Shop' },
		{ client: 'acme', permissions: ['orders write'] },
		{ client: 'acme', expiresAt: Date.now() - 1 },
	]
	for (const options of cases) await assert.rejects(createApiKey(store, options), TypeError, JSON.stringify(options))
	assert.deepEqual(await store.list(), [])
})

test('verifyApiKey refuses a missing, unknown, revoked or expired key', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
	const store = new MemoryApiKeyStore()
	const revoked = await createApiKey(store, { client: 'acme' })
	const expired = await createApiKey(store, { client: 'acme', expiresAt: 1_000_500 })
	assert.equal(await store.revoke(revoked.record.id), true)
	assert.equal(await store.revoke(revoked.record.id), false)
	t.mock.timers.tick(500)

	for (const key of ['', 'mk_short', `mk_${'a'.repeat(43)}`, revoked.key, expired.key]) assert.equal(await verifyApiKey(new Headers({ 'x-api-key': key }), store), null, key)
})

test('verifyApiKey refuses the record of another key that a careless store returns', async () => {
	const store = new MemoryApiKeyStore()
	const { record } = await createApiKey(store, { client: 'acme' })
	store.find = () => Promise.resolve(record)

	assert.equal(await verifyApiKey(new Headers({ 'x-api-key': `mk_${'a'.repeat(43)}` }), store), null)
})

test('verifyApiKey writes lastUsedAt at most once a minute', async (t) => {
	t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
	const store = new MemoryApiKeyStore()
	const headers = new Headers({ 'x-api-key': (await createApiKey(store, { client: 'acme' })).key })
	const lastUsed = async () => {
		await verifyApiKey(headers, store)
		return (await store.list('acme'))[0]!.lastUsedAt
	}

	assert.equal(await lastUsed(), 1_000_000)
	t.mock.timers.tick(59_999)
	assert.equal(await lastUsed(), 1_000_000)
	t.mock.timers.tick(1)
	assert.equal(await lastUsed(), 1_060_000)
})

test('apiKeyAuth with a store demands every permission', async () => {
	const store = new MemoryApiKeyStore()
	const { key, record } = await createApiKey(store, { client: 'acme', permissions: ['orders:read', 'orders:write'] })
	const authorize = (permissions: string[], value = key) => apiKeyAuth(store, { permissions })(createRequestContext(new Request('http://localhost/', { headers: { 'x-api-key': value } }), {}, undefined as never))

	assert.deepEqual(await authorize(['orders:write']), { subject: { client: 'acme', keyId: record.id, permissions: ['orders:read', 'orders:write'] } })
	await assert.rejects(authorize(['orders:write', 'orders:delete']), { code: 'FORBIDDEN', status: 403 })
	await assert.rejects(authorize([], 'x'.repeat(40)), { code: 'UNAUTHENTICATED', status: 401 })
	assert.throws(() => apiKeyAuth(clients, { permissions: ['orders:read'] } as object), /ApiKeyStore/)
})
