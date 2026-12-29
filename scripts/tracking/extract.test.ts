import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { normalizeIssues, parseLog, parsePullRequestVersions, parseRoadmap, resolveRoadmap } from './extract.ts'

test('parses commits oldest first with kind, scope, stats and version', () => {
	const log = ['@bbbbbbbb|200|sin formato | con barra', ' 1 file changed, 3 deletions(-)', '', '@aaaaaaaa|100|feat(ui)!: añade UITabs', ' 2 files changed, 10 insertions(+), 4 deletions(-)'].join('\n')

	const commits = parseLog(log, new Map([['aaaaaaaa', 'v1.0.0']]))

	assert.deepEqual(commits, [
		{ a: 10, d: 4, h: 'aaaaaaaa', k: 'feat', m: 'añade UITabs', s: 'ui', t: 100, v: 'v1.0.0' },
		{ a: 0, d: 3, h: 'bbbbbbbb', k: 'otro', m: 'sin formato | con barra', s: '', t: 200, v: '' },
	])
})

const labels = (...names: string[]) => names.map((name) => ({ name }))
const issue = (number: number, fields: Record<string, unknown> = {}) => ({ closedByPullRequestsReferences: [], createdAt: '2026-12-07T10:00:00Z', labels: [], number, state: 'OPEN', title: `Incidencia ${number}`, ...fields })

test('maps each merged PR to the first version that contains it, by its merge or squash subject', () => {
	const log = ['aaaaaaaa|Merge pull request #12 from meekojs/fix/a', 'bbbbbbbb|fix(ui): corrige el foco (#13)', 'cccccccc|Merge pull request #14 from meekojs/fix/c', 'dddddddd|chore: sin PR'].join('\n')

	const versions = parsePullRequestVersions(
		log,
		new Map([
			['aaaaaaaa', 'v1.1.0'],
			['bbbbbbbb', 'v1.2.0'],
			['dddddddd', 'v1.2.0'],
		]),
	)

	assert.deepEqual(
		[...versions],
		[
			[12, 'v1.1.0'],
			[13, 'v1.2.0'],
		],
	)
})

test('an issue is open, merged (closed, its PR in no version) or released (with the version of its PR)', () => {
	const issues = normalizeIssues(
		[
			issue(1, { labels: labels('bug', 'priority:high'), title: 'Abierta' }),
			issue(2, { closedByPullRequestsReferences: [{ number: 12 }], state: 'CLOSED' }),
			issue(3, { closedByPullRequestsReferences: [{ number: 99 }], state: 'CLOSED' }),
			issue(4, { closedByPullRequestsReferences: [{ number: 12 }] }),
			issue(5, { state: 'CLOSED', stateReason: 'NOT_PLANNED' }),
		],
		new Map([[12, 'v1.1.0']]),
	)

	assert.deepEqual(
		issues.map(({ number, p, stage, version, dropped, group }) => ({ dropped, group, number, p, stage, version })),
		[
			{ dropped: false, group: 'bug', number: 1, p: 'alta', stage: 'open', version: '' },
			{ dropped: false, group: 'Sin etiqueta', number: 2, p: '', stage: 'released', version: 'v1.1.0' },
			{ dropped: false, group: 'Sin etiqueta', number: 3, p: '', stage: 'merged', version: '' },
			{ dropped: false, group: 'Sin etiqueta', number: 4, p: '', stage: 'open', version: '' },
			{ dropped: true, group: 'Sin etiqueta', number: 5, p: '', stage: 'merged', version: '' },
		],
	)
})

test('the board export of meeko-feedback is read too: Done is merged and Released is released', () => {
	// En una constante: la exportación trae campos, como `priority`, que no se leen.
	const board = {
		items: [
			{ number: 7, priority: 'High', status: 'Done', title: 'Hecha' },
			{ number: 8, status: 'Released', title: 'Publicada' },
			{ number: 9, repo: 'meekojs/meeko', status: 'Ready', title: 'Pendiente' },
			{ number: 9, repo: 'meekojs/ui', status: 'Ready', title: 'De otro repositorio' },
			{ status: 'Ready', title: 'Sin número' },
		],
	}
	const issues = normalizeIssues(board)

	assert.deepEqual(
		issues.map(({ number, stage }) => [number, stage]),
		[
			[7, 'merged'],
			[8, 'released'],
			[9, 'open'],
		],
	)
})

const roadmap = ['# Roadmap', '', '- Regla fuera de hito', '', '## 1.16 — Bloqueos', '', '- **Fecha objetivo:** 2026-12-15', '- **Meta:** cerrar bloqueos.', '', '- #1 Abierta', '- #2', '', '## 1.17 — Tipos', ''].join('\n')

test('reads each milestone with its issue numbers, and the text after the number is only a note', () => {
	assert.deepEqual(parseRoadmap(roadmap), [
		{
			due: '2026-12-15',
			goal: 'cerrar bloqueos.',
			items: [
				{ note: 'Abierta', number: 1 },
				{ note: '', number: 2 },
			],
			title: 'Bloqueos',
			version: '1.16',
		},
		{ due: '', goal: '', items: [], title: 'Tipos', version: '1.17' },
	])
})

const rejectedRoadmaps: [string, string, RegExp][] = [
	['an item that is a title instead of an issue number', '- Falta `size`', /no es el número de una incidencia/],
	['an issue listed twice', '- #1\n- #1', /#1 aparece más de una vez/],
]
for (const [name, item, message] of rejectedRoadmaps) {
	test(`the roadmap rejects ${name}`, () => {
		assert.throws(() => parseRoadmap(`## 1.16 — Bloqueos\n\n${item}\n`), message)
	})
}

test('an item is done when its issue is closed, and an issue that does not exist is an error rather than a done item', () => {
	const issues = normalizeIssues([issue(1), issue(2, { closedByPullRequestsReferences: [{ number: 12 }], state: 'CLOSED', title: 'Cerrada' })], new Map([[12, 'v1.1.0']]))

	const [milestone] = resolveRoadmap(parseRoadmap(roadmap), issues)

	assert.ok(milestone)
	assert.deepEqual(milestone.items, [
		{ done: false, dropped: false, number: 1, stage: 'open', title: 'Incidencia 1', version: '' },
		{ done: true, dropped: false, number: 2, stage: 'released', title: 'Cerrada', version: 'v1.1.0' },
	])
	assert.throws(() => resolveRoadmap(parseRoadmap(roadmap), issues.slice(0, 1)), /no existen en meekojs\/meeko: #2 \(1\.16\)/)
})

test('docs/roadmap.md of the repository cites only issue numbers, once each', () => {
	const milestones = parseRoadmap(readFileSync(new URL('../../docs/roadmap.md', import.meta.url), 'utf8'))

	assert.ok(milestones.length > 0 && milestones.every((milestone) => milestone.items.length > 0), 'every milestone has points')
})
