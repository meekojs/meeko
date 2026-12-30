// Construye la imagen que genera `meeko init --deploy docker` con el núcleo recién empaquetado, la arranca, comprueba
// que responde 200 y que `docker stop` la detiene bien. Las pruebas sólo comparan el texto del `Dockerfile`: un
// usuario que no existe, una ruta que cambia en la imagen base o un permiso sólo se ven al construirla.
//
// Uso: bun scripts/docker-template-smoke.ts [--manager npm|bun] [--prepare-only] [--keep]
//   --manager       con qué se instala: `npm` sirve con Node (por defecto) y `bun` con el adaptador Bun.
//   --prepare-only  genera el proyecto, su lockfile y los archivos de Docker sin usar Docker.
//   --keep          conserva la carpeta temporal, que también muestra.
// Termina con código 1 si falla un paso.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { childEnv, lastLine, leafName, run, runMain, StepError, withTemporaryDirectory } from './process-utils.ts'

const workspace = fileURLToPath(new URL('../', import.meta.url))
/** Nombre del tarball dentro del proyecto generado. */
const tarball = 'meeko.tgz'
/** El puerto de la imagen, publicado sólo en la interfaz local. */
const port = 3000

/** Sustituye todas las apariciones de `pattern`, que tiene que estar: un cambio de la plantilla no pasa en silencio. */
function edit(file: string, pattern: RegExp, replacement: string) {
	const content = readFileSync(file, 'utf8')
	if (!content.match(pattern)) throw new StepError(`${leafName(file)} no tiene ${pattern}: revisa scripts/docker-template-smoke.ts`)
	writeFileSync(file, content.replace(pattern, replacement))
}

/** Crea con el núcleo empaquetado un proyecto con su lockfile y sus archivos de Docker, y devuelve su carpeta. */
function prepare(work: string, manager: 'npm' | 'bun') {
	const packed = lastLine(run('bun', ['pm', 'pack', '--quiet', '--destination', work], { cwd: join(workspace, 'packages/meeko'), capture: true, failure: 'No se pudo empaquetar @meekojs/meeko' }))
	if (!packed) throw new StepError('bun pm pack no dijo el nombre del tarball')
	const archive = join(work, leafName(packed))
	// La orden que genera el proyecto también es la del tarball, instalada como la instalaría cualquiera.
	const tool = join(work, 'tool')
	mkdirSync(tool)
	writeFileSync(join(tool, 'package.json'), '{ "private": true }\n')
	run('npm', ['install', '--no-audit', '--no-fund', archive], { cwd: tool, failure: 'No se pudo instalar el tarball' })
	const meeko = join(tool, 'node_modules/@meekojs/meeko/bin/meeko.js')
	const { packageManager } = JSON.parse(readFileSync(join(workspace, 'package.json'), 'utf8')) as { packageManager: string }
	const env = childEnv({ npm_config_user_agent: manager === 'bun' ? packageManager.replace('@', '/') : 'npm/11.0.0' })

	const app = join(work, 'app')
	run('node', [meeko, 'init-framework', app], { cwd: work, env, failure: 'No se pudo crear el proyecto' })
	copyFileSync(archive, join(app, tarball))
	edit(join(app, 'package.json'), /("@meekojs\/meeko": )"[^"]+"/, `$1"file:./${tarball}"`)
	if (manager === 'bun') edit(join(app, 'meeko.config.ts'), /adapter: 'node'/, "adapter: 'bun'")
	run(manager, ['install'], { cwd: app, env, failure: `No se pudieron instalar las dependencias con ${manager}` })
	run('node', [meeko, 'init', '--deploy', 'docker'], { cwd: app, env, failure: 'No se pudieron escribir los archivos de Docker' })
	// El núcleo sin publicar no está en el registro: cada etapa necesita el tarball antes de instalar.
	edit(join(app, 'Dockerfile'), /^WORKDIR \/app$/gm, `WORKDIR /app\nCOPY ${tarball} ./`)
	return app
}

const inspect = (container: string, format: string) => run('docker', ['inspect', '--format', format, container], { capture: true, failure: `No se pudo inspeccionar ${container}` }).trim()

/** Construye la imagen, la arranca y la detiene. */
async function exercise(app: string, manager: 'npm' | 'bun') {
	const name = `meeko-template-${manager}`
	run('docker', ['build', '--build-arg', 'COMMIT_SHA=smoke', '--tag', name, '.'], { cwd: app, failure: 'La imagen no se construye' })
	run('docker', ['run', '--detach', '--name', name, '--publish', `127.0.0.1:${port}:${port}`, name], { failure: 'El contenedor no arranca' })
	try {
		// El primer HEALTHCHECK llega a los 15 s.
		let health = ''
		for (let attempt = 0; attempt < 45 && health !== 'healthy'; attempt++) {
			await sleep(2000)
			if (inspect(name, '{{.State.Running}}') !== 'true') throw new StepError('El contenedor se detuvo al arrancar')
			health = inspect(name, '{{.State.Health.Status}}')
		}
		if (health !== 'healthy') throw new StepError(`La imagen no llegó a estar sana: ${health}`)
		const response = await fetch(`http://127.0.0.1:${port}/`)
		if (response.status !== 200) throw new StepError(`La portada responde ${response.status}`)
		// Sin atender SIGTERM, Docker mata el proceso al acabar el plazo (137) o muere por la señal (143).
		run('docker', ['stop', '--time', '20', name], { failure: 'docker stop falló' })
		const code = inspect(name, '{{.State.ExitCode}}')
		if (code !== '0') throw new StepError(`El servidor no se detuvo bien con SIGTERM: código ${code}`)
		console.log(`La imagen con ${manager} se construye, responde y se detiene bien.`)
	} finally {
		run('docker', ['logs', name], { failure: 'No se pudo leer el registro del contenedor' })
		run('docker', ['rm', '--force', name], { failure: 'No se pudo borrar el contenedor' })
	}
}

await runMain(async () => {
	const { values } = parseArgs({ options: { manager: { type: 'string', default: 'npm' }, 'prepare-only': { type: 'boolean' }, keep: { type: 'boolean' } } })
	const { manager } = values
	if (manager !== 'npm' && manager !== 'bun') throw new StepError(`--manager es npm o bun, no ${manager}`)
	await withTemporaryDirectory({ prefix: `meeko-docker-${manager}-`, base: tmpdir(), keep: values.keep === true }, async (work) => {
		if (values.keep) console.log(`Carpeta: ${work}`)
		const app = prepare(work, manager)
		if (!values['prepare-only']) await exercise(app, manager)
	})
})
