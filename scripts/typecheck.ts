#!/usr/bin/env node
// Comprueba los tipos del paquete del directorio actual sin emitir nada. Usa `bun check`, que da los mismos
// errores que tsc unas cuatro veces más rápido, si hay un Bun que lo tenga; si no, el tsc del paquete.
// Uso: `bun ../../scripts/typecheck.ts [-p tsconfig.json]` desde el paquete.
// `MEEKO_TYPECHECK=bun` exige Bun (la CI, para no volver a tsc sin avisar); `MEEKO_TYPECHECK=tsc` lo evita.
import type { SpawnSyncOptions } from 'node:child_process'

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { shellArgument } from './process-utils.ts'

/** Primera versión de Bun con `bun check`. */
export const minimumBunVersion = [1, 4, 3]
const MODES = ['auto', 'bun', 'tsc']

/** Lo que se lee del `package.json` de TypeScript. */
interface CompilerManifest {
	bin: { tsc: string; tsc6?: string } | { tsc?: undefined; tsc6: string }
}

/**
 * La versión de `bun --version` como `[major, minor, patch]`, o `null` si no se reconoce.
 */
export function parseBunVersion(output: string | null | undefined): number[] | null {
	const match = /^(\d+)\.(\d+)\.(\d+)/.exec(output?.trim() ?? '')
	return match ? match.slice(1).map(Number) : null
}

/**
 * Qué comprobador usar.
 * @param mode Valor de `MEEKO_TYPECHECK`: `auto` (o vacío), `bun` o `tsc`.
 * @param bunVersion Versión del Bun instalado, o `null` si no hay.
 */
export function chooseChecker(mode: string | undefined, bunVersion: number[] | null): 'bun' | 'tsc' {
	const wanted = mode || 'auto'
	if (!MODES.includes(wanted)) throw new Error(`MEEKO_TYPECHECK debe ser ${MODES.join(', ')}; vale «${mode}»`)
	if (wanted === 'tsc') return 'tsc'
	const supported = bunVersion !== null && compareVersions(bunVersion, minimumBunVersion) >= 0
	if (supported) return 'bun'
	if (wanted === 'bun') throw new Error(`MEEKO_TYPECHECK=bun necesita Bun ${minimumBunVersion.join('.')} o posterior; ${bunVersion ? `está instalado ${bunVersion.join('.')}` : 'no está instalado'}`)
	return 'tsc'
}

function compareVersions(a: number[], b: number[]) {
	for (const [index, expected] of b.entries()) {
		const actual = a[index] ?? 0
		if (actual !== expected) return actual - expected
	}
	return 0
}

/**
 * Los argumentos de `bun check` para `project`. `--no-script` evita que ejecute el script `check` del
 * paquete, que es éste. Fuera de una terminal, `--no-pretty` da una línea por error como tsc: sin él, Bun
 * cambia de formato si detecta que lo lanza un agente.
 * @param project Ruta del tsconfig.
 * @param terminal Si la salida es una terminal.
 */
export function bunCheckArgs(project: string, terminal: boolean): string[] {
	return ['check', '--no-script', ...(terminal ? [] : ['--no-pretty']), '-p', project]
}

/** Lanza `bun` desde el PATH; en Windows puede ser un `.cmd`, que sólo arranca a través de la shell. */
function spawnBun(args: string[], options: SpawnSyncOptions) {
	if (process.platform !== 'win32') return spawnSync('bun', args, options)
	return spawnSync(['bun', ...args].map(shellArgument).join(' '), [], { ...options, shell: true })
}

/** El binario de tsc del paquete de `cwd`, como lo resuelve `build-package.ts`. */
function tscOf(cwd: string) {
	const metadataPath = createRequire(join(cwd, 'package.json')).resolve('typescript/package.json')
	const metadata: CompilerManifest = JSON.parse(readFileSync(metadataPath, 'utf8'))
	return resolve(dirname(metadataPath), metadata.bin.tsc ?? metadata.bin.tsc6)
}

/**
 * Comprueba los tipos y devuelve el código de salida del comprobador.
 * @param argv Argumentos: `-p` o `--project` y la ruta del tsconfig (por defecto `tsconfig.json`).
 */
export function typecheck(argv: string[], { cwd = process.cwd(), env = process.env }: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): number {
	const flag = argv.findIndex((argument) => argument === '-p' || argument === '--project')
	const project = flag === -1 ? 'tsconfig.json' : argv[flag + 1]
	if (!project) throw new Error('Falta la ruta del tsconfig tras -p')
	const mode = env.MEEKO_TYPECHECK
	const probe = mode === 'tsc' ? null : spawnBun(['--version'], { cwd, encoding: 'utf8', windowsHide: true })
	const checker = chooseChecker(mode, probe?.status === 0 ? parseBunVersion(String(probe.stdout)) : null)
	const options: SpawnSyncOptions = { cwd, env, stdio: 'inherit', windowsHide: true }
	const result = checker === 'bun' ? spawnBun(bunCheckArgs(project, process.stdout.isTTY === true), options) : spawnSync(process.execPath, [tscOf(cwd), '-p', project, '--noEmit'], options)
	if (result.error) throw result.error
	return result.status ?? 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	try {
		process.exitCode = typecheck(process.argv.slice(2))
	} catch (error) {
		console.error(error instanceof Error ? error.message : error)
		process.exitCode = 1
	}
}
