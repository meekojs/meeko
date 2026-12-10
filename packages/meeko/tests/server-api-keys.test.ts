import assert from 'node:assert/strict'
import test from 'node:test'

import type { Schema } from '../src/framework-server.ts'

import { apiClientFor, apiKeyAuth, createRequestContext, defineApiRoute, dispatchApiRoute, MemorySessionStore, parseApiKeys, SessionManager } from '../src/framework-server.ts'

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
