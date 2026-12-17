import assert from 'node:assert/strict'
import test from 'node:test'

import type { ClarityHost } from '../src/clarity'

import { loadClarity } from '../src/clarity'

interface FakeScript {
	async: boolean
	src: string
}

function fakeHost(webdriver = false) {
	const scripts: FakeScript[] = []
	const host = {
		window: {} as ClarityHost['window'],
		document: {
			createElement: () => ({ async: false, src: '' }),
			head: { append: (script: FakeScript) => void scripts.push(script) },
		} as unknown as ClarityHost['document'],
		navigator: { webdriver },
	}
	return { host, scripts }
}

test('loadClarity denies storage before its script arrives and inserts the project tag once', () => {
	const { host, scripts } = fakeHost()

	const loaded = loadClarity('zupgpd1puh', host)
	const again = loadClarity('zupgpd1puh', host)

	assert.equal(loaded, true)
	assert.equal(again, false)
	assert.deepEqual(scripts, [{ async: true, src: 'https://www.clarity.ms/tag/zupgpd1puh' }])
	assert.deepEqual(host.window.clarity?.q, [['consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }]])
})

test('loadClarity does nothing in an automated browser', () => {
	const { host, scripts } = fakeHost(true)

	const loaded = loadClarity('zupgpd1puh', host)

	assert.equal(loaded, false)
	assert.deepEqual(scripts, [])
	assert.equal(host.window.clarity, undefined)
})
