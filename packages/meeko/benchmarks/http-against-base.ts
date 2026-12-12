// Requests per second of this checkout against another commit, such as the `main` a pull request
// merges into: builds @meekojs/meeko of both, measures them with benchmarks/http.ts in alternating
// rounds on this machine and applies the budgets with compare-http.ts. CI runs it on every pull
// request that changes the server:
//   pnpm run benchmark:http:base --base origin/main
// `--summary <file>` also adds the table to that file. The base commit is checked out, installed and built in a temporary worktree, removed at the end.
// It is measured twice, as `base` and as `control`: their difference is the noise of the machine.
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { values } = parseArgs({ options: { base: { type: 'string', default: 'origin/main' }, summary: { type: 'string' } } })
/** Many short rounds: the ratio is paired by round, so more rounds narrow it more than longer ones. */
const load = ['--rounds', '6', '--runs', '1', '--seconds', '5', '--warmup', '3', '--pause', '0']

const run = (command: string, args: readonly string[], cwd: string): void => void execFileSync(command, args, { cwd, stdio: 'inherit', windowsHide: true })
/** pnpm is a `.cmd` on Windows, which Node only starts through the shell; no argument comes from outside. */
const pnpm = (args: readonly string[], cwd: string): void => void execFileSync('pnpm', args, { cwd, stdio: 'inherit', windowsHide: true, shell: process.platform === 'win32' })
const benchmark = (script: string, args: readonly string[]): void => run(process.execPath, ['--import', 'tsx', join(root, 'benchmarks', script), ...args], root)

const temporary = await mkdtemp(join(tmpdir(), 'meeko-http-base-'))
const worktree = join(temporary, 'base')
try {
	run('git', ['worktree', 'add', '--detach', worktree, values.base], root)
	const base = join(worktree, 'packages/meeko')
	pnpm(['install', '--frozen-lockfile'], worktree)
	pnpm(['run', 'build'], base)
	pnpm(['run', 'build'], root)
	benchmark('http.ts', ['--build', `base=${base}`, '--build', `control=${base}`, '--build', 'change=.', ...load])
	benchmark('compare-http.ts', ['--target', 'change', ...(values.summary ? ['--summary', values.summary] : [])])
} finally {
	await rm(temporary, { recursive: true, force: true })
	run('git', ['worktree', 'prune'], root)
}
