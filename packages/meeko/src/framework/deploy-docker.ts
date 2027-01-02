import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import { packageManagerCommands, type PackageManagerName, parsePackageManager } from '../package-managers'
import { checkoutAction, setupBunAction, setupNodeAction, setupPnpmAction } from '../supply-chain'

/** Package managers whose lockfile the generated Dockerfile and workflow know how to install. */
type DockerPackageManager = Exclude<PackageManagerName, 'yarn'>

/** Lockfiles that show each manager, in the order that decides when a project has several. */
const dockerLockfiles: readonly (readonly [DockerPackageManager, string])[] = [
	['pnpm', 'pnpm-lock.yaml'],
	['npm', 'package-lock.json'],
	['bun', 'bun.lock'],
	['bun', 'bun.lockb'],
]

/** Version of Bun of the image and the CI when `package.json` does not declare one: the one Meeko is built with. */
export const dockerBunVersion = '1.5.0'

/** Path of the liveness endpoint the generated `HEALTHCHECK` asks. */
export const dockerHealthPath = '/healthz'

/** Port the generated image listens on (`MEEKO_PORT`); the `HEALTHCHECK` follows the variable. */
const dockerPort = 3000

/**
 * Script of the `HEALTHCHECK`: exits with 0 only for a 200. With several public origins, the server
 * refuses 127.0.0.1 with a 421 before any middleware, so it names a declared host: the main origin or the first
 * of the list, with a label in place of the wildcard. A blank variable is a missing one. `node:http`, because `fetch` may not set `Host`.
 */
const healthCheckScript = [
	`const env = (name) => (process.env[name] || '').trim()`,
	`const origin = env('MEEKO_PUBLIC_ORIGIN') || env('MEEKO_PUBLIC_ORIGINS').match(/[^\\s,]+/)?.[0]`,
	`const headers = origin ? { host: new URL(origin.replace('*.', 'healthz.')).host } : {}`,
	`require('node:http').get({ host: '127.0.0.1', port: env('MEEKO_PORT') || ${dockerPort}, path: '${dockerHealthPath}', headers }, (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))`,
].join('; ')

/** Build argument and variable that carry the commit the image was built from. Not a secret. */
const commitVariable = 'COMMIT_SHA'

/** Options of {@link writeDockerDeployment}. */
export interface DockerDeploymentOptions {
	/** `server.adapter` of the project: with `'bun'` the image runs `.meeko/output/bun` on Bun; otherwise Node serves it. */
	readonly adapter?: string | undefined
}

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
	/** Whether the image and the CI install exactly what the lockfile says. */
	readonly frozen: boolean
	readonly lockfile: string
	/** The Bun that `package.json` declares, or {@link dockerBunVersion}. */
	readonly bunVersion: string
	readonly declaredBunVersion: boolean
	/** Whether the image runs the output of the Bun adapter. */
	readonly bunServer: boolean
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
async function readProjectFacts(root: string, options: DockerDeploymentOptions, warnings: string[]): Promise<ProjectFacts> {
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
	const declared = parsePackageManager(manifest.packageManager)
	const known = declared && declared.name !== 'yarn' ? declared.name : undefined
	const locked = dockerLockfiles.filter(([, file]) => has(file))
	const own = locked.find(([name]) => name === known)
	const manager: DockerPackageManager = own?.[0] ?? locked[0]?.[0] ?? known ?? 'npm'
	if (has('yarn.lock') && manager !== 'bun') throw new Error('El generador de Docker sólo conoce npm, pnpm y Bun, y el proyecto tiene yarn.lock')
	const found = locked.find(([name]) => name === manager)?.[1]
	const lockfile = found ?? packageManagerCommands({ name: manager }).lockfile
	// Bun is always frozen: a new project has no bun.lock until its first install, and the image must use it.
	const frozen = found !== undefined || manager === 'bun'
	if (!found) {
		warnings.push(manager === 'bun' ? `todavía no existe ${lockfile}: ejecuta bun install y súbelo antes de construir la imagen, que instala exactamente lo que dice` : `No existe ${lockfile}: el Dockerfile instala sin congelar versiones; ejecuta ${manager} install, súbelo y cambia el comando por su forma con lockfile`)
	}
	if (manager === 'pnpm' && typeof manifest.packageManager !== 'string') warnings.push('package.json no tiene packageManager: corepack no sabrá qué versión de pnpm usar; añádelo (pnpm@x.y.z)')
	if (declared?.name === 'yarn') warnings.push(`el proyecto usa yarn, que el generador de Docker no conoce: la imagen y el CI instalan con ${manager}`)
	else if (declared && declared.name !== manager) warnings.push(`package.json declara ${declared.name}, pero por su lockfile la imagen y el CI instalan con ${manager}`)
	const { adapter } = options
	if (adapter !== undefined && adapter !== 'node' && adapter !== 'bun') warnings.push(`el proyecto usa el adaptador ${adapter}, y la imagen sólo sirve las salidas de node y bun: el build de la imagen fallará`)
	const declaredBunVersion = declared?.name === 'bun' && declared.version !== undefined
	const configFiles = { npm: ['pnpm-workspace.yaml', '.npmrc'], pnpm: ['pnpm-workspace.yaml', '.npmrc'], bun: ['bunfig.toml', '.npmrc'] }[manager]
	const installFiles = ['package.json', ...(frozen ? [lockfile] : []), ...configFiles.filter(has)]
	return {
		manager,
		frozen,
		lockfile,
		bunVersion: (declaredBunVersion && declared.version) || dockerBunVersion,
		declaredBunVersion,
		bunServer: options.adapter === 'bun',
		scripts,
		installFiles,
		migrations: has('migrations'),
		runtime: has('server/runtime.ts'),
	}
}

/** Comments a block out, keeping its indentation. */
function commentOut(block: string): string {
	return block
		.split('\n')
		.map((line) => (line.trim() === '' ? line : line.replace(/^(\s*)/, '$1# ')))
		.join('\n')
}

/** What each manager needs to install inside the image. */
const imageInstall: Readonly<Record<DockerPackageManager, { readonly production: string; readonly cache: string; readonly flags: string; readonly base: string; readonly install: string }>> = {
	npm: { production: ' --omit=dev', cache: '--mount=type=cache,target=/root/.npm ', flags: '', base: '', install: '' },
	pnpm: {
		production: ' --prod',
		cache: '--mount=type=cache,id=pnpm-store,target=/pnpm/store ',
		flags: ' --store-dir /pnpm/store',
		base: '# The version of pnpm is the packageManager of package.json.\nENV PNPM_HOME=/pnpm\nENV PATH=$PNPM_HOME:$PATH\nENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0\nRUN corepack enable\n',
		install: '',
	},
	// Bun only installs here; meeko build runs on Node, so the stages copy its binary into the Node image.
	bun: { production: ' --production', cache: '--mount=type=cache,target=/root/.bun/install/cache ', flags: '', base: '', install: 'COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun\n' },
}

/** Dockerfile of the project: dependencies, build, and a slim runtime with only what the server reads. */
function dockerfile(facts: ProjectFacts): string {
	const commands = packageManagerCommands({ name: facts.manager })
	const tool = imageInstall[facts.manager]
	const install = facts.frozen ? commands.frozenInstall : commands.install
	const copyInstallFiles = `${tool.install}COPY ${facts.installFiles.join(' ')} ./`
	const migrations = facts.migrations ? 'COPY --from=build /app/migrations ./migrations' : '# Copy here what the app reads while it runs and the build output does not have (migrations, templates, data):\n# COPY --from=build /app/migrations ./migrations'
	const bunImage = facts.manager === 'bun' || facts.bunServer
	const target = facts.bunServer ? { name: 'Bun', entry: '.meeko/output/bun/index.js' } : { name: 'Node', entry: '.meeko/output/node/index.mjs' }
	const binary = facts.bunServer ? 'bun' : 'node'
	const start = facts.bunServer ? `["bun", "${target.entry}"]` : '["node_modules/.bin/meeko", "start", "."]'
	return `# syntax=docker/dockerfile:1.7
#
# Production image written by \`meeko init --deploy docker\`. Build it from the root of the project:
#
#   docker build --build-arg ${commitVariable}=$(git rev-parse HEAD) -t mi-app .
#   docker run --rm -p ${dockerPort}:${dockerPort} --env-file .env mi-app
#
# No secrets, in the image (.dockerignore leaves out .env*) or in the build arguments. The configuration
# (DATABASE_URL, MEEKO_PUBLIC_ORIGIN, MEEKO_REDIS_URL...) comes in when the container runs.

ARG NODE_IMAGE=node:24-bookworm-slim
${bunImage ? `ARG BUN_IMAGE=oven/bun:${facts.bunVersion}-slim\n` : ''}
# ---------------------------------------------------------------------------------------------------
${bunImage ? 'FROM ${BUN_IMAGE} AS bun\n' : ''}FROM \${NODE_IMAGE} AS base
WORKDIR /app
${tool.base}
# ---------------------------------------------------------------------------------------------------
# Every dependency, to build.
FROM base AS deps
${copyInstallFiles}
RUN ${tool.cache}${install}${tool.flags}

# Only the production ones, to run: the server imports @meekojs/meeko and what the app leaves external.
FROM base AS production-deps
${copyInstallFiles}
RUN ${tool.cache}${install}${tool.production}${tool.flags}

# ---------------------------------------------------------------------------------------------------
# meeko build checks the project and writes the output for ${target.name} in ${dirname(target.entry)}.
FROM deps AS build
COPY . .
RUN node_modules/.bin/meeko build . && test -f ${target.entry}

# ---------------------------------------------------------------------------------------------------
FROM ${facts.bunServer ? 'bun' : 'base'} AS runtime
${facts.bunServer ? 'WORKDIR /app\n' : ''}ARG ${commitVariable}=unknown
ENV NODE_ENV=production \\
	MEEKO_HOST=0.0.0.0 \\
	MEEKO_PORT=${dockerPort} \\
	${commitVariable}=\${${commitVariable}}
LABEL org.opencontainers.image.revision=\${${commitVariable}}
# Everything belongs to root and is read-only for the process: the server does not write to disk.
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/.meeko/output ./.meeko/output
${migrations}
USER ${binary}
EXPOSE ${dockerPort}
# ${dockerHealthPath} (server/middleware/00-healthz.ts) answers 200 while the process serves. It asks 127.0.0.1 and not
# localhost, which can resolve to ::1 while the server listens on IPv4. ${target.name} itself asks: nothing else to install.
# With several public origins it sends the Host of MEEKO_PUBLIC_ORIGIN, or of the first of MEEKO_PUBLIC_ORIGINS, because the
# server refuses any other with 421. If only server/runtime.ts lists them, define MEEKO_PUBLIC_ORIGIN with one of them.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \\
	CMD [${[binary, '-e', healthCheckScript].map((part) => JSON.stringify(part)).join(', ')}]
# Exec form: ${target.name} is PID 1, gets the SIGTERM of Docker and closes the open connections before it exits.
CMD ${start}
`
}

/** Everything that must stay out of the build context: dependencies and outputs the image rebuilds, VCS, and any .env. */
const dockerignore = `# Left out of the build context: what the image generates again, version control and secrets.
# Any .env stays out; .env.example stays in because it has no values.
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
	const { run, exec, frozenInstall, install } = packageManagerCommands({ name: facts.manager })
	const setup = {
		npm: '',
		pnpm: `      - uses: ${setupPnpmAction}\n`,
		// Without a version in package.json, setup-bun would take the latest one.
		bun: `      - uses: ${setupBunAction}\n${facts.declaredBunVersion ? '' : `        with:\n          bun-version: ${facts.bunVersion}\n`}`,
	}[facts.manager]
	// setup-node has no cache for Bun, and caches the others only with their lockfile.
	const cache = facts.frozen && facts.manager !== 'bun' ? `          cache: ${facts.manager}\n` : ''
	const steps = [
		['Check types and components', 'check'],
		['Lint', 'lint'],
		['Test', 'test'],
	]
		.filter(([, script]) => facts.scripts.has(script!))
		.map(([name, script]) => `      - name: ${name}\n        run: ${run(script!)}\n`)
		.join('')
		// Static and offline: it fails the job on a high or medium finding.
		.concat(`      - name: Review the security of the project\n        run: ${exec('meeko doctor --security')}\n`)
	const smoke = `      # Starts the image and waits until its HEALTHCHECK says it is healthy. If the app needs variables to
      # start (DATABASE_URL, MEEKO_REDIS_URL...), pass them here with \`--env\` from the secrets of the repository.
      - name: Check that it starts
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
          echo "The image did not become healthy: $status" >&2
          exit 1
`
	// Without server/runtime.ts, production refuses to start without a session store: the check would be red from day one.
	const smokeStep = facts.runtime ? smoke : `      # Off: without server/runtime.ts, Meeko needs MEEKO_REDIS_URL in production (or sessions: false in\n      # server/runtime.ts). Turn it on once the app starts with the configuration you pass here.\n${commentOut(smoke)}`
	return `name: CI

# Written by \`meeko init --deploy docker\`. Checks the project and builds the image, tagged with the SHA.
# The image is only published to GHCR from the main branch.

on:
  push:
    branches: [main]
  pull_request:

# A new commit replaces the running checks of the same branch or pull request.
concurrency:
  group: ci-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  verify:
    name: Verify
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: ${checkoutAction}
        with:
          persist-credentials: false
${setup}      - uses: ${setupNodeAction}
        with:
          node-version: '24'
${cache}      - name: Install dependencies
        run: ${facts.frozen ? frozenInstall : install}
${steps}
  image:
    name: Image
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
      # The SHA identifies the image: there is no \`latest\` tag that can change unnoticed. It is the commit of the checkout.
      - name: Build the image
        env:
          REPOSITORY: \${{ github.repository }}
          COMMIT: \${{ github.sha }}
        run: |
          image="ghcr.io/\${REPOSITORY,,}"
          echo "IMAGE=$image" >> "$GITHUB_ENV"
          docker build --build-arg ${commitVariable}="$COMMIT" --tag "$image:$COMMIT" .
${smokeStep}      - name: Publish to GHCR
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
export async function writeDockerDeployment(directory: string, options: DockerDeploymentOptions = {}): Promise<DockerDeploymentResult> {
	const root = resolve(directory)
	const warnings: string[] = []
	const facts = await readProjectFacts(root, options, warnings)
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
