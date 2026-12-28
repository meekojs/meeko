// The shell of the dashboard: which section a path belongs to.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { inSection, sectionGroups } from '../app/utils/sections'

const sections = sectionGroups.flatMap((group) => group.sections)

for (const { path, expected } of [
	{ path: '/', expected: ['overview'] },
	{ path: '/sources', expected: ['sources'] },
	{ path: '/sources/12/edit', expected: ['sources'] },
	{ path: '/errors/12', expected: ['monitoring'] },
	{ path: '/performance', expected: ['performance'] },
	{ path: '/sources-old', expected: [] },
]) {
	test(`${path} marks ${expected.join() || 'no section'} as current`, () => {
		assert.deepEqual(
			sections.filter((section) => inSection(path, section)).map((section) => section.key),
			expected,
		)
	})
}
