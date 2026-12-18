import assert from 'node:assert/strict'
import test from 'node:test'

import type { ClarityHost } from '../src/clarity'

import { clarityEvent, consentCookie, loadClarity, readConsent, setClarityConsent } from '../src/clarity'

interface FakeScript {
	async: boolean
	src: string
}

function fakeHost({ webdriver = false, cookie = '', hostname = 'ui.meekojs.com' } = {}) {
	const scripts: FakeScript[] = []
	const host = {
		window: {} as ClarityHost['window'],
		document: {
			cookie,
			documentElement: { lang: 'es' },
			createElement: () => ({ async: false, src: '' }),
			head: { append: (script: FakeScript) => void scripts.push(script) },
		} as unknown as ClarityHost['document'],
		navigator: { webdriver },
		location: { hostname, protocol: 'https:' },
	}
	return { host, scripts }
}

const denied = { ad_Storage: 'denied', analytics_Storage: 'denied' }
const granted = { ad_Storage: 'denied', analytics_Storage: 'granted' }

test('loadClarity sends the stored decision and its tags before its script arrives and inserts the project tag once', async (t) => {
	for (const [cookie, consent, tag] of [
		['', denied, 'pending'],
		['meeko_consent=denied', denied, 'denied'],
		['theme=dark; meeko_consent=granted', granted, 'granted'],
	] as const) {
		await t.test(cookie || 'no decision', () => {
			const { host, scripts } = fakeHost({ cookie })

			const loaded = loadClarity('zupgpd1puh', host)
			const again = loadClarity('zupgpd1puh', host)

			assert.equal(loaded, true)
			assert.equal(again, false)
			assert.deepEqual(scripts, [{ async: true, src: 'https://www.clarity.ms/tag/zupgpd1puh' }])
			assert.deepEqual(host.window.clarity?.q, [
				['consentv2', consent],
				['set', 'locale', 'es'],
				['set', 'consent', tag],
			])
		})
	}
})

test('loadClarity does nothing in an automated browser or outside meekojs.com', async (t) => {
	for (const [name, options] of [
		['automated browser', { webdriver: true }],
		['local network address', { hostname: '192.168.68.107' }],
		['localhost', { hostname: 'localhost' }],
		['look-alike domain', { hostname: 'notmeekojs.com' }],
	] as const) {
		await t.test(name, () => {
			const { host, scripts } = fakeHost(options)

			const loaded = loadClarity('zupgpd1puh', host)

			assert.equal(loaded, false)
			assert.deepEqual(scripts, [])
			assert.equal(host.window.clarity, undefined)
		})
	}
})

test('readConsent ignores other cookies and unknown values', async (t) => {
	for (const [cookies, expected] of [
		['', undefined],
		['xmeeko_consent=granted; meeko_consent=maybe', undefined],
		['a=1; meeko_consent=denied', 'denied'],
	] as const) {
		await t.test(cookies || 'empty', () => assert.equal(readConsent(cookies), expected))
	}
})

test('consentCookie shares the decision across meekojs.com and keeps it on any other host', async (t) => {
	const base = 'meeko_consent=granted; Path=/; Max-Age=15552000; SameSite=Lax'
	for (const [hostname, protocol, expected] of [
		['meekojs.com', 'https:', `${base}; Domain=meekojs.com; Secure`],
		['i18n.meekojs.com', 'https:', `${base}; Domain=meekojs.com; Secure`],
		['notmeekojs.com', 'https:', `${base}; Secure`],
		['localhost', 'http:', base],
	] as const) {
		await t.test(hostname, () => assert.equal(consentCookie('granted', { hostname, protocol }), expected))
	}
})

test('setClarityConsent stores the decision and sends it to Clarity', () => {
	const { host } = fakeHost()
	loadClarity('zupgpd1puh', host)

	setClarityConsent('granted', host)

	assert.match(host.document.cookie, /^meeko_consent=granted; /)
	assert.deepEqual(host.window.clarity?.q?.slice(-2), [
		['consentv2', granted],
		['set', 'consent', 'granted'],
	])
})

test('clarityEvent reaches Clarity only where it is loaded', () => {
	const { host } = fakeHost()
	loadClarity('zupgpd1puh', host)

	clarityEvent('docs_search_empty', host.window)
	clarityEvent('docs_search', {})
	clarityEvent('docs_search', undefined)

	assert.deepEqual(host.window.clarity?.q?.at(-1), ['event', 'docs_search_empty'])
})
