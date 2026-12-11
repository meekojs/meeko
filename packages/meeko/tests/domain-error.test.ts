import assert from 'node:assert/strict'
import test from 'node:test'

import { ApiError, DomainError, errorResponse } from '../src/framework-server.ts'

class EmailTakenError extends DomainError {
	constructor() {
		super('EMAIL_TAKEN', 409, 'Ese correo ya tiene una cuenta.', 'email')
	}
}

const cases: ReadonlyArray<[string, DomainError, string]> = [
	['a field', new EmailTakenError(), 'email'],
	['the whole form when it has no field', new DomainError('LOCKED', 423, 'La cuenta está bloqueada.'), ''],
]

for (const [name, error, path] of cases) {
	test(`DomainError sends its message to the client as an issue of ${name}`, async () => {
		assert.ok(error instanceof ApiError)
		const response = errorResponse(error, 'req-1')
		assert.equal(response.status, error.status)
		const body = (await response.json()) as { code: string; issues: unknown }
		assert.equal(body.code, error.code)
		assert.deepEqual(body.issues, [{ path, message: error.message }])
	})
}

test('DomainError with a server status sends no issues', async () => {
	const response = errorResponse(new DomainError('BROKEN', 500, 'detalle interno'), 'req-2')
	assert.equal(((await response.json()) as { issues?: unknown }).issues, undefined)
})
