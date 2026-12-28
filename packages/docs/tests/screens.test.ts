import { describe, expect, test } from 'bun:test'

import { screenMatcher } from '../src/screens'

describe('screenMatcher', () => {
	test.each([
		['/demo/access', true],
		['/en/demo/access/register', true],
		['/demo', true],
		['/demos/access', false],
		['/screens/access', false],
		['/en/components/demo', false],
	])('%s is a screen: %p', (path, expected) => {
		expect(screenMatcher('demo')(path)).toBe(expected)
	})
})
