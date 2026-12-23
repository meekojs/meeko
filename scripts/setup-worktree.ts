#!/usr/bin/env node
// Prepara un worktree enlazado: copia del checkout principal los archivos de `.worktreeinclude` que
// falten e instala las dependencias del lockfile. Fuera de un worktree enlazado no hace nada.
// Uso: `bun run worktree:setup`; con `--hook` (SessionStart de Claude Code) un fallo avisa sin bloquear.
import { spawnSync } from 'node:child_process'
import { constants, copyFileSync, existsSync, globSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const INCLUDE_FILE = '.worktreeinclude'
const INSTALL_COMMAND = 'bun install --frozen-lockfile'
const INSTALL_TIMEOUT_MS = 240_000
const ERROR_TAIL_LINES = 10

function runGit(cwd: string, ...args: string[]) {
	const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
	if (result.status !== 0) throw new Error(`git ${args[0]} falló: ${result.stderr || result.error?.message}`)
	return result.stdout.trim().split(/\r?\n/)
}

/** Devuelve la raíz del checkout principal, o `null` si `root` no es un worktree enlazado. */
export function findMainCheckout(root: string) {
	const [gitDir = '', commonDir = ''] = runGit(root, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir').map((path) => resolve(path))
	return gitDir === commonDir ? null : dirname(commonDir)
}

/**
 * Copia los archivos incluidos que falten en el worktree; nunca sobrescribe los que ya tiene.
 * @returns rutas copiadas, relativas a la raíz
 */
export function copyIncludedFiles(main: string, worktree: string): string[] {
	const includeFile = join(worktree, INCLUDE_FILE)
	if (!existsSync(includeFile)) return []
	const patterns = readFileSync(includeFile, 'utf8')
		.split(/\r?\n/)
		.map((line) => line.trim().replace(/^\//, ''))
		.filter((line) => line && !line.startsWith('#'))
	const missing = globSync(patterns, { cwd: main }).filter((file) => !existsSync(join(worktree, file)))
	for (const file of missing) {
		const target = join(worktree, file)
		mkdirSync(dirname(target), { recursive: true })
		copyFileSync(join(main, file), target, constants.COPYFILE_EXCL)
	}
	return missing
}

function installDependencies(root: string) {
	// `shell` encuentra `bun` aunque sea un shim de Windows; la orden es constante.
	const result = spawnSync(INSTALL_COMMAND, { cwd: root, encoding: 'utf8', shell: true, timeout: INSTALL_TIMEOUT_MS })
	if (result.status === 0) return
	const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split(/\r?\n/).slice(-ERROR_TAIL_LINES).join('\n')
	throw new Error(`«${INSTALL_COMMAND}» falló: ${result.error?.message ?? ''}\n${output}`)
}

function setupWorktree(root: string) {
	const main = findMainCheckout(root)
	if (!main) return
	const copied = copyIncludedFiles(main, root)
	if (copied.length) console.log(`Worktree: copiados ${copied.join(', ')}.`)
	const firstInstall = !existsSync(join(root, 'node_modules'))
	installDependencies(root)
	if (firstInstall) console.log('Worktree: dependencias instaladas. Falta compilar los paquetes (`bun run build:packages`) si la tarea usa su dist.')
}

if (import.meta.main) {
	try {
		// El worktree es el del directorio actual: el hook puede ejecutar la copia del script de otro checkout.
		const [root = ''] = runGit(process.cwd(), 'rev-parse', '--show-toplevel')
		setupWorktree(root)
	} catch (error) {
		const message = `Worktree sin preparar: ${error instanceof Error ? error.message : error}`
		// SessionStart sólo entrega a Claude la salida estándar de un hook que termina bien.
		if (process.argv.includes('--hook')) console.log(message)
		else {
			console.error(message)
			process.exitCode = 1
		}
	}
}
