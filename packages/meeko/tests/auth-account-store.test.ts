import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { inspect } from 'node:util'

import type { AccountStore, SqlAccountDriver, SqlAccountRow } from '../src/auth.ts'

import { MemoryAccountStore, publicAccount, SqlAccountStore } from '../src/auth.ts'
import { createSqlDrivers } from '../src/framework-server.ts'
import { emulatedPostgres } from './helpers/sql-emulation.ts'

const start = Date.UTC(2026, 11, 18)
const hash = 'scrypt$32768$8$1$c2FsdA$aGFzaA'

interface Harness {
	readonly store: AccountStore
	/** Moves the store's clock. */
	readonly advance: (ms: number) => void
}

/** The same contract, run against every store. */
const stores: Record<string, () => Harness> = {
	MemoryAccountStore: () => {
		let now = start
		return { store: new MemoryAccountStore({ now: () => now }), advance: (ms) => void (now += ms) }
	},
	SqlAccountStore: () => {
		let now = start
		return { store: new SqlAccountStore(createSqlDrivers({ query: emulatedPostgres().query }).accounts, { now: () => now }), advance: (ms) => void (now += ms) }
	},
}

async function created(store: AccountStore, email = 'ada@example.com', extra = {}) {
	const account = await store.create({ email, passwordHash: hash, extra })
	assert.notEqual(account, 'email-taken')
	return account as Exclude<typeof account, 'email-taken'>
}

for (const [name, harness] of Object.entries(stores)) {
	describe(`${name} conformance`, () => {
		test('create stores the normalized email, the defaults and an opaque random id', async () => {
			const { store } = harness()
			const ada = await store.create({ email: '  Ada@Example.COM ', passwordHash: hash, extra: { name: 'Ada' } })
			const grace = await created(store, 'grace@example.com')
			assert.deepEqual(ada, {
				id: (ada as { id: string }).id,
				email: 'ada@example.com',
				passwordHash: hash,
				emailVerifiedAt: null,
				disabledAt: null,
				createdAt: start,
				updatedAt: start,
				extra: { name: 'Ada' },
				totpSecret: null,
				totpEnabledAt: null,
				totpLastUsedStep: null,
				recoveryCodeDigests: [],
			})
			assert.match((ada as { id: string }).id, /^[\w-]{22}$/)
			assert.notEqual((ada as { id: string }).id, grace.id)
		})

		test('the same email in other case, width or spacing finds the account and cannot sign up again', async () => {
			const { store } = harness()
			const ada = await created(store)
			for (const variant of ['ADA@example.com', ' ada@EXAMPLE.com\t', 'ａｄａ@example.com']) {
				assert.equal((await store.findByEmail(variant))?.id, ada.id, variant)
				assert.equal(await store.create({ email: variant }), 'email-taken', variant)
			}
			assert.deepEqual(await store.findById(ada.id), ada)
		})

		test('of two sign-ups with the same email at once, one wins', async () => {
			const { store } = harness()
			const results = await Promise.all([store.create({ email: 'ada@example.com' }), store.create({ email: 'ADA@example.com' })])
			assert.equal(results.filter((result) => result === 'email-taken').length, 1)
		})

		test('an imported id is kept and a repeated one rejects', async () => {
			const { store } = harness()
			const imported = await store.create({ email: 'ada@example.com', id: '0b7e7f9a-5c1d-4a43-9d3e-2f1c8b6a4e10' })
			assert.equal((imported as { id: string }).id, '0b7e7f9a-5c1d-4a43-9d3e-2f1c8b6a4e10')
			await assert.rejects(store.create({ email: 'grace@example.com', id: '0b7e7f9a-5c1d-4a43-9d3e-2f1c8b6a4e10' }))
			assert.equal(await store.findByEmail('grace@example.com'), undefined)
			// A random id is base64url, so it can start with either symbol.
			for (const id of ['-Zx0', '_Zx0']) assert.equal(((await store.create({ email: `${id}@example.com`, id })) as { id: string }).id, id)
		})

		test('update changes only the given fields, clears with null and always moves updatedAt forward', async () => {
			const { store, advance } = harness()
			const ada = await created(store, 'ada@example.com', { name: 'Ada' })
			const verified = await store.update(ada.id, { emailVerifiedAt: start, totpSecret: 'v1.ciphertext', totpEnabledAt: start, totpLastUsedStep: 59_276_533, recoveryCodeDigests: ['d1', 'd2'] })
			assert.deepEqual(verified, { ...ada, emailVerifiedAt: start, totpSecret: 'v1.ciphertext', totpEnabledAt: start, totpLastUsedStep: 59_276_533, recoveryCodeDigests: ['d1', 'd2'], updatedAt: start + 1 })
			// The clock did not move, yet a second change gets a later updatedAt.
			const again = await store.update(ada.id, {})
			assert.equal(again?.updatedAt, start + 2)
			advance(1000)
			const cleared = await store.update(ada.id, { passwordHash: null, totpSecret: null, recoveryCodeDigests: [], extra: { name: 'Ada L.' }, disabledAt: start + 1000 })
			assert.deepEqual(cleared, { ...verified, passwordHash: null, totpSecret: null, recoveryCodeDigests: [], extra: { name: 'Ada L.' }, disabledAt: start + 1000, updatedAt: start + 1000 })
			assert.deepEqual(await store.findById(ada.id), cleared)
			assert.equal(await store.update('missing', { disabledAt: start }), undefined)
		})

		test('with expectedUpdatedAt, a stale update changes nothing and of two at once only one wins', async () => {
			const { store } = harness()
			const ada = await created(store)
			const results = await Promise.all([1, 2, 3].map((step) => store.update(ada.id, { totpLastUsedStep: step }, { expectedUpdatedAt: ada.updatedAt })))
			const winners = results.filter((result) => result !== undefined)
			assert.equal(winners.length, 1)
			assert.equal(await store.update(ada.id, { disabledAt: start }, { expectedUpdatedAt: ada.updatedAt }), undefined)
			assert.deepEqual(await store.findById(ada.id), winners[0])
		})

		test('delete removes the account once and frees its email', async () => {
			const { store } = harness()
			const ada = await created(store)
			assert.deepEqual([await store.delete(ada.id), await store.delete(ada.id)], [true, false])
			assert.equal(await store.findById(ada.id), undefined)
			assert.equal(await store.findByEmail('ada@example.com'), undefined)
			assert.notEqual(await store.create({ email: 'ada@example.com' }), 'email-taken')
		})

		test('invalid input is refused without echoing it, and malformed lookups find nothing', async () => {
			const { store } = harness()
			const ada = await created(store)
			const secret = 'hunter2-secret-value'
			for (const [input, error] of [
				[{ email: `${secret}-no-at-sign` }, TypeError],
				[{ email: `${'a'.repeat(250)}@example.com` }, TypeError],
				[{ email: 'ada@example.com\ud800' }, TypeError],
				[{ email: 'b@example.com', passwordHash: '' }, TypeError],
				[{ email: 'b@example.com', id: `../${secret}` }, TypeError],
				[{ email: 'b@example.com', extra: { when: new Date() } }, TypeError],
				[{ email: 'b@example.com', extra: { blob: 'x'.repeat(4097) } }, RangeError],
			] as const) {
				await assert.rejects(store.create(input as never), (thrown: Error) => thrown instanceof error && !thrown.message.includes(secret))
			}
			for (const patch of [{ email: 'grace@example.com' }, { [secret]: 1 }, { disabledAt: -1 }, { totpLastUsedStep: 1.5 }, { recoveryCodeDigests: [secret, 'with space'] }, { passwordHash: 42 }]) {
				await assert.rejects(store.update(ada.id, patch as never), (thrown: Error) => thrown instanceof TypeError && !thrown.message.includes(secret))
			}
			await assert.rejects(store.update(ada.id, {}, { expectedUpdatedAt: Number.NaN }), TypeError)
			for (const email of ['', 'no-at-sign', 'x'.repeat(5000), 42]) assert.equal(await store.findByEmail(email as never), undefined)
			for (const id of ['', 'has space', '../etc', 'x'.repeat(200), 42]) {
				assert.equal(await store.findById(id as never), undefined)
				assert.equal(await store.update(id as never, {}), undefined)
				assert.equal(await store.delete(id as never), false)
			}
		})

		test('the secrets never reach JSON, the console or the public view', async () => {
			const { store } = harness()
			const ada = await created(store)
			const full = (await store.update(ada.id, { totpSecret: 'totp-secret-ciphertext', recoveryCodeDigests: ['recovery-digest'] }))!
			const expected = { id: ada.id, email: 'ada@example.com', emailVerifiedAt: null, disabledAt: null, createdAt: start, updatedAt: full.updatedAt, extra: {}, totpEnabledAt: null }
			assert.deepEqual(publicAccount(full), expected)
			assert.deepEqual(JSON.parse(JSON.stringify({ account: full })), { account: expected })
			for (const text of [JSON.stringify(full), inspect(full), inspect({ nested: full })]) {
				for (const secret of [hash, 'totp-secret-ciphertext', 'recovery-digest']) assert.ok(!text.includes(secret), text)
			}
			assert.ok(Object.isFrozen(full))
		})
	})
}

test('only the SQL store is persistent', () => {
	assert.equal(new MemoryAccountStore().persistent, false)
	assert.equal(new SqlAccountStore(createSqlDrivers({ query: emulatedPostgres().query }).accounts).persistent, true)
})

test('SqlAccountStore needs every operation of its driver', () => {
	const { accounts } = createSqlDrivers({ query: emulatedPostgres().query })
	assert.throws(() => new SqlAccountStore({ ...accounts, update: undefined } as never), /update/)
})

describe('a row that is not what the schema promises fails closed, without its content', () => {
	const row: SqlAccountRow = { id: 'acc_1', email: 'ada@example.com', passwordHash: hash, emailVerifiedAt: null, disabledAt: null, createdAt: '1', updatedAt: '1', extraJson: '{}', totpSecret: null, totpEnabledAt: null, totpLastUsedStep: null, recoveryCodesJson: null }
	const storeReturning = (returned: Partial<SqlAccountRow>) => {
		const read = async () => ({ ...row, ...returned }) as SqlAccountRow
		const driver: SqlAccountDriver = { insert: read, findById: read, findByEmail: read, update: read, delete: async () => true }
		return new SqlAccountStore(driver)
	}

	test('a sound row reads back', async () => {
		assert.equal((await storeReturning({}).findById('acc_1'))?.createdAt, 1)
	})

	for (const [label, returned] of [
		['extra that is not a JSON object', { extraJson: '["leaked"]' }],
		['extra that does not parse', { extraJson: 'leaked{' }],
		['an email that is not normalized', { email: 'Leaked@example.com' }],
		['another account than the one asked for', { id: 'acc_leaked' }],
		['a date that is not an integer', { createdAt: 'leaked' }],
		['a negative date', { updatedAt: -1 }],
		['recovery codes that are not a list of texts', { recoveryCodesJson: '[1]' }],
		['a hash that is not text', { passwordHash: 42 as never }],
	] as const) {
		test(label, async () => {
			await assert.rejects(storeReturning(returned).findById('acc_1'), (error: Error) => error.message === 'Corrupt account record')
		})
	}

	test('a row altered in the table', async () => {
		const db = emulatedPostgres()
		const store = new SqlAccountStore(createSqlDrivers({ query: db.query }).accounts)
		const ada = await created(store)
		db.database.prepare('UPDATE meeko_accounts SET extra_json = ?').run('not json')
		await assert.rejects(store.findById(ada.id), /Corrupt account record/)
		await assert.rejects(store.findByEmail('ada@example.com'), /Corrupt account record/)
	})
})
