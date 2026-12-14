// The shell of the dashboard: which section a path belongs to, and the state of the sidebar in a request.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { inSection, sectionGroups } from '../app/utils/sections'
import { sidebarCollapsed, sidebarCookie } from '../app/utils/sidebar'

const sections = sectionGroups.flatMap((group) => group.sections)

for (const { path, expected } of [
	{ path: '/', expected: ['overview'] },
	{ path: '/sources', expected: ['sources'] },
	{ path: '/sources/12/edit', expected: ['sources'] },
	{ path: '/performance', expected: ['monitoring'] },
	{ path: '/sources-old', expected: [] },
]) {
	test(`${path} marks ${expected.join() || 'no section'} as current`, () => {
		assert.deepEqual(
			sections.filter((section) => inSection(path, section)).map((section) => section.key),
			expected,
		)
	})
}

for (const { title, cookie, expected } of [
	{ title: 'without cookies', cookie: null, expected: false },
	{ title: 'with the sidebar unfolded', cookie: `${sidebarCookie}=expanded`, expected: false },
	{ title: 'with the sidebar folded, among other cookies', cookie: `a=1; ${sidebarCookie}=collapsed; b=2`, expected: true },
	{ title: 'with another cookie that ends the same', cookie: `x-${sidebarCookie}=collapsed`, expected: false },
]) {
	test(`a request ${title} is ${expected ? '' : 'not '}collapsed`, () => {
		assert.equal(sidebarCollapsed(cookie), expected)
	})
}
