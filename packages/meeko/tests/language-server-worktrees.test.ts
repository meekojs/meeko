import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { LanguageProject } from './language-server-workspace.ts'

import { MeekoWorkspace } from '../src/language-server/project.ts'
import { languageProject } from './language-server-workspace.ts'

const worktree = '.claude/worktrees/task'
const page = '<template><p>a</p></template>\n'

describe('language server: a git worktree inside the project', () => {
	let files: LanguageProject
	let workspace: MeekoWorkspace

	before(async () => {
		files = await languageProject('lsp-worktrees-', {
			'app/pages/index.meeko': page,
			[`${worktree}/.git`]: 'gitdir: /work/site/.git/worktrees/task\n',
			[`${worktree}/package.json`]: '{}\n',
			[`${worktree}/app/pages/index.meeko`]: page,
			'module/.git': 'gitdir: ../.git/modules/module\n',
			'module/index.ts': '',
		})
		workspace = new MeekoWorkspace({ trusted: false })
		workspace.projectFor(files.file('app/pages/index.meeko'))
	})

	after(async () => {
		workspace?.dispose()
		await files?.dispose()
	})

	/** The projects that a change affects, by their root, and whether the server leaves it out. */
	const changed = (name: string): { affected: string[]; unused: boolean } => ({
		affected: workspace.filesChanged([files.file(name)]).map(({ root }) => root),
		unused: workspace.inUnusedWorktree(files.file(name), [files.root]),
	})

	test('only its changes are left out until one of its files is opened, and never reach the outer project', () => {
		const copy = `${worktree}/app/pages/index.meeko`
		assert.deepEqual(changed('app/pages/index.meeko'), { affected: [files.root], unused: false })
		assert.deepEqual(changed('module/index.ts'), { affected: [files.root], unused: false }, 'a submodule is part of the project')
		assert.deepEqual(changed(copy), { affected: [], unused: true })

		workspace.projectFor(files.file(copy))
		assert.deepEqual(changed(copy), { affected: [files.file(worktree)], unused: false })
	})

	test('a worktree opened as a folder gets its changes', () => {
		const folder = files.file(worktree)
		assert.equal(new MeekoWorkspace({ trusted: false }).inUnusedWorktree(files.file(`${worktree}/app/pages/index.meeko`), [folder]), false)
	})
})
