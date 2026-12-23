// The tools of the documentation agent over a fake workspace and a temporary repository: what the
// code tools refuse to read, the editor rules of edit_document, the documents that may be created,
// and the bounds of every result. No database and no `docs/` folder.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, describe, test } from 'node:test'

import type { AgentWorkspace, DocumentInfo } from '../src/agent/tools'

import { maxProposalsPerRun } from '../src/agent/gate'
import { createAgentTools, maxDocumentChars, maxSearchMatches, maxToolResultChars } from '../src/agent/tools'
import { contentHash } from '../src/sources/overlay'
import { referencePage } from './support/database'

const marker = 'needle-4c1d'

// Not in `before`: the cases of the tests below use them while the file loads.
const base = mkdtempSync(join(tmpdir(), 'docs-agent-tools-'))
const root = join(base, 'repo')

/** Writes `files` under `folder`, creating their folders. */
function writeFiles(folder: string, files: Readonly<Record<string, string>>): void {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(folder, path)), { recursive: true })
		writeFileSync(join(folder, path), text)
	}
}

before(() => {
	writeFiles(root, {
		'packages/core/src/index.ts': `export const value = '${marker}'\n`,
		'packages/core/src/server/env.ts': 'export const port = 3000\n',
		'packages/core/src/.env': `TOKEN=${marker}\n`,
		'packages/core/src/secrets.json': `{ "key": "${marker}" }\n`,
		'packages/core/src/server.pem': `${marker}\n`,
		'packages/core/package.json': '{ "name": "core" }\n',
		'packages/core/README.md': `${marker}\n`,
		'packages/core/node_modules/dep/index.ts': `${marker}\n`,
		'packages/core/dist/index.js': `${marker}\n`,
		'packages/core/CHANGELOG.md': '# Changelog\n',
		'.env': `${marker}\n`,
		'.git/config': `${marker}\n`,
	})
	writeFiles(base, { 'outside/stolen.ts': `${marker}\n` })
	symlinkSync(join(base, 'outside', 'stolen.ts'), join(root, 'packages/core/src/link.ts'))
	symlinkSync(join(base, 'outside'), join(root, 'packages/core/src/linked'))
})

after(() => {
	rmSync(base, { recursive: true, force: true })
})

const original = '# Guía\n\nUsa `signal` para el estado.\n\nUsa `signal` también aquí.\n'

/** A document of the catalog. */
const info = (file: string, overrides: Partial<DocumentInfo> = {}): DocumentInfo => ({ file, locale: file.startsWith('docs/en/') ? 'en' : 'es', kind: file.includes('/reference/') ? 'reference' : 'guide', title: file, translation: null, editable: true, ...overrides })

/** The tools over a workspace with a guide, its translation, a read-only document and one pending reference page. */
function tools(overrides: Partial<AgentWorkspace> = {}) {
	const documents = new Map([
		['docs/guia.md', original],
		['docs/en/guia.md', `---\nsource-hash: ${contentHash(original)}\n---\n\n# Guide\n`],
		['docs/otra.md', '# Otra\n'],
		['docs/solo-lectura.md', '# Solo lectura\n'],
	])
	const workspace: AgentWorkspace = {
		root,
		documents,
		catalog: [info('docs/guia.md', { translation: 'translated' }), info('docs/en/guia.md'), info('docs/otra.md', { translation: 'missing' }), info('docs/solo-lectura.md', { editable: false })],
		changes: null,
		describeSymbol: async (id) => (id === 'cli:dev' ? 'meeko dev [directorio]' : undefined),
		health: async () => ({ pendingGuides: [], pendingReferences: [], undocumentedExports: [], referenceProblems: [], translationCodeProblems: [], brokenLinks: [], unavailable: [] }),
		pendingFiles: async () => new Set(['docs/reference/reactivity/signal.md']),
		...overrides,
	}
	return createAgentTools(workspace)
}

test('a page of a review is marked only when it is one of its pages and was read to the end', async () => {
	assert.equal(tools().has('mark_reviewed'), false, 'only a review has the tool')
	const review = tools({ reviewFiles: new Set(['docs/guia.md']) })
	const mark = (file: string) => review.run('mark_reviewed', { file })

	assert.match((await mark('docs/otra.md')).content, /not a page of this review/)
	await review.run('read_document', { file: 'docs/guia.md', to_line: 2 })
	assert.match((await mark('docs/guia.md')).content, /to its last line/)
	assert.deepEqual([...review.state.reviewed], [])

	await review.run('read_document', { file: 'docs/guia.md', from_line: 3 })
	assert.equal((await mark('docs/guia.md')).isError, false)
	assert.deepEqual([...review.state.reviewed], ['docs/guia.md'])
})

describe('code tools', () => {
	const read = (file: string) => tools().run('read_code', { file })

	for (const { name, file } of [
		{ name: 'a parent segment', file: 'packages/core/src/../../../outside/stolen.ts' },
		{ name: 'a path that starts above the root', file: '../outside/stolen.ts' },
		{ name: 'an absolute path', file: join(base, 'outside', 'stolen.ts') },
		{ name: 'a Windows drive', file: 'C:\\Windows\\win.ini' },
		{ name: 'a home path', file: '~/.ssh/id_rsa' },
		{ name: 'an .env at the root', file: '.env' },
		{ name: 'an .env in a source folder', file: 'packages/core/src/.env' },
		{ name: 'a secrets file', file: 'packages/core/src/secrets.json' },
		{ name: 'a key file', file: 'packages/core/src/server.pem' },
		{ name: 'Git internals', file: '.git/config' },
		{ name: 'dependencies', file: 'packages/core/node_modules/dep/index.ts' },
		{ name: 'build output', file: 'packages/core/dist/index.js' },
		{ name: 'a file outside the allowlist', file: 'packages/core/README.md' },
		{ name: 'a symbolic link that leaves the repository', file: 'packages/core/src/link.ts' },
		{ name: 'a folder linked from outside', file: 'packages/core/src/linked/stolen.ts' },
		{ name: 'a NUL byte', file: 'packages/core/src/index.ts\u0000.md' },
	]) {
		test(`read_code refuses ${name}`, async () => {
			const result = await read(file)
			assert.equal(result.isError, true)
			assert.ok(!result.content.includes(marker), 'nothing of the file is returned')
		})
	}

	for (const file of ['packages/core/src/index.ts', 'packages/core/src/server/env.ts', 'packages/core/package.json', 'packages/core/CHANGELOG.md']) {
		test(`read_code reads ${file} with line numbers`, async () => {
			const result = await read(file)
			assert.equal(result.isError, false, result.content)
			assert.match(result.content, new RegExp(`^<code file="${file}" lines="1-2 of 2">\\n1\\t`))
		})
	}

	test('list_code shows only what can be read, and refuses the same paths as read_code', async () => {
		const agent = tools()
		assert.equal((await agent.run('list_code', { dir: '.' })).content, '.:\npackages/')
		assert.equal((await agent.run('list_code', { dir: 'packages/core' })).content, 'packages/core:\nCHANGELOG.md\npackage.json\nsrc/')
		assert.equal((await agent.run('list_code', { dir: 'packages/core/src' })).content, 'packages/core/src:\nindex.ts\nserver/')
		for (const dir of ['packages/core/node_modules', 'packages/core/src/linked', '..', '/']) assert.equal((await agent.run('list_code', { dir })).isError, true, dir)
	})

	test('search_code finds the text only in readable files, never through links, secrets or dependencies', async () => {
		const result = await tools().run('search_code', { query: marker.toUpperCase() })
		assert.equal(result.content, `packages/core/src/index.ts:1: export const value = '${marker}'`)
		assert.equal((await tools().run('search_code', { query: marker, dir: '../outside' })).isError, true)
	})
})

describe('document tools', () => {
	for (const { name, input, error } of [
		{ name: 'a text that appears once', input: { old_text: 'el estado', new_text: 'el estado reactivo' }, error: null },
		{ name: 'a text that is not there', input: { old_text: 'computed', new_text: 'x' }, error: /was not found/ },
		{ name: 'a text that appears twice', input: { old_text: 'Usa `signal`', new_text: 'Usa `computed`' }, error: /appears 2 times/ },
		{ name: 'the same text', input: { old_text: 'el estado', new_text: 'el estado' }, error: /are the same/ },
		{ name: 'a file outside docs/', input: { file: 'packages/meeko/README.md' }, error: /is not a document/ },
		{ name: 'a path that leaves the repository', input: { file: 'docs/../.env' }, error: /cannot leave the repository/ },
		{ name: 'a document that does not exist', input: { file: 'docs/nueva.md' }, error: /does not exist/ },
		{ name: 'a document the database does not own', input: { file: 'docs/solo-lectura.md', old_text: 'Solo', new_text: 'Sólo' }, error: /not owned by the database/ },
	]) {
		test(`edit_document with ${name}`, async () => {
			const agent = tools()
			const result = await agent.run('edit_document', { file: 'docs/guia.md', old_text: 'x', new_text: 'y', note: 'Aclara el estado', ...input })
			if (error) {
				assert.equal(result.isError, true)
				assert.match(result.content, error)
				assert.equal(agent.state.proposals.size, 0)
			} else {
				assert.equal(result.isError, false, result.content)
				assert.deepEqual(result.files, ['docs/guia.md'])
				assert.deepEqual(agent.state.proposals.get('docs/guia.md'), { file: 'docs/guia.md', markdown: original.replace('el estado', 'el estado reactivo'), note: 'Aclara el estado', baseHash: contentHash(original) })
			}
		})
	}

	// The base hash stays the one of the text the run loaded, not of the proposal a second edit builds on.
	test('edits of the same document build on each other, and reads show the proposal', async () => {
		const agent = tools()
		await agent.run('edit_document', { file: 'docs/guia.md', old_text: 'para el estado', new_text: 'para el estado local', note: 'Precisa el estado' })
		await agent.run('edit_document', { file: 'docs/guia.md', old_text: 'también aquí', new_text: 'en los efectos', note: 'Corrige el ejemplo' })
		assert.deepEqual(agent.state.proposals.get('docs/guia.md'), { file: 'docs/guia.md', markdown: '# Guía\n\nUsa `signal` para el estado local.\n\nUsa `signal` en los efectos.\n', note: 'Precisa el estado; Corrige el ejemplo', baseHash: contentHash(original) })
		const read = await agent.run('read_document', { file: 'docs/guia.md' })
		assert.match(read.content, /state="proposed in this run"/)
		assert.match(read.content, /\n5\tUsa `signal` en los efectos\./)
		assert.match(read.content, new RegExp(`source-hash for its English translation \\(the hash of this text\\): ${contentHash(agent.state.proposals.get('docs/guia.md')!.markdown)}`))
	})

	const signalPage = { file: 'docs/reference/reactivity/signal.md', markdown: referencePage({ slug: 'signal', group: 'reactivity', symbol: '@meekojs/meeko#signal' }) }
	for (const { name, file, markdown = '# Text\n', error } of [
		{ name: 'the translation of an existing document', file: 'docs/en/otra.md', error: null },
		{ name: 'a reference page the taxonomy waits for', ...signalPage, error: null },
		{ name: 'a reference page without frontmatter, which could not be stored', ...signalPage, markdown: '# Text\n', error: /must start with a frontmatter/ },
		{ name: 'an empty document', file: 'docs/en/otra.md', markdown: ' \n', error: /cannot be empty/ },
		{ name: 'a new guide', file: 'docs/nueva.md', error: /cannot be created/ },
		{ name: 'a translation without an original', file: 'docs/en/nada.md', error: /not the translation of an existing document/ },
		{ name: 'a reference page nobody waits for', file: 'docs/reference/reactivity/otra.md', error: /cannot be created/ },
	]) {
		test(`write_document of ${name}`, async () => {
			const agent = tools()
			const result = await agent.run('write_document', { file, markdown, note: 'New page' })
			assert.equal(result.isError, error !== null, result.content)
			if (error) assert.match(result.content, error)
			else assert.deepEqual(agent.state.proposals.get(file), { file, markdown, note: 'New page' }, 'a new document has no base hash')
		})
	}

	for (const { name, existing, expected } of [
		{ name: 'an existing document with problems', existing: true, expected: /^docs\/en\/otra\.md:\n {2}- Broken link$/ },
		{ name: 'a new document with problems, which the site does not show', existing: false, expected: /^docs\/en\/otra\.md \(a new document: the site does not have it until it passes\):\n {2}- Broken link$/ },
	]) {
		test(`check_proposals reports ${name}`, async () => {
			const agent = tools({ checkProposals: async (proposals) => proposals.map((proposal) => ({ file: proposal.file, problems: ['Broken link'], existing })) })
			await agent.run('write_document', { file: 'docs/en/otra.md', markdown: '# Text\n', note: 'New page' })

			assert.match((await agent.run('check_proposals', {})).content, expected)
		})
	}

	describe('the files of the agent skill', () => {
		const skillFile = 'plugins/meeko/skills/meeko/references/forms.md'
		const skillText = '# Meeko forms\n\nApplies to `@meekojs/meeko` 1.15.x. Use useForm.\n'
		const skillWorkspace = (): Partial<AgentWorkspace> => ({
			documents: new Map([
				['docs/guia.md', original],
				[skillFile, skillText],
			]),
			catalog: [info('docs/guia.md'), info(skillFile, { locale: 'en', kind: 'skill' })],
		})
		const skillTools = () => tools(skillWorkspace())

		test('they are listed with their kind, found by a search and edited like any document', async () => {
			const agent = skillTools()
			assert.match((await agent.run('list_documents', { kind: 'skill' })).content, new RegExp(`^1 documents:\n${skillFile} \\| en \\| skill \\|.*skill file`))
			assert.match((await agent.run('search_documents', { query: 'useForm', locale: 'en' })).content, new RegExp(`^${skillFile}:3:`))
			assert.match((await agent.run('search_documents', { query: 'useForm', locale: 'es' })).content, /No document contains/)
			const edited = await agent.run('edit_document', { file: skillFile, old_text: 'Use useForm.', new_text: 'Use `useForm`.', note: 'Format code' })
			assert.equal(edited.isError, false, edited.content)
			assert.equal(agent.state.proposals.get(skillFile)?.markdown, skillText.replace('Use useForm.', 'Use `useForm`.'))
		})

		test('check_proposals says that a skill file that passes is still kept as a draft for a person', async () => {
			const agent = tools({ ...skillWorkspace(), checkProposals: async (proposals) => proposals.map((proposal) => ({ file: proposal.file, problems: [], existing: true })) })
			await agent.run('edit_document', { file: skillFile, old_text: 'Use useForm.', new_text: 'Use `useForm`.', note: 'Format code' })
			assert.match((await agent.run('check_proposals', {})).content, new RegExp(`^${skillFile}: passes; a file of the skill is kept as a draft for a person's review$`))
		})

		for (const { name, tool, file, error } of [
			{ name: 'writing a new file', tool: 'write_document', file: 'plugins/meeko/skills/meeko/references/new.md', error: /cannot create a new file of the skill/ },
			{ name: 'writing the generated catalog', tool: 'write_document', file: 'plugins/meeko/skills/meeko/references/ui-components.md', error: /generated by bun run skill:catalog/ },
			{ name: 'reading a nested file', tool: 'read_document', file: 'plugins/meeko/skills/meeko/references/a/b.md', error: /not a hand-written file of the skill/ },
			{ name: 'reading a file of another plugin', tool: 'read_document', file: 'plugins/other/skills/other/SKILL.md', error: /is not a document/ },
		]) {
			test(`${name} is refused`, async () => {
				const agent = skillTools()
				const result = await agent.run(tool, tool === 'write_document' ? { file, markdown: '# New\n', note: 'n' } : { file })
				assert.equal(result.isError, true)
				assert.match(result.content, error)
				assert.equal(agent.state.proposals.size, 0)
			})
		}
	})

	// A table aligned around one long cell pads every row to its width: past the limit, an edit still fits by dropping the padding, which the render ignores.
	test('an edit of a document past the size limit drops the padding of its tables, and only of its tables', async () => {
		const wide = 'x'.repeat(maxDocumentChars / 2)
		const pad = (cell: string): string => cell.padEnd(wide.length)
		const padded = `# T\n\n| ${pad('Código')} | Nota |\n| ${'-'.repeat(wide.length)} | ---- |\n| ${pad('MEEK1')} | a    |\n| ${wide} | b    |\n\n\`\`\`md\n| code  | kept |\n\`\`\`\n`
		const documents = new Map([['docs/t.md', padded]])
		const agent = tools({ documents, catalog: [info('docs/t.md')] })
		const result = await agent.run('edit_document', { file: 'docs/t.md', old_text: '| a    |', new_text: '| a, c |', note: 'n' })
		assert.equal(result.isError, false, result.content)
		assert.equal(agent.state.proposals.get('docs/t.md')!.markdown, `# T\n\n| Código | Nota |\n| --- | --- |\n| MEEK1 | a, c |\n| ${wide} | b |\n\n\`\`\`md\n| code  | kept |\n\`\`\`\n`)
		const growing = await agent.run('edit_document', { file: 'docs/t.md', old_text: '| b |', new_text: `| ${wide} |`, note: 'n' })
		assert.match(growing.content, /longer than/)
	})

	test(`a run proposes at most ${maxProposalsPerRun} documents`, async () => {
		const documents = new Map(Array.from({ length: maxProposalsPerRun + 1 }, (_, index) => [`docs/p${index}.md`, `# P${index}\n`] as const))
		const agent = tools({ documents, catalog: [...documents.keys()].map((file) => info(file)) })
		for (const file of [...documents.keys()].slice(0, maxProposalsPerRun)) assert.equal((await agent.run('edit_document', { file, old_text: '# P', new_text: '# Página ', note: 'n' })).isError, false)
		const over = await agent.run('edit_document', { file: `docs/p${maxProposalsPerRun}.md`, old_text: '# P', new_text: '# Página ', note: 'n' })
		assert.match(over.content, /already proposes/)
	})

	test('every result is bounded: a long document, a long line and many matches', async () => {
		const long = `${Array.from({ length: 1_000 }, (_, index) => `Línea ${index} ${'x'.repeat(200)} signal`).join('\n')}\n`
		const agent = tools({ documents: new Map([['docs/larga.md', long]]), catalog: [info('docs/larga.md')] })
		const read = await agent.run('read_document', { file: 'docs/larga.md' })
		assert.ok(read.content.length <= maxToolResultChars + 200, `read: ${read.content.length}`)
		assert.match(read.content, /\[Truncated: \d+ more characters|\[More: read from line \d+\.\]/)
		const search = await agent.run('search_documents', { query: 'SIGNAL' })
		assert.equal(search.content.split('\n').filter((line) => line.startsWith('docs/larga.md:')).length, maxSearchMatches)
		assert.match(search.content, /More matches exist/)
	})

	test('an unknown tool, an unknown field or a wrong type is an error for the model, not an exception', async () => {
		const agent = tools()
		assert.match((await agent.run('run_shell', { command: 'cat .env' })).content, /There is no tool/)
		assert.match((await agent.run('read_document', { file: 'docs/guia.md', shell: true })).content, /Invalid input for read_document/)
		assert.match((await agent.run('read_document', { file: 42 })).content, /Invalid input for read_document/)
	})

	test('finish records the summary, the suggestions and what remains without control characters', async () => {
		const agent = tools()
		await agent.run('finish', { summary: 'Actualicé la guía.\u001b[2J', suggestions: ['Borrar docs/otra.md'], remaining: ['docs/en/otra.md\u001b'] })
		assert.deepEqual(agent.state.finish, { summary: 'Actualicé la guía.[2J', suggestions: ['Borrar docs/otra.md'], remaining: ['docs/en/otra.md'] })
	})
})
