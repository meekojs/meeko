import { describe, expect, test } from 'bun:test'
import { resolve } from 'node:path'

import { siteFile } from '../src/site-file'

const root = resolve('site')

describe('siteFile', () => {
	test.each(['app/pages/index.meeko', 'shared/utils/orders.ts', 'app/pages/orders/[id].meeko'])('gives %s', (path) => {
		expect(siteFile(root, path)).toBe(resolve(root, path))
	})

	test.each(['.env', '../.env', 'app/../.env', 'app/../../other/app/page.ts', 'app/secret.json', 'server/api/users.ts', 'meeko.config.ts', resolve('other', 'app', 'page.ts')])('refuses %s', (path) => {
		expect(() => siteFile(root, path)).toThrow('Only the code')
	})
})
