import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { copyIncludedFiles, findMainCheckout } from './setup-worktree.ts'

function write(root: string, file: string, content: string) {
	mkdirSync(dirname(join(root, file)), { recursive: true })
	writeFileSync(join(root, file), content)
}

/** Crea un repositorio con un worktree enlazado y lo borra al terminar la prueba. */
function createRepository(t: TestContext) {
	// La variante nativa amplía los nombres cortos de Windows (RUNNER~1), como hace git.
	const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'meeko-setup-worktree-')))
	t.after(() => rmSync(root, { force: true, recursive: true }))
	const main = join(root, 'main')
	const worktree = join(root, 'linked')
	write(main, '.worktreeinclude', '# comentario\n\n/apps/*/.env\n')
	const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { cwd: main, stdio: 'pipe' })
	git('init')
	git('add', '.')
	git('commit', '-m', 'init')
	git('worktree', 'add', worktree)
	return { main, worktree }
}

test('findMainCheckout distingue el worktree enlazado del checkout principal', (t) => {
	const { main, worktree } = createRepository(t)
	assert.equal(findMainCheckout(worktree), main)
	assert.equal(findMainCheckout(main), null)
})

test('copyIncludedFiles copia sólo los archivos incluidos que faltan', (t) => {
	const { main, worktree } = createRepository(t)
	write(main, 'apps/ui/.env', 'A=main')
	write(main, 'apps/meeko/.env', 'B=main')
	write(main, 'apps/ui/.env.local', 'C=main')
	write(worktree, 'apps/meeko/.env', 'B=worktree')

	assert.deepEqual(copyIncludedFiles(main, worktree), [join('apps', 'ui', '.env')])
	assert.equal(readFileSync(join(worktree, 'apps/ui/.env'), 'utf8'), 'A=main')
	assert.equal(readFileSync(join(worktree, 'apps/meeko/.env'), 'utf8'), 'B=worktree')
	assert.equal(existsSync(join(worktree, 'apps/ui/.env.local')), false)
})
