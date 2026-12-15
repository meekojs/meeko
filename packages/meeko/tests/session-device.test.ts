import assert from 'node:assert/strict'
import test from 'node:test'

import { sessionDeviceLabel } from '../src/shared/session-device.ts'

const webkit = 'AppleWebKit/537.36 (KHTML, like Gecko)'
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'

for (const [userAgent, expected] of [
	[`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${webkit} Chrome/143.0.0.0 Safari/537.36`, { browser: 'Chrome', system: 'Windows' }],
	[`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${webkit} Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0`, { browser: 'Edge', system: 'Windows' }],
	[`Mozilla/5.0 (X11; Linux x86_64) ${webkit} Chrome/143.0.0.0 Safari/537.36 OPR/124.0.0.0`, { browser: 'Opera', system: 'Linux' }],
	[`Mozilla/5.0 (Linux; Android 10; K) ${webkit} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`, { browser: 'Samsung Internet', system: 'Android' }],
	[`Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${webkit} Chrome/143.0.0.0 Safari/537.36`, { browser: 'Chrome', system: 'ChromeOS' }],
	['Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0', { browser: 'Firefox', system: 'macOS' }],
	['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', { browser: 'Safari', system: 'macOS' }],
	[`${iphone} Version/26.0 Mobile/15E148 Safari/604.1`, { browser: 'Safari', system: 'iOS' }],
	[`${iphone} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`, { browser: 'Chrome', system: 'iOS' }],
	['curl/8.14.1', {}],
	['', {}],
	[undefined, {}],
] as const) {
	test(`sessionDeviceLabel reads ${JSON.stringify(expected)} from ${userAgent === undefined ? 'no User-Agent' : `"${userAgent.slice(0, 120)}"`}`, () => {
		assert.deepEqual(sessionDeviceLabel(userAgent), expected)
	})
}
