import { relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'

// The starter lives in the core, where `meeko init-framework` uses it; the build bundles it here.
import { formatDockerDeployment, writeDockerDeployment } from '../../meeko/src/framework/deploy-docker'
import { initFrameworkProject } from '../../meeko/src/framework/init'
import { scaffoldDestinationEntries } from '../../meeko/src/init'
import { directoryPackageManager, launchingPackageManager, type PackageManager, packageManagerCommands } from '../../meeko/src/package-managers'
import { askChoices, defaultDirectory, type GivenChoices, type ProjectChoices } from './questions'

const usage = `Uso: create-meeko [directorio] [--ui] [--i18n] [--deploy docker] [--yes]

Crea una aplicación full-stack de Meeko:

  pnpm create meeko mi-app
  npm create meeko@latest mi-app
  bun create meeko mi-app
  yarn create meeko mi-app

En un terminal pregunta lo que no digan las opciones: el directorio (por defecto ${defaultDirectory}) y si
añade componentes, idiomas y Docker (por defecto, no). El directorio puede no existir, estar vacío o
tener sólo package.json, lockfiles, node_modules, .npmrc o .git.

Opciones (con npm, tras --: npm create meeko@latest mi-app -- --ui):
  --ui              construye las pantallas con @meekojs/ui
  --i18n            sirve la aplicación en inglés y, bajo /es, en español, con @meekojs/i18n
  --deploy docker   añade el Dockerfile, .dockerignore, el workflow de CI y la ruta /healthz
  -y, --yes         no pregunta nada: lo que no digan las opciones queda por defecto
  -h, --help        muestra esta ayuda
  -v, --version     muestra la versión
`

/** Options of {@link run}. */
export interface RunOptions {
	/** Version of this package, which is also the version of `@meekojs/meeko` the project pins. */
	version: string
}

/** Commands that start the new project, from the current directory. */
export function nextSteps(target: string, manager: PackageManager, cwd = process.cwd()): string[] {
	const location = relative(cwd, target)
	// Double quotes work the same in POSIX shells, PowerShell and cmd for an ordinary folder name.
	const cd = location === '' ? [] : [`cd ${/^[\w./\\:-]+$/.test(location) ? location : `"${location}"`}`]
	const { install, run } = packageManagerCommands(manager)
	return [...cd, install, run('dev')]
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
			options: {
				deploy: { type: 'string' },
				help: { type: 'boolean', short: 'h' },
				i18n: { type: 'boolean' },
				ui: { type: 'boolean' },
				version: { type: 'boolean', short: 'v' },
				yes: { type: 'boolean', short: 'y' },
			},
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

	const given: GivenChoices = { directory: positionals[0], ui: values.ui, i18n: values.i18n, docker: values.deploy === undefined ? undefined : true }
	// Without a terminal (CI, a script) nobody can answer: the base, as other create-* tools do.
	const interactive = !values.yes && process.stdin.isTTY && process.stdout.isTTY
	try {
		const choices: ProjectChoices | undefined = interactive ? await askChoices(given, { input: process.stdin, output: process.stdout }, (directory) => scaffoldDestinationEntries(resolve(directory))) : { directory: given.directory ?? defaultDirectory, ui: given.ui === true, i18n: given.i18n === true, docker: given.docker === true }
		if (!choices) return fail('cancelado: no se ha creado nada', 130)
		const launched = launchingPackageManager()
		const target = await initFrameworkProject(choices.directory, { meekoVersion: version, packageManager: launched, ui: choices.ui, i18n: choices.i18n })
		process.stdout.write(`Proyecto creado en ${target}\n`)
		if (choices.docker) process.stdout.write(formatDockerDeployment(await writeDockerDeployment(target)))
		const steps = nextSteps(target, await directoryPackageManager(target, launched))
		process.stdout.write(`\nSiguientes pasos:\n${steps.map((step) => `  ${step}\n`).join('')}`)
		return 0
	} catch (error) {
		return fail(error instanceof Error ? error.message : String(error), 1)
	}
}
