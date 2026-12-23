// Fase preparada de `bun run verify`: lo que ejecuta cada shard de `verify` en CI y, sin shard, todo seguido.
//
// Sólo `test:prepared` del núcleo se reparte con `MEEKO_TEST_SHARD`. El resto (pruebas de `scripts/`, tokens
// de diseño, skill, tipos, ejemplos, Vite y piloto) no depende del shard: repetirlo en los tres sumaba unos
// cinco minutos de runner por ejecución sin comprobar nada más. Corre en el primer shard (o sin shard) y los
// demás sólo ejecutan sus pruebas del núcleo.
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { commandSpec, nodeOptions } from './process-utils.mjs'

/** Pasos de la parte que no depende del shard, en el orden de `bun run verify`. */
const sharedSteps = [
	['run', 'test:scripts'],
	['run', 'design:check'],
	['run', 'skill:check'],
]
/** Verificación del núcleo: tipos, sus pruebas (repartidas por `MEEKO_TEST_SHARD`) y las comprobaciones finales. */
const coreVerification = ['run', '--filter', '@meekojs/meeko', 'verify:prepared']
/** Sólo las pruebas del núcleo de un shard. */
const coreTests = ['run', '--filter', '@meekojs/meeko', 'test:prepared']

/**
 * Los comandos `bun` de un shard, en orden.
 * @param {string | undefined} shard `índice/total` de `MEEKO_TEST_SHARD`, o `undefined` para todo.
 * @returns {string[][]} Argumentos de cada llamada a `bun`.
 */
export function planVerification(shard) {
	if (shard === undefined || shard === '') return [...sharedSteps, coreVerification]
	const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(shard)
	if (!match || Number(match[1]) > Number(match[2])) throw new Error('MEEKO_TEST_SHARD must have the form index/total, with 1 <= index <= total')
	return match[1] === '1' ? [...sharedSteps, coreVerification] : [coreTests]
}

function main() {
	const plan = planVerification(process.env.MEEKO_TEST_SHARD)
	const cwd = fileURLToPath(new URL('../', import.meta.url))
	const env = { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS || nodeOptions }
	for (const args of plan) {
		const spec = commandSpec('bun', args)
		console.log(`[verify] bun ${args.join(' ')}`)
		const result = spawnSync(spec.command, spec.args, { cwd, env, shell: spec.shell, stdio: 'inherit', windowsHide: true })
		if (result.error) throw result.error
		if (result.status !== 0) process.exit(result.status ?? 1)
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
