import assert from 'node:assert/strict'
import test from 'node:test'

import { parseIdeas, parseLog, parseRoadmap } from './extract.mjs'

test('parses commits oldest first with kind, scope, stats and version', () => {
	const log = ['@bbbbbbbb|200|sin formato | con barra', ' 1 file changed, 3 deletions(-)', '', '@aaaaaaaa|100|feat(ui)!: añade UITabs', ' 2 files changed, 10 insertions(+), 4 deletions(-)'].join('\n')

	const commits = parseLog(log, new Map([['aaaaaaaa', 'v1.0.0']]))

	assert.deepEqual(commits, [
		{ a: 10, d: 4, h: 'aaaaaaaa', k: 'feat', m: 'añade UITabs', s: 'ui', t: 100, v: 'v1.0.0' },
		{ a: 0, d: 3, h: 'bbbbbbbb', k: 'otro', m: 'sin formato | con barra', s: '', t: 200, v: '' },
	])
})

test('reads each idea with its section, description and priority', () => {
	const markdown = ['# Ideas', '', '### Fuera de sección', '', '## 2026-12-07 — Auditoría', '', '### Falta `size`', '', '- **Qué:** añadir `size`.', '- **Prioridad:** Media.', '', '### Sin detalle', ''].join('\n')

	const ideas = parseIdeas(markdown)

	assert.deepEqual(ideas, [
		{ date: '2026-12-07', group: 'Auditoría', p: 'media', title: 'Falta `size`', what: 'añadir `size`.' },
		{ date: '2026-12-07', group: 'Auditoría', p: '', title: 'Sin detalle', what: '' },
	])
})

test('reads each milestone and marks as done the items no longer pending', () => {
	const markdown = ['# Roadmap', '', '- Regla fuera de hito', '', '## 1.16 — Bloqueos', '', '- **Fecha objetivo:** 2026-12-15', '- **Meta:** cerrar bloqueos.', '', '- Falta `size`', '- Ya resuelta', '', '## 1.17 — Tipos', ''].join('\n')

	const milestones = parseRoadmap(markdown, [{ title: 'Falta `size`' }])

	assert.deepEqual(milestones, [
		{
			due: '2026-12-15',
			goal: 'cerrar bloqueos.',
			items: [
				{ done: false, title: 'Falta `size`' },
				{ done: true, title: 'Ya resuelta' },
			],
			title: 'Bloqueos',
			version: '1.16',
		},
		{ due: '', goal: '', items: [], title: 'Tipos', version: '1.17' },
	])
})
