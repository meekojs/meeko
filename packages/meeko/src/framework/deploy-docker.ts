import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

/** Package managers whose lockfile the generated Dockerfile and workflow know how to install. */
type DockerPackageManager = 'npm' | 'pnpm'

/** Path of the liveness endpoint the generated `HEALTHCHECK` asks. */
export const dockerHealthPath = '/healthz'

/** Port the generated image listens on (`MEEKO_PORT`); the `HEALTHCHECK` follows the variable. */
const dockerPort = 3000

/** Build argument and variable that carry the commit the image was built from. Not a secret. */
const commitVariable = 'COMMIT_SHA'

/** Pinned like the workflows of this repository: the commit is what runs, the comment is for people. */
const checkoutAction = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1'
const setupNodeAction = 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0'
const setupPnpmAction = 'pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1'

/** Result of {@link writeDockerDeployment}: what it wrote and what it left alone. */
export interface DockerDeploymentResult {
	/** Files created, relative to the project. */
	readonly created: readonly string[]
	/** Files that already existed and were not touched, relative to the project. */
	readonly skipped: readonly string[]
	/** Things to review by hand, in Spanish. */
	readonly warnings: readonly string[]
}

interface ProjectFacts {
	readonly manager: DockerPackageManager
	readonly hasLockfile: boolean
	readonly scripts: ReadonlySet<string>
	/** Files next to package.json that the dependency install reads. */
	readonly installFiles: readonly string[]
	readonly migrations: boolean
	/** Whether the app declares its own server runtime (sessions, services); without it production needs MEEKO_REDIS_URL. */
	readonly runtime: boolean
}

/** Whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Reads package.json and the files that decide how the image installs dependencies. */
async function readProjectFacts(root: string, warnings: string[]): Promise<ProjectFacts> {
	let manifest: unknown
	try {
		manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') throw new Error(`No hay package.json en ${root}: crea el proyecto con meeko init-framework <directorio> --deploy docker`, { cause: error })
		throw new Error(`package.json no válido en ${root}`, { cause: error })
	}
	if (!isRecord(manifest)) throw new Error(`package.json no válido en ${root}`)
	const dependencies = manifest.dependencies
	if (!isRecord(dependencies) || !('@meekojs/meeko' in dependencies)) {
		throw new Error('@meekojs/meeko debe estar en dependencies, no en devDependencies: la imagen instala sólo las de producción y meeko start las necesita')
	}
	const scripts = new Set(isRecord(manifest.scripts) ? Object.keys(manifest.scripts) : [])
	const has = (file: string): boolean => existsSync(join(root, file))
	for (const lockfile of ['yarn.lock', 'bun.lock', 'bun.lockb']) {
		if (has(lockfile)) throw new Error(`El generador de Docker sólo conoce npm y pnpm, y el proyecto tiene ${lockfile}`)
	}
	const manager: DockerPackageManager = has('pnpm-lock.yaml') || (!has('package-lock.json') && typeof manifest.packageManager === 'string' && manifest.packageManager.startsWith('pnpm@')) ? 'pnpm' : 'npm'
	const lockfile = manager === 'pnpm' ? 'pnpm-lock.yaml' : 'package-lock.json'
	const hasLockfile = has(lockfile)
	if (!hasLockfile) warnings.push(`No existe ${lockfile}: el Dockerfile instala sin congelar versiones; ejecuta ${manager} install, súbelo y cambia el comando por su forma con lockfile`)
	if (manager === 'pnpm' && typeof manifest.packageManager !== 'string') warnings.push('package.json no tiene packageManager: corepack no sabrá qué versión de pnpm usar; añádelo (pnpm@x.y.z)')
	const installFiles = ['package.json', ...(hasLockfile ? [lockfile] : []), ...['pnpm-workspace.yaml', '.npmrc'].filter(has)]
	return { manager, hasLockfile, scripts, installFiles, migrations: has('migrations'), runtime: has('server/runtime.ts') }
}

/** Comments a block out, keeping its indentation. */
function commentOut(block: string): string {
	return block
		.split('\n')
		.map((line) => (line.trim() === '' ? line : line.replace(/^(\s*)/, '$1# ')))
		.join('\n')
}

/** Dockerfile of the project: dependencies, build, and a slim runtime with only what `meeko start` reads. */
function dockerfile(facts: ProjectFacts): string {
	const pnpm = facts.manager === 'pnpm'
	const install = pnpm ? (facts.hasLockfile ? 'pnpm install --frozen-lockfile' : 'pnpm install') : facts.hasLockfile ? 'npm ci' : 'npm install'
	const production = `${install}${pnpm ? ' --prod' : ' --omit=dev'}`
	const cacheMount = pnpm ? '--mount=type=cache,id=pnpm-store,target=/pnpm/store ' : '--mount=type=cache,target=/root/.npm '
	const setup = pnpm ? '# pnpm sale de `packageManager` del package.json.\nENV PNPM_HOME=/pnpm\nENV PATH=$PNPM_HOME:$PATH\nENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0\nRUN corepack enable\n' : ''
	const storeDir = pnpm ? ' --store-dir /pnpm/store' : ''
	const copyInstallFiles = `COPY ${facts.installFiles.join(' ')} ./`
	const migrations = facts.migrations ? 'COPY --from=build /app/migrations ./migrations' : '# Lo que la app lee en tiempo de ejecución y no está en la salida del build (migraciones, plantillas, datos) hay que copiarlo\n# aquí, p. ej.: COPY --from=build /app/migrations ./migrations'
	return `# syntax=docker/dockerfile:1.7
#
# Imagen de producción generada por \`meeko init --deploy docker\`. Se construye desde la raíz del proyecto:
#
#   docker build --build-arg ${commitVariable}=$(git rev-parse HEAD) -t mi-app .
#   docker run --rm -p ${dockerPort}:${dockerPort} --env-file .env mi-app
#
# Sin secretos: ni en la imagen (.dockerignore deja fuera .env*) ni en los argumentos de build. La
# configuración (DATABASE_URL, MEEKO_PUBLIC_ORIGIN, MEEKO_REDIS_URL…) entra al ejecutar el contenedor.

ARG NODE_IMAGE=node:24-bookworm-slim

# ---------------------------------------------------------------------------------------------------
FROM \${NODE_IMAGE} AS base
WORKDIR /app
${setup}
# ---------------------------------------------------------------------------------------------------
# Todas las dependencias, para construir.
FROM base AS deps
${copyInstallFiles}
RUN ${cacheMount}${install}${storeDir}

# Sólo las de producción, para ejecutar: meeko start importa @meekojs/meeko y lo que la app deje externo.
FROM base AS production-deps
${copyInstallFiles}
RUN ${cacheMount}${production}${storeDir}

# ---------------------------------------------------------------------------------------------------
# meeko build comprueba el proyecto y escribe la salida de Node en .meeko/output/node.
FROM deps AS build
COPY . .
RUN node_modules/.bin/meeko build . && test -f .meeko/output/node/index.mjs

# ---------------------------------------------------------------------------------------------------
FROM base AS runtime
ARG ${commitVariable}=unknown
ENV NODE_ENV=production \\
	MEEKO_HOST=0.0.0.0 \\
	MEEKO_PORT=${dockerPort} \\
	${commitVariable}=\${${commitVariable}}
LABEL org.opencontainers.image.revision=\${${commitVariable}}
# Todo pertenece a root y es de sólo lectura para el proceso: el servidor no escribe en disco.
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/.meeko/output ./.meeko/output
${migrations}
USER node
EXPOSE ${dockerPort}
# ${dockerHealthPath} (server/middleware/00-healthz.ts) responde 200 mientras el proceso atiende. 127.0.0.1 y no
# localhost: localhost puede resolver a ::1 y el servidor escucha en IPv4. No hace falta instalar nada: lo hace el propio Node.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \\
	CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.MEEKO_PORT || ${dockerPort}) + '${dockerHealthPath}').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Forma exec: Node es el PID 1, recibe el SIGTERM de Docker y cierra las conexiones en curso antes de salir.
CMD ["node_modules/.bin/meeko", "start", "."]
`
}

/** Everything that must stay out of the build context: dependencies and outputs the image rebuilds, VCS, and any .env. */
const dockerignore = `# Contexto de build del Dockerfile: lo que la imagen vuelve a generar, el control de versiones y los
# secretos. Cualquier .env queda fuera; .env.example se queda porque no lleva valores.
.git
.github
**/node_modules
**/.meeko
**/dist
**/coverage
**/.vite
**/*.tsbuildinfo
.env*
!.env.example
Dockerfile
.dockerignore
*.log
`

/** Health middleware: the one route the image's HEALTHCHECK asks, answered before anything else. */
const healthMiddleware = `import { defineServerMiddleware } from '@meekojs/meeko/server'

// GET/HEAD ${dockerHealthPath} for the HEALTHCHECK of the Docker image: 200 while the process serves, with no body
// that depends on a database or on the session. It runs first (00-) so that no other middleware can block it.
export default defineServerMiddleware((request, next) => {
	const { pathname } = new URL(request.url)
	if (pathname !== '${dockerHealthPath}' || (request.method !== 'GET' && request.method !== 'HEAD')) return next(request)
	return new Response(request.method === 'HEAD' ? null : 'ok', { status: 200, headers: { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' } })
})
`

/** CI workflow: the project's own scripts (only those that exist), then the image tagged with the commit. */
function workflow(facts: ProjectFacts): string {
	const pnpm = facts.manager === 'pnpm'
	const run = (script: string): string => (pnpm ? `pnpm run ${script}` : `npm run ${script}`)
	const steps = [
		['Comprobar tipos y componentes', 'check'],
		['Lint', 'lint'],
		['Pruebas', 'test'],
	]
		.filter(([, script]) => facts.scripts.has(script!))
		.map(([name, script]) => `      - name: ${name}\n        run: ${run(script!)}\n`)
		.join('')
		// Static and offline: it fails the job on a high or medium finding.
		.concat(`      - name: Revisión de seguridad\n        run: ${pnpm ? 'pnpm exec' : 'npx'} meeko doctor --security\n`)
	const smoke = `      # Arranca la imagen y espera a que su HEALTHCHECK la dé por sana. Si la app exige variables para
      # arrancar (DATABASE_URL, MEEKO_REDIS_URL…), pásalas aquí con \`--env\` desde los secretos del repositorio.
      - name: Comprobar que arranca
        env:
          COMMIT: \${{ github.sha }}
        run: |
          docker run --detach --name app "$IMAGE:$COMMIT"
          for _ in $(seq 1 30); do
            status="$(docker inspect --format '{{.State.Health.Status}}' app)"
            [ "$status" = healthy ] && exit 0
            sleep 2
          done
          docker logs app
          echo "La imagen no pasó a healthy: $status" >&2
          exit 1
`
	// Without server/runtime.ts, production refuses to start without a session store: the check would be red from day one.
	const smokeStep = facts.runtime ? smoke : `      # Desactivado: sin server/runtime.ts, Meeko en producción exige MEEKO_REDIS_URL (o sessions: false en\n      # server/runtime.ts). Actívalo cuando la app arranque con la configuración que le pases aquí.\n${commentOut(smoke)}`
	return `name: CI

# Generado por \`meeko init --deploy docker\`. Comprueba el proyecto y construye la imagen etiquetada con el SHA.
# La imagen sólo se publica en GHCR desde la rama principal.

on:
  push:
    branches: [main]
  pull_request:

# Un nuevo commit sustituye las comprobaciones anteriores de la misma rama o PR.
concurrency:
  group: ci-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  verify:
    name: Verificación
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: ${checkoutAction}
        with:
          persist-credentials: false
${pnpm ? `      - uses: ${setupPnpmAction}\n` : ''}      - uses: ${setupNodeAction}
        with:
          node-version: '24'
${facts.hasLockfile ? `          cache: ${facts.manager}\n` : ''}      - name: Instalar dependencias
        run: ${facts.hasLockfile ? (pnpm ? 'pnpm install --frozen-lockfile' : 'npm ci') : `${facts.manager} install`}
${steps}
  image:
    name: Imagen
    needs: verify
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    permissions:
      contents: read
      packages: write
    steps:
      - uses: ${checkoutAction}
        with:
          persist-credentials: false
      # El SHA identifica la imagen: no hay tag \`latest\` que cambie sin que se note. Es el commit del checkout.
      - name: Construir la imagen
        env:
          REPOSITORY: \${{ github.repository }}
          COMMIT: \${{ github.sha }}
        run: |
          image="ghcr.io/\${REPOSITORY,,}"
          echo "IMAGE=$image" >> "$GITHUB_ENV"
          docker build --build-arg ${commitVariable}="$COMMIT" --tag "$image:$COMMIT" .
${smokeStep}      - name: Publicar en GHCR
        if: github.event_name == 'push' && github.ref == 'refs/heads/main'
        env:
          GITHUB_TOKEN: \${{ github.token }}
          ACTOR: \${{ github.actor }}
          COMMIT: \${{ github.sha }}
        run: |
          printf '%s' "$GITHUB_TOKEN" | docker login ghcr.io --username "$ACTOR" --password-stdin
          docker push "$IMAGE:$COMMIT"
`
}

/**
 * Writes the Docker deployment of a Meeko framework project: `Dockerfile`, `.dockerignore`, the CI
 * workflow and the health middleware. A file that already exists is reported and left untouched, so
 * it works for a new project and for one that has been running for a while.
 */
export async function writeDockerDeployment(directory: string): Promise<DockerDeploymentResult> {
	const root = resolve(directory)
	const warnings: string[] = []
	const facts = await readProjectFacts(root, warnings)
	const files: Readonly<Record<string, string>> = {
		Dockerfile: dockerfile(facts),
		'.dockerignore': dockerignore,
		'.github/workflows/ci.yml': workflow(facts),
		'server/middleware/00-healthz.ts': healthMiddleware,
	}
	const created: string[] = []
	const skipped: string[] = []
	for (const [filename, content] of Object.entries(files)) {
		const path = join(root, filename)
		await mkdir(dirname(path), { recursive: true })
		try {
			await writeFile(path, content, { encoding: 'utf8', flag: 'wx' })
			created.push(filename)
		} catch (error) {
			if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
			skipped.push(filename)
		}
	}
	if (!facts.runtime) warnings.push('sin server/runtime.ts, la imagen no arranca en producción hasta que definas MEEKO_REDIS_URL (o sessions: false en server/runtime.ts); la comprobación de arranque del CI queda comentada')
	if (skipped.includes('server/middleware/00-healthz.ts')) warnings.push(`server/middleware/00-healthz.ts ya existía: comprueba que responde 200 en ${dockerHealthPath}, que es lo que pregunta el HEALTHCHECK`)
	return { created, skipped, warnings }
}

/** Text the CLI prints after {@link writeDockerDeployment}. */
export function formatDockerDeployment(result: DockerDeploymentResult): string {
	const lines = [...result.created.map((file) => `Creado ${file}`), ...result.skipped.map((file) => `Ya existe ${file}: no se toca`), ...result.warnings.map((warning) => `Aviso: ${warning}`)]
	return `${lines.join('\n')}\n`
}
