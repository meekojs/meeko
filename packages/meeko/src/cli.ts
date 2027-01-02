#!/usr/bin/env node
import { readdirSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join, parse, resolve } from 'node:path'

import type { CompileDiagnostic } from './compiler/parser/sfc'

import { discoverAutoImports } from './autoimports/registry'
import { checkSource, checkStandaloneSources } from './check'
import { compile } from './compiler'
import { formatDiagnostic, hasErrors } from './compiler/parser/sfc'
import { onceByRoot, projectRoot, realProjectRoot } from './compiler/project-root'
import { checkApp } from './framework/check-app'
import { checkFrameworkProject, prepareFrameworkTypes } from './framework/check-project'
import { cleanProject, formatCleanResult } from './framework/clean'
import { loadMeekoConfig } from './framework/config'
import { findLinkedMeeko, findLinkedPackages, isSupervisedDevelopment, linkWatchEnabled, runSupervisedDevelopment, superviseDevelopment, warnLinkedMeekoRebuilds } from './framework/dev-link'
import { claimDevelopmentProject } from './framework/dev-lock'
import { startDevelopment } from './framework/dev-server'
import { loadProjectEnv, resolveEnvFileArguments } from './framework/env-file'
import { initFrameworkProject } from './framework/init'
import { setModuleDevelopmentMode } from './framework/module-loader'
import { prerenderProject } from './framework/prerender'
import { assertBuildAdapter, buildProject, developmentServerPorts, prepareProject, previewProject, startBuild, stopDevelopmentServer } from './framework/project'
import { writeGlobalStylesheetSnapshot } from './framework/stylesheet-snapshot'
import { prepareFrameworkTypeDeclarations } from './framework/type-declarations'
import { formatUiMigrationReport, migrateUiProject, uiMigrationName } from './framework/ui-migration'
import { initProject } from './init'
import { directoryPackageManager, launchingPackageManager, packageManagerCommands } from './package-managers'
import { restoreBunEnv } from './server/runtime/bun-env'
import { generateTypes } from './types'

const usage =
	'Uso: meeko dev [directorio]\n     meeko check [directorio] [--max-warnings <n>]\n     meeko check <componente.meeko> [--json]\n     meeko styles [directorio]\n     meeko doctor [directorio] [--security] [--json]\n     meeko build [directorio] [--adapter <node|cloudflare|deno|bun|static>]\n     meeko build-module [directorio] [--exclude <glob>]...\n     meeko start [directorio]\n     meeko preview [directorio] [--adapter <node|cloudflare|bun|deno|static>]\n     meeko task <nombre> [directorio] [--build]\n     meeko clean [directorio] [--all] [--dry-run]\n     meeko migrate ui-1.12 [directorio] [--dry-run]\n     meeko auth hash  (pide una contraseña sin mostrarla, o la lee de stdin, e imprime su hash)\n     meeko check-app <directorio>\n     meeko compile <componente.meeko> <salida.ts>\n     meeko types <componente.meeko>...\n     meeko routes <directorio>\n     meeko prerender <directorio>\n     meeko init <directorio>\n     meeko init --deploy docker [directorio]\n     meeko init-framework <directorio> [--deploy docker]\n     meeko lsp --stdio | --node-ipc | --socket=<puerto> | --pipe=<nombre>\n     meeko <comando> --help  (la ayuda de un comando)\n     meeko --help | --version\n\n' +
	'Variables de entorno:\n' +
	'     MEEKO_PORT, MEEKO_HOST  puerto y dirección de dev, start y preview; sustituyen a server.port y\n' +
	'                      server.host de meeko.config.ts (por defecto, 127.0.0.1:4173; preview\n' +
	'                      de cloudflare se los pasa a wrangler dev). PORT sigue valiendo\n' +
	'     MEEKO_PUBLIC_ORIGIN  origen público de dev, start y preview para las comprobaciones de\n' +
	'                      Origin de HTTP y Socket tras un proxy\n' +
	'     MEEKO_PUBLIC_ORIGINS  orígenes públicos si son varios, separados por comas; admite\n' +
	'                      https://*.ejemplo.app (un nivel). Otro host recibe 421\n' +
	'     MEEKO_REDIS_URL  Redis de las sesiones en producción si server/runtime.ts no las declara\n' +
	'     MEEKO_TRUST_PROXY  proxies de confianza para X-Forwarded-For y, con MEEKO_PUBLIC_ORIGINS,\n' +
	'                      X-Forwarded-Proto y, si el proxy cambia Host, X-Forwarded-Host (un\n' +
	'                      número o true), o cloudflare, tras Cloudflare Tunnel, para leer\n' +
	'                      CF-Connecting-IP y nunca X-Forwarded-Host\n' +
	'     MEEKO_TRUSTED_PROXIES  redes (CIDR) de los proxies con cloudflare; por defecto, privadas\n' +
	'     MEEKO_TASKS=0    no ejecuta las tareas periódicas de server/tasks en esta instancia\n' +
	'     MEEKO_HMR_PORT   puerto del WebSocket de HMR de dev\n' +
	'     MEEKO_HMR_ORIGIN  dirección del WebSocket de HMR que usa el navegador (wss://host:puerto)\n' +
	'                      tras un proxy; dev sigue escuchando sólo en 127.0.0.1\n' +
	'     MEEKO_ALLOWED_HOSTS  hosts de dev además de localhost (proxy, túnel, red local),\n' +
	'                      separados por comas, o true; se suman a dev.allowedHosts\n' +
	'     MEEKO_EDITOR_BRIDGE=0  desactiva el puente con el editor de dev\n' +
	'     MEEKO_LINK_WATCH=0     dev no se reinicia al reconstruir un @meekojs/meeko enlazado (avisa)\n' +
	'     MEEKO_TSC_CHECKERS=<n>  check y build: comprobadores por proyecto de tsc (menos memoria, más tiempo)\n' +
	'     MEEKO_TSC_SINGLE_THREADED=1  check y build: tsc con un solo hilo y un proyecto cada vez\n' +
	'     HOST y PUBLIC_ORIGIN no se leen desde la 2.0: usa MEEKO_HOST y MEEKO_PUBLIC_ORIGIN\n' +
	'dev, build, start, preview y check leen el .env del proyecto; el entorno real tiene prioridad.\n'
/** Help of each command: `meeko <command> --help` or `meeko help <command>`. */
const commandHelp: Readonly<Record<string, string>> = {
	doctor:
		'Uso: meeko doctor [directorio] [--security] [--json]\n\nInspecciona versiones, resolución de paquetes, servidor LSP disponible y artefactos .meeko.\nNo ejecuta meeko.config ni módulos, no lee .env y no modifica archivos. --json produce un\ninforme estructurado. Los avisos no impiden usar el proyecto; los errores dan salida 1.\n\n--security revisa la seguridad antes de desplegar, sin ejecutar nada ni usar la red: rutas sin\nauth (MEEK157) o públicas sin rateLimit, CSP y cabeceras de producción, .env versionados, secretos\nen el código y en el bundle de .meeko/output/client (tras meeko build), variables privadas en\ncódigo de cliente, source maps publicados, html="…" con datos, cookies sin Secure, HttpOnly o\nSameSite y MEEKO_TRUST_PROXY. Lee .env sólo para buscar sus valores en el bundle y nunca los\nimprime. Cada hallazgo lleva gravedad, archivo, línea y arreglo; los de gravedad alta o media dan\nsalida 1, para usarlo en la CI.\n',
	dev: 'Uso: meeko dev [directorio]\n\nArranca el servidor de desarrollo con Vite, SSR y HMR. Antes de escuchar prepara .meeko/\n(entradas, tipos y tsconfig.*.json). Por defecto, el directorio actual. Avisa si otro meeko dev\nya sirve el mismo proyecto; con MEEKO_DEV_EXCLUSIVE=1 se niega a arrancar y sale con 1. Con dev.portless en meeko.config.ts lo publica en\nhttps://<nombre>.localhost mediante portless (PORTLESS=0 lo desactiva).\n',
	check: 'Uso: meeko check [directorio] [--max-warnings <n>]\n     meeko check <componente.meeko> [--json]\n\nCon un directorio (por defecto, el actual), prepara .meeko/, comprueba los componentes .meeko y\nejecuta TypeScript sobre los proyectos app, server y shared, y escribe .meeko/styles/main.css\ncomo meeko styles (si no compila, sólo avisa). Con un componente, sólo lo comprueba a él; --json\nimprime sus diagnósticos en JSON.\n\nLos avisos no hacen fallar la comprobación. --max-warnings <n> (sólo con un directorio) termina con\ncódigo 1 si hay más de n avisos; --max-warnings 0 los trata como errores, para usarlo como puerta\nantes de desplegar.\n',
	styles: 'Uso: meeko styles [directorio]\n\nEscribe .meeko/styles/main.css, la hoja global procesada que meeko dev mantiene (imports\nincluidos, hojas de los módulos y plugins de CSS de Vite aplicados), sin arrancar el servidor. La\nlee el editor. Sin hojas de estilos no escribe nada; si no compilan, sale con 1.\n',
	build: 'Uso: meeko build [directorio] [--adapter <node|cloudflare|deno|bun|static>]\n\nComprueba el proyecto como meeko check y escribe la salida de producción en\n.meeko/output/<adaptador>/. --adapter sustituye a server.adapter de meeko.config.ts.\n',
	'build-module': 'Uso: meeko build-module [directorio] [--exclude <glob>]...\n\nConstruye un paquete con un módulo de Meeko para publicarlo: compila src/ en dist/ con el\ntsconfig.build.json o el tsconfig.json del paquete. Cada .ts da su .js, su mapa y su .d.ts; cada\n.meeko se copia con su .d.meeko.ts al lado, que necesita la aplicación que lo instala; lo demás se\ncopia. Un .ts que el tsconfig deja fuera no se publica. dist/ es de esta orden: borra lo que ya no\ntiene fuente.\n\n--exclude deja sin publicar los archivos de un patrón relativo a src/ ("**/*.test.ts"); se puede\nrepetir. Con un error de tipos no cambia dist/; con uno en un componente, conserva los componentes\npublicados.\n',
	start: 'Uso: meeko start [directorio]\n\nSirve en producción la salida de meeko build del adaptador de meeko.config.ts: Node en este\nproceso; Bun y Deno como proceso hijo. Ejecute antes meeko build. Las de cloudflare y static se\nprueban con meeko preview.\n',
	preview: 'Uso: meeko preview [directorio] [--adapter <node|cloudflare|bun|deno|static>]\n\nEjecuta la salida de meeko build en su runtime: Node en este proceso; Bun, Deno y wrangler dev\ncomo proceso hijo; static con un servidor de archivos.\n',
	task: 'Uso: meeko task <nombre> [directorio] [--build]\n\nEjecuta una vez, en este proceso, la tarea server/tasks/<nombre>.ts con los servicios de\nserver/runtime.ts y el .env del proyecto, y sale con 1 si falla. Usa el código fuente, como meeko\ndev; con --build, la salida de Node de meeko build en modo producción. No arranca las demás\ntareas ni comprueba si el servidor está ejecutando la misma.\n',
	clean: 'Uso: meeko clean [directorio] [--all] [--dry-run]\n\nBorra .meeko/ y la caché de Vite (node_modules/.vite). --all borra node_modules entero; --dry-run\nsólo mide lo que se borraría.\n',
	migrate:
		'Uso: meeko migrate ui-1.12 [directorio] [--dry-run]\n\nPasa los .meeko y .ts del proyecto (por defecto, el actual) al aspecto de UI de la 1.12: tone a\ncolor (accent a primary); variant primary y secondary de los botones a solid y surface, y\ncolor="neutral" en los outline, ghost y secondary sin color; shape a radius; las cards outline sin\nvariant y elevated con elevation="md"; variant a layout en UIEmpty, UIRadioGroup, UINavigationTabs y\nUITableOfContents; bind:appearance a props sueltas, y los tipos renombrados (UITone…). Sólo cambia\nesos atributos e imports, e informa con ruta:línea de lo que depende de un valor dinámico. Ejecútalo\nuna vez, al subir a la 1.12: en código ya migrado un outline sin color es intencionado. --dry-run\nsólo informa. Sale con 1 si algún archivo no se pudo analizar.\n',
	auth: 'Uso: meeko auth hash\n\nPide una contraseña sin mostrarla (dos veces) o la lee de stdin, e imprime su hash. Sólo el hash\nva a la salida estándar.\n',
	'check-app': 'Uso: meeko check-app <directorio>\n\nComprueba los componentes .meeko de la aplicación y de sus layers, sin preparar .meeko/ ni\nejecutar TypeScript sobre los .ts. Un directorio que no existe es un error.\n',
	compile: 'Uso: meeko compile <componente.meeko> <salida.ts>\n\nComprueba un componente y lo compila a un módulo TypeScript.\n',
	types: 'Uso: meeko types <componente.meeko>...\n\nEscribe en .meeko/types/ la declaración de cada componente y de los .meeko que importa, e imprime sus\nrutas: la de cada componente antes que las de sus imports. Con varios, los declara en un solo proceso; uno\ncon errores no detiene al resto y el código de salida es 1.\n',
	routes: 'Uso: meeko routes <directorio>\n\nPrepara .meeko/ como meeko check (rutas, contratos, componentes, autoimports, services.d.ts y\ntsconfig.*.json), sin ejecutar TypeScript, e imprime los archivos escritos.\n',
	prerender: 'Uso: meeko prerender <directorio>\n\nVuelve a prerenderizar las rutas render: "prerender" sobre el build de Node; ejecute antes\nmeeko build.\n',
	init: 'Uso: meeko init <directorio>\n     meeko init --deploy docker [directorio]\n\nCrea un proyecto SSR independiente (un componente, su servidor de Node y Vite). El directorio\npuede no existir, estar vacío o tener sólo package.json, lockfiles, node_modules, .npmrc o .git.\n\nCon --deploy docker no crea ningún proyecto: añade a una aplicación de Meeko que ya existe (por\ndefecto, el directorio actual) el Dockerfile, .dockerignore, .github/workflows/ci.yml y\nserver/middleware/00-healthz.ts. Los archivos que ya existen no se tocan.\n',
	'init-framework': 'Uso: meeko init-framework <directorio> [--deploy docker]\n\nCrea una aplicación full-stack de Meeko. El directorio puede no existir, estar vacío o tener\nsólo package.json, lockfiles, node_modules, .npmrc o .git. Con --deploy docker añade también el\nDockerfile, .dockerignore, el workflow de CI y la ruta /healthz (véase meeko init --help).\n',
	lsp: 'Uso: meeko lsp --stdio | --node-ipc | --socket=<puerto> | --pipe=<nombre>\n\nArranca el servidor de lenguaje de los componentes .meeko con el transporte indicado; lo lanza\nel editor.\n',
}

/**
 * The path with the letter case of the files on disk. On Windows and macOS `app.meeko` opens
 * `App.meeko`, and the declaration and the generated names would take the typed case.
 */
function diskCase(path: string): string {
	// Only the segments as written: a relative path stays relative, and an exact one is returned as is.
	const { root } = parse(path)
	let directory = root ? resolve(root) : process.cwd()
	let changed = false
	const parts: string[] = []
	for (const part of path
		.slice(root.length)
		.split(/[\\/]+/)
		.filter(Boolean)) {
		let name = part
		if (part !== '.' && part !== '..') {
			try {
				const entries = readdirSync(directory)
				if (!entries.includes(part)) name = entries.find((entry) => entry.toLowerCase() === part.toLowerCase()) ?? part
			} catch {
				/* Unreadable: keep the rest as typed. */
			}
		}
		changed ||= name !== part
		parts.push(name)
		directory = resolve(directory, name)
	}
	return changed ? join(root, ...parts) : path
}

/** A path as written, followed by its absolute form when it is relative. */
function withAbsolute(path: string): string {
	return resolve(path) === path ? path : `${path} (${resolve(path)})`
}

/** Fails with a clear message when the project directory of a command does not exist. */
async function assertDirectory(path: string): Promise<void> {
	const found = await stat(path).catch(() => undefined)
	if (!found) throw new Error(`No existe el directorio ${withAbsolute(path)}`)
	if (!found.isDirectory()) throw new Error(`${path} no es un directorio`)
}

/**
 * Makes the project root the working directory of this process and returns its absolute path.
 * Tools that take the cwd as their base (configuration loaders, CSS plugins that scan for
 * sources, the project's own scripts) would otherwise work on the folder `meeko` was launched
 * from. A relative path is resolved first,
 * against the original cwd; the arguments a supervised `dev` relaunches itself with are
 * rewritten so the child, which inherits the new cwd, still finds the project.
 */
async function enterProject(path: string): Promise<string> {
	await assertDirectory(path)
	const origin = process.cwd()
	const absolute = realProjectRoot(path)
	const index = process.argv.indexOf(path, 3)
	if (index !== -1) process.argv[index] = absolute
	// Node options such as `--env-file=.env.local` or `--env-file .env.local` were resolved against the original cwd.
	process.execArgv.splice(0, process.execArgv.length, ...resolveEnvFileArguments(process.execArgv, origin))
	process.chdir(absolute)
	return absolute
}

/** Reads a component, naming a missing file in Spanish. */
async function readComponent(path: string): Promise<string> {
	try {
		return await readFile(path, 'utf8')
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code
		if (code === 'ENOENT') throw new Error(`No existe el archivo ${withAbsolute(path)}`, { cause: error })
		if (code === 'EISDIR') throw new Error(`${path} es un directorio, no un componente .meeko`, { cause: error })
		throw error
	}
}

/** Prints the diagnostics on stderr, warnings included. */
function writeDiagnostics(diagnostics: readonly CompileDiagnostic[]): void {
	for (const diagnostic of diagnostics) process.stderr.write(`${formatDiagnostic(diagnostic)}\n`)
}
// Before `enterProject` changes the working directory, whose .env files Bun loaded.
if (process.versions.bun) restoreBunEnv()
const argv = process.argv.slice(2)
/** First problem with the command line, reported before the usage. */
let problem: string | undefined
// `meeko <command> --help` (or `-h`), and `meeko help <command>`: that command's help, nothing else.
const helpOf = argv[0] !== undefined && Object.hasOwn(commandHelp, argv[0]) && argv.slice(1).some((argument) => argument === '--help' || argument === '-h') ? argv[0] : (argv[0] === 'help' || argv[0] === '--help' || argv[0] === '-h') && argv.length === 2 && Object.hasOwn(commandHelp, argv[1]!) ? argv[1] : undefined
if (helpOf !== undefined) argv.splice(0, argv.length, '--help')
// `meeko build` and `meeko preview` accept `--adapter <name>` or `--adapter=<name>` anywhere after the command.
let adapter: string | undefined
if (argv[0] === 'build' || argv[0] === 'preview') {
	for (let index = 1; index < argv.length; index++) {
		const argument = argv[index]!
		if (argument !== '--adapter' && !argument.startsWith('--adapter=')) continue
		const value = argument === '--adapter' ? argv[index + 1] : argument.slice('--adapter='.length)
		if (!value || value.startsWith('-')) problem ??= `Falta el nombre del adaptador en --adapter de ${argv[0]}`
		else if (adapter !== undefined) problem ??= `--adapter aparece más de una vez en ${argv[0]}`
		else adapter = value
		argv.splice(index, argument === '--adapter' && value && !value.startsWith('-') ? 2 : 1)
		index--
	}
}
// `meeko init` and `meeko init-framework` accept `--deploy docker` (or `--deploy=docker`) anywhere after the command.
let deploy: string | undefined
if (argv[0] === 'init' || argv[0] === 'init-framework') {
	for (let index = 1; index < argv.length; index++) {
		const argument = argv[index]!
		if (argument !== '--deploy' && !argument.startsWith('--deploy=')) continue
		const value = argument === '--deploy' ? argv[index + 1] : argument.slice('--deploy='.length)
		if (!value || value.startsWith('-')) problem ??= `Falta el destino en --deploy de ${argv[0]} (disponible: docker)`
		else if (value !== 'docker') problem ??= `Destino desconocido en --deploy: ${value} (disponible: docker)`
		else if (deploy !== undefined) problem ??= `--deploy aparece más de una vez en ${argv[0]}`
		else deploy = value
		argv.splice(index, argument === '--deploy' && value && !value.startsWith('-') ? 2 : 1)
		index--
	}
}
// `meeko check` accepts `--max-warnings <n>` (or `--max-warnings=<n>`) anywhere after the command: it fails if the project has more warnings than n.
let maxWarnings: number | undefined
if (argv[0] === 'check') {
	for (let index = 1; index < argv.length; index++) {
		const argument = argv[index]!
		if (argument !== '--max-warnings' && !argument.startsWith('--max-warnings=')) continue
		const value = argument === '--max-warnings' ? argv[index + 1] : argument.slice('--max-warnings='.length)
		if (value === undefined || !/^\d+$/.test(value)) problem ??= `--max-warnings de check necesita un número entero igual o mayor que 0${value === undefined || value === '' ? '' : `, no ${value}`}`
		else if (maxWarnings !== undefined) problem ??= '--max-warnings aparece más de una vez en check'
		else maxWarnings = Number(value)
		argv.splice(index, argument === '--max-warnings' && value !== undefined && !value.startsWith('-') ? 2 : 1)
		index--
	}
}
let doctorJson = false
let doctorSecurity = false
if (argv[0] === 'doctor') {
	for (let index = 1; index < argv.length; index++) {
		const argument = argv[index]
		if (argument !== '--json' && argument !== '--security') continue
		if (argument === '--json' ? doctorJson : doctorSecurity) problem ??= `${argument} aparece más de una vez en doctor`
		if (argument === '--json') doctorJson = true
		else doctorSecurity = true
		argv.splice(index--, 1)
	}
}
// `meeko clean` accepts `--all` and `--dry-run` anywhere after the command; `meeko migrate`, `--dry-run`.
let cleanAll = false
let dryRun = false
if (argv[0] === 'clean' || argv[0] === 'migrate') {
	for (let index = 1; index < argv.length; index++) {
		const argument = argv[index]!
		if (argument === '--all' && argv[0] === 'clean') cleanAll = true
		else if (argument === '--dry-run') dryRun = true
		else continue
		argv.splice(index, 1)
		index--
	}
}
// `meeko build-module` accepts `--exclude <glob>` (or `--exclude=<glob>`) anywhere after the command, as many times as needed.
const moduleExclude: string[] = []
if (argv[0] === 'build-module') {
	for (let index = 1; index < argv.length; index++) {
		const argument = argv[index]!
		if (argument !== '--exclude' && !argument.startsWith('--exclude=')) continue
		const value = argument === '--exclude' ? argv[index + 1] : argument.slice('--exclude='.length)
		if (!value || value.startsWith('-')) problem ??= 'Falta el patrón de --exclude de build-module'
		else moduleExclude.push(value)
		argv.splice(index, argument === '--exclude' && value && !value.startsWith('-') ? 2 : 1)
		index--
	}
}
let taskBuild = false
if (argv[0] === 'task') {
	const index = argv.indexOf('--build')
	taskBuild = index !== -1
	if (taskBuild) argv.splice(index, 1)
}
const [command, input, output] = argv
const projectCommand = command === 'dev' || command === 'build' || command === 'start' || command === 'preview'
const legacyCommand = command === 'compile' || command === 'check-app' || command === 'types' || command === 'init' || command === 'init-framework' || command === 'routes' || command === 'prerender'
const helpCommand = command === '--help' || command === '-h' || command === 'help'
const versionCommand = command === '--version' || command === '-v'
if (command !== 'lsp' && !helpCommand && !versionCommand) {
	if (command === undefined) problem ??= 'Falta el comando'
	else if (!projectCommand && !legacyCommand && command !== 'check' && command !== 'styles' && command !== 'clean' && command !== 'auth' && command !== 'doctor' && command !== 'migrate' && command !== 'task' && command !== 'build-module') problem ??= `Comando desconocido: ${command}`
	if (command === 'migrate' && input !== uiMigrationName) problem ??= input === undefined ? `Falta la migración: meeko migrate ${uiMigrationName}` : `Migración desconocida: ${input} (disponible: ${uiMigrationName})`
	if (command === 'task' && input === undefined) problem ??= 'Falta el nombre de la tarea: meeko task <nombre>'
	if (command === 'auth' && input !== 'hash') problem ??= input === undefined ? 'Falta el subcomando de auth: meeko auth hash' : `Subcomando desconocido de auth: ${input}`
	// `check` accepts `--json` after the component; every other option was consumed above.
	const option = argv.slice(1).find((argument, index) => argument.startsWith('-') && !(command === 'check' && argument === '--json' && index === 1))
	if (option !== undefined) problem ??= command === 'check' && option === '--json' ? '--json va después del componente .meeko de check' : `Opción desconocida para ${command}: ${option}`
	if (!projectCommand && command !== 'check' && command !== 'styles' && command !== 'clean' && command !== 'auth' && command !== 'doctor' && command !== 'build-module' && !(command === 'init' && deploy !== undefined) && !input) problem ??= `Falta ${command === 'compile' || command === 'types' ? 'el componente .meeko' : 'el directorio'} de ${command}`
	if (maxWarnings !== undefined && input?.endsWith('.meeko')) problem ??= '--max-warnings sólo está disponible al comprobar un directorio'
	if (command === 'compile' && !output) problem ??= 'Falta el archivo de salida de compile'
	// `types` takes any number of components.
	const extra = command === 'types' ? undefined : argv[command === 'compile' || command === 'migrate' || command === 'task' || (command === 'check' && output === '--json') ? 3 : 2]
	if (extra !== undefined) problem ??= `Argumento de más para ${command}: ${extra}`
} else if ((helpCommand || versionCommand) && input !== undefined) {
	problem = `Argumento de más para ${command}: ${input}`
}
if (problem !== undefined) {
	process.stderr.write(`${problem}\n\n${usage}`)
	process.exitCode = 1
} else if (helpCommand) {
	process.stdout.write(helpOf === undefined ? usage : commandHelp[helpOf]!)
} else if (versionCommand) {
	const metadata = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
	process.stdout.write(`${metadata.version}\n`)
} else if (command === 'lsp') {
	const { runLanguageServer } = await import('./language-server/server')
	runLanguageServer(process.argv.slice(3))
} else {
	try {
		if (command === 'doctor' && doctorSecurity) {
			const { auditProjectSecurity, formatSecurityReport } = await import('./framework/doctor-security')
			const report = await auditProjectSecurity(input ?? '.')
			process.stdout.write(doctorJson ? JSON.stringify(report, null, 2) + '\n' : formatSecurityReport(report))
			if (!report.ok) process.exitCode = 1
		} else if (command === 'doctor') {
			const { diagnoseProject, formatDoctorReport } = await import('./framework/doctor')
			const report = await diagnoseProject(input ?? '.')
			process.stdout.write(doctorJson ? JSON.stringify(report, null, 2) + '\n' : formatDoctorReport(report))
			if (!report.ok) process.exitCode = 1
		} else if (projectCommand) {
			const root = await enterProject(input ?? '.')
			// Before anything reads the environment: PORT, MEEKO_LINK_WATCH or the app's own variables.
			loadProjectEnv(root)
			if (command === 'dev') {
				// A linked Meeko (pnpm link:, npm link, a workspace) is rebuilt while dev runs: a
				// supervisor restarts the server in a fresh process, which loads the new build.
				const supervised = isSupervisedDevelopment()
				const linked = supervised ? undefined : findLinkedMeeko(resolve(root))
				const start = async () => {
					// Before .meeko/ is rewritten: another dev of this project would reload on those writes.
					if (!claimDevelopmentProject(root, undefined, { exclusive: process.env.MEEKO_DEV_EXCLUSIVE === '1' })) {
						process.stderr.write('[meeko] MEEKO_DEV_EXCLUSIVE=1: no se arranca un segundo meeko dev para este proyecto.\n')
						process.exit(1)
					}
					// Modules run once in this process, already in development mode for the types prepared below.
					setModuleDevelopmentMode(true)
					await prepareFrameworkTypes(root)
					return startDevelopment(root, { appTypesPrepared: true })
				}
				if (linked && linkWatchEnabled()) process.exitCode = await superviseDevelopment(linked, { related: findLinkedPackages(resolve(root)) })
				else if (supervised) await runSupervisedDevelopment(start, stopDevelopmentServer, developmentServerPorts)
				else {
					// Without a supervisor the server keeps the build it loaded: each rebuild is reported.
					if (linked) warnLinkedMeekoRebuilds(linked)
					await start()
				}
			} else if (command === 'start') await startBuild(root)
			// Preview runs the output in its runtime: Node in this process; Bun, Deno and wrangler dev as a child.
			else if (command === 'preview') await previewProject(root, adapter === undefined ? undefined : assertBuildAdapter(adapter))
			else {
				const requested = adapter === undefined ? undefined : assertBuildAdapter(adapter)
				writeDiagnostics(await checkFrameworkProject(root, { adapter: requested }))
				const result = await buildProject(root, requested === undefined ? {} : { adapter: requested })
				process.stdout.write(`${result.output}\n`)
			}
		} else if (command === 'auth') {
			// Only the hash goes to stdout, so `meeko auth hash >> .env` or a pipe gets a clean line.
			const { promptPassword } = await import('./password-prompt')
			const { hashPassword } = await import('./password')
			const password = await promptPassword(process.stdin, process.stderr)
			process.stdout.write(`${await hashPassword(password)}\n`)
		} else if (command === 'task') {
			const root = await enterProject(output ?? '.')
			loadProjectEnv(root)
			const { runProjectTask } = await import('./framework/run-task')
			const startedAt = performance.now()
			await runProjectTask(root, input!, { build: taskBuild })
			process.stdout.write(`${input}: OK (${Math.round(performance.now() - startedAt)} ms)\n`)
		} else if (command === 'build-module') {
			const root = await enterProject(input ?? '.')
			const { buildModule } = await import('./framework/build-module')
			const { components, diagnostics, modules, output: dist } = await buildModule(root, { exclude: moduleExclude })
			writeDiagnostics(diagnostics)
			if (hasErrors(diagnostics)) process.exitCode = 1
			else process.stdout.write(`${dist}: ${modules} ${modules === 1 ? 'módulo' : 'módulos'} y ${components} ${components === 1 ? 'componente' : 'componentes'}\n`)
		} else if (command === 'clean') {
			const result = await cleanProject(input ?? '.', { all: cleanAll, dryRun })
			const report = formatCleanResult(result)
			process.stdout.write(report.stdout)
			process.stderr.write(report.stderr)
			if (result.failures.length > 0) process.exitCode = 1
		} else if (command === 'migrate') {
			const root = output ?? '.'
			await assertDirectory(root)
			const report = await migrateUiProject(root, { dryRun })
			process.stdout.write(formatUiMigrationReport(report))
			if (report.files.some((file) => file.error !== undefined)) process.exitCode = 1
		} else if (command === 'check' && (!input || (await stat(input).catch(() => undefined))?.isDirectory() || !input.endsWith('.meeko'))) {
			if (output) throw new Error('--json sólo está disponible para un componente .meeko')
			const root = await enterProject(input ?? '.')
			// meeko.config.ts and the runtime may read the project's variables.
			loadProjectEnv(root)
			const diagnostics = await checkFrameworkProject(root)
			writeDiagnostics(diagnostics)
			// Warnings do not fail the check unless the project sets a limit, as with ESLint's --max-warnings.
			const warnings = diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').length
			// The processed global stylesheet for the editor and Prettier, as `meeko dev` keeps it: a failure only warns.
			await writeGlobalStylesheetSnapshot(root, (message) => process.stderr.write(`[meeko] ${message}\n`)).catch((error: unknown) => process.stderr.write(`[meeko] .meeko/styles/main.css no se pudo escribir: ${error instanceof Error ? error.message : String(error)}\n`))
			if (maxWarnings !== undefined && warnings > maxWarnings) {
				process.stderr.write(`${root}: ${warnings} ${warnings === 1 ? 'aviso' : 'avisos'}, más del máximo de ${maxWarnings} que fija --max-warnings\n`)
				process.exitCode = 1
			} else process.stdout.write(`${root}: OK\n`)
		} else if (command === 'styles') {
			const root = await enterProject(input ?? '.')
			// The configuration and the CSS plugins may read the project's variables, as in `meeko dev`.
			loadProjectEnv(root)
			const reports: string[] = []
			const result = await writeGlobalStylesheetSnapshot(root, (message) => reports.push(message))
			for (const message of reports) process.stderr.write(`[meeko] ${message}\n`)
			if (result === 'failed') process.exitCode = 1
			else process.stdout.write(result === 'written' ? `${join(root, '.meeko', 'styles', 'main.css')}\n` : `${root}: sin hojas de estilos\n`)
		} else if (command === 'init' || command === 'init-framework') {
			const { formatDockerDeployment, writeDockerDeployment } = await import('./framework/deploy-docker')
			if (command === 'init' && deploy !== undefined) {
				// Only the deployment files, on an application that already exists.
				const root = input ?? '.'
				await assertDirectory(root)
				const { readServerAdapter } = await import('./framework/config')
				process.stdout.write(formatDockerDeployment(await writeDockerDeployment(root, { adapter: readServerAdapter(root) })))
			} else {
				if (!input) throw new Error('Falta el directorio de destino')
				const launched = launchingPackageManager()
				const target = command === 'init' ? await initProject(input) : await initFrameworkProject(input, { packageManager: launched })
				const { install, run } = packageManagerCommands(await directoryPackageManager(target, launched))
				const prefix = target === resolve('.') ? '' : `cd ${target} && `
				process.stdout.write(`Proyecto creado en ${target}\n`)
				if (deploy !== undefined) process.stdout.write(formatDockerDeployment(await writeDockerDeployment(target)))
				process.stdout.write(`Siguiente paso: ${prefix}${install} && ${run('dev')}\n`)
			}
		} else if (command === 'routes') {
			if (!input) throw new Error('Falta el directorio del proyecto')
			const root = await enterProject(input)
			// The same preparation as `meeko check`, without TypeScript: tsc -p .meeko/tsconfig.*.json works after it.
			// The entries go last, so a discovery error leaves no .meeko/ behind in a wrong folder.
			const files = await prepareFrameworkTypeDeclarations(root)
			await prepareProject(root)
			for (const file of files) process.stdout.write(`${file}\n`)
		} else if (command === 'prerender') {
			if (!input) throw new Error('Falta el directorio del proyecto')
			const root = await enterProject(input)
			for (const file of await prerenderProject(root)) process.stdout.write(`${file}\n`)
		} else if (command === 'check-app') {
			if (!input) throw new Error('Falta el directorio del proyecto')
			// A missing folder has no components either: without this, it passed as a project without errors.
			const root = await enterProject(input)
			const diagnostics = await checkApp(root)
			writeDiagnostics(diagnostics)
			if (hasErrors(diagnostics)) process.exitCode = 1
			else process.stdout.write(`${input}: OK\n`)
		} else if (command === 'types') {
			// Several components in one process: TypeScript and the CLI load once, which is most of the time of
			// one declaration (a package that publishes its components declares them all at once). Each one is
			// checked and declared on its own; one with errors does not stop the rest, and the exit code is 1.
			// The file's own letter case: the declaration and the component's names follow it.
			const components = await Promise.all(argv.slice(1).map(async (file) => ({ source: await readComponent(file), filename: diskCase(file) })))
			// One discovery of the autoimports per project and one TypeScript program per project and target.
			const autoImports = onceByRoot(discoverAutoImports)
			const checked = await checkStandaloneSources(components, { autoImports })
			for (const { source, filename } of components) {
				const diagnostics = checked.get(resolve(filename)) ?? []
				if (hasErrors(diagnostics)) {
					writeDiagnostics(diagnostics)
					process.exitCode = 1
					continue
				}
				for (const generated of await generateTypes(source, filename, { autoImports })) process.stdout.write(`${generated}\n`)
			}
		} else {
			if (!input) throw new Error('Falta la ruta del componente')
			const source = await readComponent(input)
			// The file's own letter case: the declaration and the component's names follow it.
			const filename = diskCase(input)
			const diagnostics = await checkSource(source, filename)
			if (command === 'check' && output === '--json') {
				process.stdout.write(`${JSON.stringify(diagnostics)}\n`)
			} else if (hasErrors(diagnostics)) {
				writeDiagnostics(diagnostics)
			} else if (command === 'compile') {
				// The component follows the `css` options of the project that contains it.
				const config = await loadMeekoConfig(projectRoot(filename))
				const scopeAttribute = config.css?.scopeAttribute
				const result = compile(source, filename, scopeAttribute ? { scopeAttribute } : {})
				await writeFile(output!, result.code, 'utf8')
				process.stdout.write(`${output}\n`)
			} else {
				writeDiagnostics(diagnostics)
				process.stdout.write(`${input}: OK\n`)
			}
			if (hasErrors(diagnostics)) process.exitCode = 1
		}
	} catch (error) {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
		process.exitCode = 1
	}
}
