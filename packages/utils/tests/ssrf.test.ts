import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { isPublicAddress, publicUrlProblem } from '../src/server/ssrf'

describe('isPublicAddress', () => {
	const cases: readonly (readonly [string, boolean])[] = [
		// públicas
		['93.184.216.34', true],
		['8.8.8.8', true],
		['100.63.255.255', true],
		['100.128.0.1', true],
		['172.15.0.1', true],
		['172.32.0.1', true],
		['2606:4700:4700::1111', true],
		['2001:4860:4860::8888', true],
		['::ffff:8.8.8.8', true],
		['64:ff9b::808:808', true],
		['2002:808:808::1', true],
		// IPv4 no públicas
		['0.0.0.0', false],
		['10.1.2.3', false],
		['100.64.0.1', false],
		['100.127.255.255', false],
		['127.0.0.1', false],
		['169.254.169.254', false],
		['172.16.0.1', false],
		['172.31.255.255', false],
		['192.0.0.1', false],
		['192.0.2.1', false],
		['192.168.1.1', false],
		['198.18.0.1', false],
		['198.51.100.1', false],
		['203.0.113.1', false],
		['224.0.0.1', false],
		['240.0.0.1', false],
		['255.255.255.255', false],
		// IPv6 no públicas
		['::', false],
		['::1', false],
		['fc00::1', false],
		['fd12:3456::1', false],
		['fe80::1', false],
		['fe80::1%eth0', false],
		['fec0::1', false],
		['ff02::1', false],
		['2001:db8::1', false],
		['2001::1', false],
		['3fff::1', false],
		['64:ff9b::7f00:1', false],
		['2002:7f00:1::1', false],
		// IPv4 mapeada en IPv6
		['::ffff:127.0.0.1', false],
		['::ffff:7f00:1', false],
		['::ffff:169.254.169.254', false],
		['::ffff:10.0.0.1', false],
		// no son IP
		['', false],
		['example.com', false],
		['256.1.1.1', false],
		['1.2.3', false],
		['0x7f.1', false],
	]

	for (const [ip, expected] of cases) {
		test(`${ip || '(vacío)'} -> ${expected}`, () => {
			assert.equal(isPublicAddress(ip), expected)
		})
	}
})

describe('publicUrlProblem', () => {
	const publicHost = async () => ['93.184.216.34']
	const failIfCalled = async (): Promise<string[]> => {
		throw new Error('lookup should not be called')
	}

	test('accepts an https URL that resolves to public addresses', async () => {
		assert.equal(await publicUrlProblem('https://example.com/hook?x=1', { lookup: publicHost }), null)
	})

	test('passes the bare hostname to lookup', async () => {
		const hosts: string[] = []
		await publicUrlProblem('https://Example.com:8443/a', {
			lookup: async (host) => {
				hosts.push(host)
				return ['93.184.216.34']
			},
		})
		assert.deepEqual(hosts, ['example.com'])
	})

	test('rejects when any resolved address is not public', async () => {
		const problem = await publicUrlProblem('https://example.com', { lookup: async () => ['93.184.216.34', '10.0.0.5'] })
		assert.match(problem ?? '', /no es pública/)
	})

	test('rejects an empty resolution and a failing lookup', async () => {
		assert.ok(await publicUrlProblem('https://example.com', { lookup: async () => [] }))
		assert.ok(
			await publicUrlProblem('https://example.com', {
				lookup: async () => {
					throw new Error('ENOTFOUND')
				},
			}),
		)
	})

	for (const [name, url] of [
		['an invalid URL', 'not a url'],
		['http by default', 'http://example.com'],
		['another protocol', 'ftp://example.com'],
		['file URLs', 'file:///etc/passwd'],
		['a username', 'https://user@example.com'],
		['a password', 'https://user:pass@example.com'],
		['a loopback literal', 'https://127.0.0.1/'],
		['the cloud metadata literal', 'https://169.254.169.254/latest/meta-data'],
		['an IPv6 loopback literal', 'https://[::1]/'],
		['a mapped IPv6 literal', 'https://[::ffff:7f00:1]/'],
		['an integer-encoded loopback', 'https://2130706433/'],
		['a hexadecimal loopback', 'https://0x7f.0.0.1/'],
	] as const) {
		test(`rejects ${name} without resolving`, async () => {
			assert.ok(await publicUrlProblem(url, { lookup: failIfCalled }))
		})
	}

	test('accepts a public IP literal without resolving', async () => {
		assert.equal(await publicUrlProblem('https://[2606:4700:4700::1111]/', { lookup: failIfCalled }), null)
	})

	test('allows http only when the protocols option says so', async () => {
		assert.equal(await publicUrlProblem('http://example.com', { lookup: publicHost, protocols: ['http:', 'https:'] }), null)
	})
})
