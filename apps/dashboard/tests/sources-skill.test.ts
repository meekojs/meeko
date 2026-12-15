// The files of the agent skill in the lists of the dashboard: they are no page of any web, so the counts leave
// them out, but their drafts wait for review like any other. No database: the rows are built by hand.
import assert from 'node:assert/strict'
import test from 'node:test'

import type { SourceRow } from '../shared/schemas/dashboard'

import { kinds } from '../app/utils/labels'
import { summarize } from '../server/dashboard/reads'

const row = (id: number, kind: SourceRow['kind']): SourceRow => ({
	id,
	site: 'site',
	locale: 'es',
	path: `/${id}`,
	kind,
	title: `Source ${id}`,
	file: null,
	origin: 'repository',
	baseHash: null,
	importedAt: '2026-12-14T00:00:00.000Z',
	removedAt: null,
	publishedRevisionId: null,
	state: null,
	importStale: false,
	added: 0,
	removed: 0,
	agentDraft: kind === 'skill',
	agentDraftSince: kind === 'skill' ? '2026-12-10T10:00:00.000Z' : null,
	agentDraftOverdue: false,
	agentDraftStale: false,
})

test('the counts of a web leave out the files of the agent skill', () => {
	const [site] = summarize([row(1, 'guide'), row(2, 'skill'), row(3, 'skill')])
	assert.deepEqual([site!.total, site!.kinds.guide, site!.removed], [1, 1, 0])
})

test('the filter by kind of the sources offers the agent skill', () => {
	assert.ok(kinds.includes('skill'))
})
