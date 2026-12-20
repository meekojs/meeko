import { relative } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'

// The starter lives in the core, where `meeko init-framework` uses it; the build bundles it here.
import { formatDockerDeployment, writeDockerDeployment } from '../../meeko/src/framework/deploy-docker'
import { initFrameworkProject } from '../../meeko/src/framework/init'

/** Directory created when none is given. */
const defaultDirectory = 'meeko-app'

/** Package managers whose `create` command can launch this package. */
const packageManagers = ['pnpm', 'npm', 'yarn', 'bun'] as const
type PackageManager = (typeof packageManagers)[number]

const usage = `Uso: create-meeko [directorio] [--deploy docker]

Crea una aplicación full-stack de Meeko, la misma que \`meeko init-framework\`:

  pnpm create meeko mi-app
  npm create meeko@latest mi-app
  bun create meeko mi-app
  yarn create meeko mi-app

Sin directorio, lo pregunta (por defecto ${defaultDirectory}). El directorio puede no existir, estar
vacío o tener sólo package.json, lockfiles, node_modules, .npmrc o .git.

Opciones:
  --deploy docker   añade el Dockerfile, .dockerignore, el workflow de CI y la ruta /healthz
                    (con npm, tras --: npm create meeko@latest mi-app -- --deploy docker)
  -h, --help        muestra esta ayuda
  -v, --version     muestra la versión
`

/** Options of {@link run}. */
export interface RunOptions {
	/** Version of this package, which is also the version of `@meekojs/meeko` the project pins. */
	version: string
}

/** The package manager that launched the command, from `npm_config_user_agent` (`pnpm/12.14.0 npm/? node/v24…`). */
export function detectPackageManager(userAgent: string | undefined): PackageManager {
	const name = userAgent?.split('/', 1)[0]
	return packageManagers.find((manager) => manager === name) ?? 'npm'
}

/** Commands that start the new project, from the current directory. */
export function nextSteps(target: string, manager: PackageManager, cwd = process.cwd()): string[] {
	const location = relative(cwd, target)
	// Double quotes work the same in POSIX shells, PowerShell and cmd for an ordinary folder name.
	const cd = location === '' ? [] : [`cd ${/^[\w./\\:-]+$/.test(location) ? location : `"${location}"`}`]
	return [...cd, `${manager} install`, `${manager} run dev`]
}

/** Asks for the directory; `undefined` if the user cancels with Ctrl+C or closes the input. */
async function askDirectory(): Promise<string | undefined> {
	const prompt = createInterface({ input: process.stdin, output: process.stdout })
	// Closing the interface leaves a pending question unsettled: only its signal rejects it.
	const cancel = new AbortController()
	prompt.on('SIGINT', () => cancel.abort())
	prompt.on('close', () => cancel.abort())
	try {
		const answer = await prompt.question(`Nombre del proyecto (${defaultDirectory}): `, { signal: cancel.signal })
		return answer.trim() || defaultDirectory
	} catch {
		return undefined
	} finally {
		prompt.close()
	}
}

function fail(message: string, code: number): number {
	process.stderr.write(`create-meeko: ${message}\n`)
	return code
}

/** Runs `create-meeko` with its arguments and returns the exit code. */
export async function run(args: readonly string[], { version }: RunOptions): Promise<number> {
	let parsed
	try {
		parsed = parseArgs({
			args: [...args],
			allowPositionals: true,
			options: { deploy: { type: 'string' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } },
		})
	} catch (error) {
		return fail(`${error instanceof Error ? error.message : String(error)}\n\n${usage}`, 2)
	}
	const { values, positionals } = parsed
	if (values.help) {
		process.stdout.write(usage)
		return 0
	}
	if (values.version) {
		process.stdout.write(`${version}\n`)
		return 0
	}
	if (positionals.length > 1) return fail(`sobra ${positionals.slice(1).join(' ')}: se crea un solo directorio`, 2)
	if (values.deploy !== undefined && values.deploy !== 'docker') return fail(`destino desconocido en --deploy: ${values.deploy} (disponible: docker)`, 2)

	// Without a terminal (CI, a script) nobody can answer: the default directory, as other create-* tools do.
	const directory = positionals[0] ?? (process.stdin.isTTY && process.stdout.isTTY ? await askDirectory() : defaultDirectory)
	if (directory === undefined) return fail('cancelado', 130)
	try {
		const target = await initFrameworkProject(directory, { meekoVersion: version })
		process.stdout.write(`Proyecto creado en ${target}\n`)
		if (values.deploy) process.stdout.write(formatDockerDeployment(await writeDockerDeployment(target)))
		// Set by the package manager that launched the command, never by a build task: Turborepo must not hash it.
		// eslint-disable-next-line turbo/no-undeclared-env-vars
		const steps = nextSteps(target, detectPackageManager(process.env.npm_config_user_agent))
		process.stdout.write(`\nSiguientes pasos:\n${steps.map((step) => `  ${step}\n`).join('')}`)
		return 0
	} catch (error) {
		return fail(error instanceof Error ? error.message : String(error), 1)
	}
}
