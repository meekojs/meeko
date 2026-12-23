import assert from 'node:assert/strict'
import test from 'node:test'

import { baselineSkipReason, forceBaselinesVariable, isWsl } from './helpers/visual-environment.ts'

const cases: [name: string, environment: NonNullable<Parameters<typeof baselineSkipReason>[0]>, expected: false | RegExp][] = [
	['Linux outside WSL compares', { platform: 'linux', wsl: false }, false],
	['Windows is skipped', { platform: 'win32', wsl: false }, /Linux Chromium \(this is win32\)/],
	['WSL is skipped', { platform: 'linux', wsl: true }, /not of WSL/],
	['the override compares in WSL', { platform: 'linux', wsl: true, env: { [forceBaselinesVariable]: '1' } }, false],
	['the override compares on Windows', { platform: 'win32', wsl: false, env: { [forceBaselinesVariable]: '1' } }, false],
]

for (const [name, environment, expected] of cases) {
	test(`baselines: ${name}`, () => {
		const reason = baselineSkipReason({ env: {}, ...environment })
		if (expected === false) assert.equal(reason, false)
		else {
			assert.ok(typeof reason === 'string', 'the baselines are skipped')
			assert.match(reason, expected)
		}
	})
}

test('WSL is detected by its variables or by the kernel version', () => {
	assert.equal(isWsl({ WSL_DISTRO_NAME: 'Ubuntu' }), true)
	assert.equal(
		isWsl({}, () => 'Linux version 6.6.0-microsoft-standard-WSL2'),
		true,
	)
	assert.equal(
		isWsl({}, () => 'Linux version 6.8.0-azure'),
		false,
	)
	assert.equal(
		isWsl({}, () => {
			throw new Error('no /proc')
		}),
		false,
	)
})
