import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { initFrameworkProject } from '../src/framework/init.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

/** Runs the CLI from its sources with tsx, so these checks do not need a build of dist/. */
function cli(...args: string[]) {
	return spawnSync(process.execPath, ['--import', 'tsx', resolve('src/cli.ts'), ...args], { encoding: 'utf8' })
}

test('an unknown command or option names the problem before the usage and fails', () => {
	const cases: Array<[readonly string[], string]> = [
		[['frobnicate'], 'Comando desconocido: frobnicate'],
		[['dev', '--port', '1'], 'Opción desconocida para dev: --port'],
		[['start', '.', '--open'], 'Opción desconocida para start: --open'],
		[['preview', '--adapter=node', '--watch'], 'Opción desconocida para preview: --watch'],
		[['build', '.', '--adapter'], 'Falta el nombre del adaptador en --adapter de build'],
		[['check', 'a.meeko', 'b.meeko'], 'Argumento de más para check: b.meeko'],
		[['check', '--max-warnings'], '--max-warnings de check necesita un número entero igual o mayor que 0'],
		[['check', '--max-warnings', 'x'], '--max-warnings de check necesita un número entero igual o mayor que 0, no x'],
		[['check', '--max-warnings=-1'], '--max-warnings de check necesita un número entero igual o mayor que 0, no -1'],
		[['check', '--max-warnings', '0', '--max-warnings=1'], '--max-warnings aparece más de una vez en check'],
		[['check', 'a.meeko', '--max-warnings', '0'], '--max-warnings sólo está disponible al comprobar un directorio'],
		[['build', '--max-warnings', '0'], 'Opción desconocida para build: --max-warnings'],
		[['check', '--json'], '--json va después del componente .meeko de check'],
		[['compile', 'a.meeko'], 'Falta el archivo de salida de compile'],
		[['types'], 'Falta el componente .meeko de types'],
		[['task'], 'Falta el nombre de la tarea: meeko task <nombre>'],
		[['task', 'a', '.', 'b'], 'Argumento de más para task: b'],
		[['dev', 'one', 'two'], 'Argumento de más para dev: two'],
		[[], 'Falta el comando'],
	]
	for (const [args, problem] of cases) {
		const result = cli(...args)
		assert.equal(result.status, 1, `${args.join(' ')}: ${result.stderr}`)
		assert.equal(result.stdout, '', args.join(' '))
		assert.ok(result.stderr.startsWith(`${problem}\n\nUso: meeko dev`), `${args.join(' ')}: ${result.stderr}`)
	}
})

test('the help names the environment variables that dev, start and preview read', () => {
	const result = cli('--help')
	assert.equal(result.status, 0, result.stderr)
	assert.match(result.stdout, /^Uso: meeko dev/)
	assert.match(result.stdout, /Variables de entorno:/)
	assert.match(result.stdout, /MEEKO_PORT, MEEKO_HOST {2}puerto y dirección de dev, start y preview/)
	assert.match(result.stdout, /MEEKO_PUBLIC_ORIGIN {2}origen público de dev, start y preview/)
	assert.match(result.stdout, /HOST y PUBLIC_ORIGIN no se leen/)
	assert.match(result.stdout, /MEEKO_HMR_PORT/)
	assert.match(result.stdout, /MEEKO_HMR_ORIGIN {2}dirección del WebSocket de HMR que usa el navegador/)
	assert.match(result.stdout, /MEEKO_EDITOR_BRIDGE=0/)
	assert.match(result.stdout, /MEEKO_TSC_CHECKERS=<n>/)
	assert.match(result.stdout, /MEEKO_TSC_SINGLE_THREADED=1/)
})

test("meeko <command> --help and meeko help <command> print that command's help", () => {
	const commands = ['dev', 'check', 'doctor', 'build', 'start', 'preview', 'clean', 'migrate', 'auth', 'check-app', 'compile', 'types', 'routes', 'prerender', 'init', 'init-framework', 'lsp']
	for (const command of commands) {
		for (const args of [
			[command, '--help'],
			[command, '.', '-h'],
			['help', command],
		]) {
			const result = cli(...args)
			assert.equal(result.status, 0, `${args.join(' ')}: ${result.stderr}`)
			assert.equal(result.stderr, '', args.join(' '))
			assert.ok(result.stdout.startsWith(`Uso: meeko ${command}`), `${args.join(' ')}: ${result.stdout}`)
			assert.doesNotMatch(result.stdout, /Variables de entorno/, 'only that command')
		}
	}
	assert.match(cli('build', '--adapter', '--help').stdout, /--adapter sustituye a server\.adapter/, 'help wins over a broken option')
	assert.match(cli('lsp', '--help').stdout, /--node-ipc \| --socket=<puerto> \| --pipe=<nombre>/)
})

test('the general help lists every transport of lsp and the help of each command', () => {
	const result = cli('--help')
	assert.match(result.stdout, /meeko lsp --stdio \| --node-ipc \| --socket=<puerto> \| --pipe=<nombre>\n/)
	assert.match(result.stdout, /meeko <comando> --help/)
})

test('a project directory that does not exist fails with its name, also in check-app', async (context) => {
	const root = await tempProject(context, 'cli-missing')
	const missing = join(root, 'no-existe')
	for (const command of ['check-app', 'routes', 'prerender', 'check', 'build', 'start', 'preview']) {
		const result = cli(command, missing)
		assert.equal(result.status, 1, `${command}: ${result.stdout}`)
		assert.equal(result.stdout, '', `${command} prints no OK`)
		assert.equal(result.stderr, `No existe el directorio ${missing}\n`, command)
	}
	const component = cli('types', join(root, 'Falta.meeko'))
	assert.equal(component.status, 1)
	assert.equal(component.stderr, `No existe el archivo ${join(root, 'Falta.meeko')}\n`)
	const relative = cli('check-app', './no-existe')
	assert.equal(relative.status, 1)
	assert.equal(relative.stdout, '')
	assert.equal(relative.stderr, `No existe el directorio ./no-existe (${resolve('./no-existe')})\n`)
})

test('meeko routes prepares .meeko like check: tsconfigs, services.d.ts and the Vite entries, so tsc -p works', async (context) => {
	const root = await tempProject(context, 'cli-routes')
	await initFrameworkProject(root)
	await linkRepositoryPackages(root)
	const result = cli('routes', root)
	assert.equal(result.status, 0, result.stderr)
	const listed = result.stdout.trim().split(/\r?\n/)
	for (const file of [
		join(root, '.meeko', 'types', 'routes.d.ts'),
		join(root, '.meeko', 'manifests', 'server.json'),
		join(root, '.meeko', 'types', 'services.d.ts'),
		join(root, '.meeko', 'tsconfig.app.json'),
		join(root, '.meeko', 'tsconfig.server.json'),
		join(root, '.meeko', 'tsconfig.shared.json'),
		join(root, '.meeko', 'types', 'autoimports', 'server.d.ts'),
		join(root, '.meeko', 'types', 'config.d.ts'),
		join(root, '.meeko', 'tsconfig.config.json'),
	]) {
		assert.ok(listed.includes(file), `${file} in ${result.stdout}`)
		assert.ok(existsSync(file), file)
	}
	assert.ok(existsSync(join(root, '.meeko', 'generated', 'entry-server.ts')), 'the entries the tsconfigs include')
})

test("meeko types writes the declaration with the file's own letter case on a case-insensitive disk", async (context) => {
	const root = await tempProject(context, 'cli-types-case')
	await writeFile(join(root, 'package.json'), `${JSON.stringify({ private: true, type: 'module' })}\n`)
	await linkRepositoryPackages(root)
	await mkdir(join(root, 'src'), { recursive: true })
	await writeFile(join(root, 'src', 'Greeting.meeko'), '<template><p>Hola</p></template>\n')
	if (!existsSync(join(root, 'src', 'greeting.meeko'))) {
		context.skip('case-sensitive file system')
		return
	}
	const result = cli('types', join(root, 'src', 'greeting.meeko'))
	assert.equal(result.status, 0, result.stderr)
	assert.equal(result.stdout, `${join(root, '.meeko', 'types', 'src', 'Greeting.d.meeko.ts')}\n`)
	assert.ok((await readdir(join(root, '.meeko', 'types', 'src'))).includes('Greeting.d.meeko.ts'))
})

test('meeko types declares several components in one process, as one call each would, and goes on past one with errors', async (context) => {
	const root = await tempProject(context, 'cli-types-batch')
	await writeFile(join(root, 'package.json'), `${JSON.stringify({ private: true, type: 'module' })}\n`)
	await linkRepositoryPackages(root)
	await mkdir(join(root, 'src'), { recursive: true })
	const file = (name: string) => join(root, 'src', `${name}.meeko`)
	const declaration = (name: string) => join(root, '.meeko', 'types', 'src', `${name}.d.meeko.ts`)
	await writeFile(file('Child'), '<script lang="ts">\nconst props = defineProps<{ label: string }>()\n</script>\n\n<template><p>{props.label}</p></template>\n')
	await writeFile(file('Parent'), '<script lang="ts">\nimport * as Child from "./Child.meeko"\n</script>\n\n<template><Child label="Hola" /></template>\n')
	await writeFile(file('Broken'), '<script lang="ts">\nconst count: number = "uno"\n</script>\n\n<template><p>{count}</p></template>\n')

	const batch = cli('types', file('Parent'), file('Broken'), file('Child'))
	assert.equal(batch.status, 1, 'a component with errors fails the command')
	assert.match(batch.stderr, /Broken\.meeko/)
	const printed = batch.stdout.trim().split(/\r?\n/)
	assert.ok(!printed.includes(declaration('Broken')), batch.stdout)
	// The declaration of each component first, then those of the components it imports.
	assert.deepEqual(printed, [declaration('Parent'), declaration('Child'), declaration('Child')])
	const together = await Promise.all(['Parent', 'Child'].map((name) => readFile(declaration(name), 'utf8')))

	await rm(join(root, '.meeko'), { recursive: true, force: true })
	for (const name of ['Parent', 'Child']) assert.equal(cli('types', file(name)).status, 0)
	assert.deepEqual(await Promise.all(['Parent', 'Child'].map((name) => readFile(declaration(name), 'utf8'))), together, 'the same declarations as one process per component')
})

test('meeko check still checks every project with MEEKO_TSC_SINGLE_THREADED, one tsc at a time, and still reports a type error', async (context) => {
	const root = await tempProject(context, 'cli-tsc-single')
	await initFrameworkProject(root)
	await linkRepositoryPackages(root)
	const env = { ...process.env, MEEKO_TSC_SINGLE_THREADED: '1', MEEKO_TSC_CHECKERS: '1' }
	const run = () => spawnSync(process.execPath, ['--import', 'tsx', resolve('src/cli.ts'), 'check', root], { encoding: 'utf8', env })
	const clean = run()
	assert.equal(clean.status, 0, clean.stderr)
	await mkdir(join(root, 'server', 'utils'), { recursive: true })
	await writeFile(join(root, 'server', 'utils', 'broken.ts'), 'export const broken: number = "text"\n')
	const failing = run()
	assert.equal(failing.status, 1, failing.stdout)
	assert.match(failing.stderr, /Falló la comprobación con TypeScript/)
	assert.match(failing.stderr, /broken\.ts/)
})

test('meeko check --max-warnings fails when the project has more warnings than the limit, and without it warnings do not fail', async (context) => {
	const root = await tempProject(context, 'cli-max-warnings')
	await initFrameworkProject(root)
	await linkRepositoryPackages(root)
	// A route that does not say who may call it: MEEK157, a warning.
	await mkdir(join(root, 'server', 'api'), { recursive: true })
	await writeFile(join(root, 'server', 'api', 'open.get.ts'), 'export default defineApiRoute({ contentType: "response", handler: () => new Response("ok") })\n')

	const lenient = cli('check', root)
	assert.equal(lenient.status, 0, lenient.stderr)
	assert.match(lenient.stderr, /MEEK157/)
	assert.match(lenient.stdout, /: OK\n$/)

	for (const flag of [['--max-warnings', '0'], ['--max-warnings=0']]) {
		const strict = cli('check', root, ...flag)
		assert.equal(strict.status, 1, strict.stderr)
		assert.match(strict.stderr, /MEEK157/)
		assert.match(strict.stderr, /1 aviso, más del máximo de 0 que fija --max-warnings/)
		assert.doesNotMatch(strict.stdout, /OK/)
	}

	const allowed = cli('check', '--max-warnings', '1', root)
	assert.equal(allowed.status, 0, allowed.stderr)
	assert.match(allowed.stdout, /: OK\n$/)
})
