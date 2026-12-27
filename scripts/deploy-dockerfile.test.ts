import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
interface Manifest {
	name: string
	packageManager?: string
	scripts?: Record<string, string>
	dependencies?: Record<string, string>
	peerDependencies?: Record<string, string>
}
const readManifest = (directory: string): Manifest => JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))

/** Los proyectos con `package.json` de un grupo del workspace (`apps` o `packages`). */
function projectsIn(group: string) {
	return readdirSync(join(root, group))
		.map((name) => join(root, group, name))
		.filter((directory) => existsSync(join(directory, 'package.json')))
}

/** Los paquetes de `modules` en `meeko.config.ts`, sin subrutas: `@meekojs/icon/module` es `@meekojs/icon`. */
function configuredModules(app: string) {
	const config = readFileSync(join(app, 'meeko.config.ts'), 'utf8')
	const list = /\bmodules:\s*\[([^\]]*)\]/.exec(config)?.[1] ?? ''
	return [...list.matchAll(/['"]([^'"]+)['"]/g)].map(([, specifier]) =>
		specifier!
			.split('/')
			.slice(0, specifier!.startsWith('@') ? 2 : 1)
			.join('/'),
	)
}

/** Los paquetes del workspace, con su manifiesto, por nombre. */
const workspace = new Map(projectsIn('packages').map((directory) => [readManifest(directory).name, readManifest(directory)]))

/** Lo que una app necesita construido: sus `modules` y sus dependencias del workspace, transitivas. */
function packagesToBuild(app: string) {
	const required = new Set<string>()
	const manifest = readManifest(app)
	const pending = [...configuredModules(app), ...Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })]
	while (pending.length > 0) {
		const name = pending.pop()!
		const dependency = workspace.get(name)
		if (!dependency || required.has(name)) continue
		required.add(name)
		pending.push(...Object.keys({ ...dependency.dependencies, ...dependency.peerDependencies }))
	}
	return [...required].filter((name) => workspace.get(name)?.scripts?.build)
}

/** Los `--filter` de la orden que construye los paquetes en el paso `workspace` de `deploy/Dockerfile`. */
function dockerfileFilters() {
	const dockerfile = readFileSync(join(root, 'deploy', 'Dockerfile'), 'utf8')
	const command = /^RUN bun run (--filter .*) build$/m.exec(dockerfile)?.[1]
	assert.ok(command, 'deploy/Dockerfile ya no construye los paquetes con `bun run --filter … build`: revisa esta prueba')
	return new Set([...command.matchAll(/--filter\s+(\S+)/g)].map(([, name]) => name))
}

/**
 * `meeko build` carga cada módulo desde su `dist`, que la imagen no copia: `**\/dist` está fuera del
 * contexto. Un paquete que falta en los filtros solo se descubre al construir la imagen en el pipeline.
 */
test('deploy/Dockerfile construye todos los paquetes del workspace que cargan o necesitan las apps', () => {
	const filters = dockerfileFilters()
	const apps = projectsIn('apps').filter((directory) => existsSync(join(directory, 'meeko.config.ts')))
	assert.ok(apps.length > 0, 'el recorrido no encontró ninguna app: revisa la prueba')
	for (const app of apps) {
		const required = packagesToBuild(app)
		assert.ok(required.includes('@meekojs/meeko'), `${readManifest(app).name}: el recorrido no encontró el núcleo: revisa la prueba`)
		const missing = required.filter((name) => !filters.has(name))
		assert.deepEqual(missing, [], `${readManifest(app).name} necesita estos paquetes construidos, y faltan en los filtros de deploy/Dockerfile`)
	}
})

test('deploy/Dockerfile usa la versión de Bun de packageManager', () => {
	const dockerfile = readFileSync(join(root, 'deploy', 'Dockerfile'), 'utf8')
	const versions = [...dockerfile.matchAll(/^ARG \w+=oven\/bun:([\d.]+)(?:-slim)?$/gm)].map(([, version]) => `bun@${version}`)
	assert.deepEqual(versions, [readManifest(root).packageManager, readManifest(root).packageManager])
})

/** Las instrucciones de la etapa `name` de `deploy/Dockerfile`, hasta la siguiente `FROM`. */
function dockerfileStage(name: string) {
	const dockerfile = readFileSync(join(root, 'deploy', 'Dockerfile'), 'utf8')
	const stage = new RegExp(`^FROM \\S+ AS ${name}\\n([\\s\\S]*?)(?=^FROM |(?![\\s\\S]))`, 'm').exec(dockerfile)?.[1]
	assert.ok(stage, `deploy/Dockerfile no tiene la etapa ${name}: revisa esta prueba`)
	return stage
}

/**
 * Sin `MEEKO_MONITORING_RELEASE`, los errores llegan al dashboard sin versión y no se sabe si son
 * anteriores al despliegue que los corrige (#533). La imagen la fija con el commit que construye.
 */
test('las imágenes que sirven una app fijan MEEKO_MONITORING_RELEASE con la revisión que construye build-images.sh', () => {
	for (const stage of ['web', 'dashboard']) {
		const instructions = dockerfileStage(stage)
		assert.match(instructions, /^ARG REVISION$/m, stage)
		assert.match(instructions, /^ENV MEEKO_MONITORING_RELEASE=\$\{REVISION\}$/m, stage)
	}
	assert.match(readFileSync(join(root, 'deploy', 'build-images.sh'), 'utf8'), /--build-arg "REVISION=\$revision"/)
})
