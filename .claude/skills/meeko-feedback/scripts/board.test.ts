import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readIssueItem, readItems, readProject, writeFields } from './board.ts'
import type { Graphql, Project } from './board.ts'
import { missingOptions } from './project.ts'

const project: Project = {
	id: 'P1',
	number: 1,
	title: 'MeekoJS',
	fields: [
		{ id: 'F-status', name: 'Status', options: [{ id: 'O-done', name: 'Done' }, { id: 'O-released', name: 'Released' }] },
		{ id: 'F-released', name: 'Released Version' },
	],
}

/** GitHub with the given answers, in order; it keeps what it was sent. */
function fakeGithub(...answers: unknown[]) {
	const calls: { query: string; variables: Record<string, unknown> }[] = []
	const graphql: Graphql = async <T>(query: string, variables: Record<string, unknown>) => {
		calls.push({ query, variables })
		return answers.shift() as T
	}
	return { calls, graphql }
}

const rawIssue = (number: number) => ({ id: `I${number}`, f0: { name: 'Done' }, f3: { text: '2.0.0' }, content: { __typename: 'Issue', title: `T${number}`, number, url: `https://github.com/o/r/issues/${number}` } })
const page = (numbers: number[], endCursor: string | null) => ({ node: { items: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes: numbers.map(rawIssue) } } })

test('readProject elige el tablero por su título exacto', async () => {
	const raw = (id: string, title: string) => ({ id, number: 1, title, fields: { nodes: project.fields } })
	const { graphql } = fakeGithub({ repositoryOwner: { projectsV2: { nodes: [raw('P0', 'MeekoJS viejo'), raw('P1', 'MeekoJS')] } } })
	assert.deepEqual(await readProject(graphql, 'o', 'MeekoJS'), project)
})

test('readItems sigue las páginas hasta el final del tablero', async () => {
	const { calls, graphql } = fakeGithub(page([1, 2], 'c1'), page([3], null))
	const items = await readItems(graphql, project)
	assert.deepEqual(items.map((i) => i.content?.number), [1, 2, 3])
	assert.deepEqual(calls.map((c) => c.variables.after), [null, 'c1'])
})

test('readItems con límite no pide más elementos de los que hacen falta', async () => {
	const { calls, graphql } = fakeGithub(page([1, 2], 'c1'))
	assert.equal((await readItems(graphql, project, 2)).length, 2)
	assert.deepEqual(calls.map((c) => c.variables.first), [2])
})

test('readItems da los campos por su nombre y deja sin content un borrador', async () => {
	const { graphql } = fakeGithub({ node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [rawIssue(1), { id: 'D', content: { __typename: 'DraftIssue', title: 'Idea' } }] } } })
	const [issue, draft] = await readItems(graphql, project)
	assert.deepEqual(issue?.fields, { Status: 'Done', 'Target Version': '2.0.0' })
	assert.deepEqual(draft, { id: 'D', title: 'Idea', fields: {} })
})

test('ninguna lectura pide la lista de todos los campos de un elemento: cuesta 101 puntos por página (#980)', async () => {
	const { calls, graphql } = fakeGithub(page([], null), { resource: { id: 'I1', projectItems: { nodes: [] } } })
	await readItems(graphql, project)
	await readIssueItem(graphql, project, 'https://github.com/o/r/issues/1')
	for (const { query } of calls) assert.doesNotMatch(query, /fieldValues\b/)
})

test('readIssueItem ignora los demás tableros de la incidencia', async () => {
	const other = { id: 'X', project: { id: 'P9' } }
	const own = { id: 'Y', project: { id: 'P1' }, f0: { name: 'Done' } }
	const { graphql } = fakeGithub({ resource: { id: 'I1', projectItems: { nodes: [other, own] } } }, { resource: { id: 'I2', projectItems: { nodes: [other] } } })
	assert.deepEqual(await readIssueItem(graphql, project, 'u1'), { contentId: 'I1', item: { id: 'Y', fields: { Status: 'Done' } } })
	assert.deepEqual(await readIssueItem(graphql, project, 'u2'), { contentId: 'I2', item: null })
})

test('writeFields escribe todos los campos en una sola petición y en su orden', async () => {
	const { calls, graphql } = fakeGithub({})
	await writeFields(graphql, project, 'I1', { 'Released Version': '2.1.0', Status: 'Released' })
	assert.equal(calls.length, 1)
	assert.deepEqual(calls[0]?.variables, { project: 'P1', item: 'I1', field0: 'F-released', value0: { text: '2.1.0' }, field1: 'F-status', value1: { singleSelectOptionId: 'O-released' } })
})

test('missingOptions da solo las opciones que el campo no tiene', () => {
	const [status] = project.fields
	assert.ok(status)
	assert.deepEqual(missingOptions(status, ['Done', 'Ready']), [{ name: 'Ready', color: 'GRAY', description: '' }])
})

test('writeFields no escribe nada si falta el campo o la opción', async () => {
	const { calls, graphql } = fakeGithub()
	await assert.rejects(writeFields(graphql, project, 'I1', { Effort: 'M' }), /no tiene el campo «Effort»/)
	await assert.rejects(writeFields(graphql, project, 'I1', { 'Released Version': '2.1.0', Status: 'Nope' }), /no tiene la opción «Nope»/)
	assert.equal(calls.length, 0)
})
