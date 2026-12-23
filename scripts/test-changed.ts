// bun run test:changed: ejecuta sólo las pruebas asociadas a los archivos editados.
//
// Uso: bun scripts/test-changed.ts [--base <ref>] [--list] [--no-build] [--timeout <segundos>] [rutas...]
//   (sin argumentos)  archivos cambiados respecto a HEAD: staged, unstaged y sin seguimiento.
//   --base <ref>      compara con `git merge-base <ref> HEAD` (una rama entera).
//   --list            sólo imprime qué ejecutaría.
//   --no-build        no construye el `dist` que necesiten las pruebas y omite `package:smoke`, que empaqueta.
//   --max-transitive <n>  tope de pruebas por dependencia transitiva (25); los directos nunca se recortan.
//   --timeout <s>     tope por paquete (por defecto 600 s).
//   rutas             sustituyen a la detección con git.
//
// Cómo decide qué ejecutar, de más a menos preciso:
//   1. Un archivo de prueba (`*.test.ts|mjs`, de primer nivel en `tests/` o `scripts/`) se ejecuta a sí mismo.
//   2. Un archivo de un paquete: las pruebas que lo importan directa o transitivamente (grafo de imports
//      relativos estáticos de `src/`, `tests/` y `scripts/`, analizado con expresiones regulares).
//   3. Respaldo por nombre, porque muchas pruebas ejecutan `dist/cli.js` en vez de importar `src/`: pruebas
//      del mismo paquete cuyo nombre contiene el nombre base del archivo (siempre) o el de su carpeta (sólo si
//      nada más coincidió), y el mapa manual MANUAL_MAP de abajo.
//   4. Sin coincidencias: «sin pruebas asociadas». Nunca se ejecuta la suite completa.
// Los `*.e2e.*` jamás se ejecutan; se listan como omitidos.
// Si cambia lo que publica el núcleo (PUBLISHED_CORE), ejecuta además su `package:smoke`: el consumidor externo
// del paquete ve lo que las pruebas del monorepo no, como un tipo sin declarar en las `.d.ts`.
//
// Límites conocidos: no sigue imports por nombre de paquete (`@meekojs/meeko`), ni rutas construidas en
// tiempo de ejecución, ni lecturas de archivos (fixtures); un cambio en un paquete del que depende otro no
// lanza las pruebas del dependiente.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export interface TestPackage {
	name: string
	dir: string
	testDirectory: string
	/** Ejecutor de pruebas y sus opciones: `['bun', 'test', '--isolate']`. */
	runner: string[] | undefined
	builds: boolean
}

export interface FileReason {
	file: string
	reason: string
}

export interface CappedFile {
	file: string
	count: number
}

/** Cada prueba con los motivos por los que se ejecuta, agrupadas por paquete. */
export type TestRuns = Map<TestPackage, Map<string, Set<string>>>

export interface ChangedMapping {
	runs: TestRuns
	skipped: FileReason[]
	unmatched: FileReason[]
	capped: CappedFile[]
	/** Archivos cambiados que obligan a ejecutar `package:smoke`. */
	smoke: string[]
	packages: TestPackage[]
}

export interface Options {
	base: string | undefined
	list: boolean
	build: boolean
	timeout: number
	maxTransitive: number
	paths: string[]
}

interface PackageManifest {
	name?: string
	scripts?: { build?: string; test?: string }
}

/**
 * Mapa manual para casos que ni el grafo ni el nombre resuelven. Clave: ruta (o prefijo de carpeta
 * terminado en `/`) relativa a la raíz; valor: globs (`*` sólo en el nombre) de pruebas a ejecutar.
 */
export const MANUAL_MAP: Record<string, string[]> = {
	'packages/meeko/src/cli.ts': ['packages/meeko/tests/cli*.test.ts'],
	'packages/meeko/src/check.ts': ['packages/meeko/tests/check*.test.ts'],
	'packages/meeko/src/build.ts': ['packages/meeko/tests/build*.test.ts'],
	'packages/meeko/src/init.ts': ['packages/meeko/tests/init*.test.ts'],
	'packages/meeko/src/language-server/': ['packages/meeko/tests/language-server*.test.ts'],
}

const CORE_DIRECTORY = 'packages/meeko'
/** Lo que se publica del núcleo (menos sus textos) y el script que lo construye. */
const PUBLISHED_CORE = /^(?:packages\/meeko\/(?:src\/(?!.*\.md$)|bin\/|package\.json$|tsconfig(?:\.build)?\.json$)|scripts\/build-package\.ts$)/

const BUN_TEST = ['bun', 'test', '--timeout=120000', '--isolate']
/** Runners que no se pueden leer del script `test`: el de meeko lo delega en `scripts/run-tests.ts`. */
const RUNNER_OVERRIDES: Record<string, string[]> = { '@meekojs/meeko': BUN_TEST }

const GENERIC_STEMS = new Set(['index', 'types', 'utils', 'util', 'main', 'constants', 'shared', 'core', 'config', 'internal', 'src', 'app', 'tests'])
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js', '.cjs']
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', '.meeko', '.git', '.turbo', '.dist-building', '.output'])
const TEST_FILE = /\.test\.(?:ts|mjs)$/
const E2E_FILE = /\.e2e\.[cm]?[jt]sx?$/

const toPosix = (path: string) => path.split(sep).join('/')

/** Archivos (rutas relativas a `root`, con `/`) bajo `directory`, sin carpetas generadas. */
function walk(root: string, directory: string, maxDepth = Infinity, depth = 0): string[] {
	const base = join(root, directory)
	if (!existsSync(base)) return []
	const files: string[] = []
	for (const entry of readdirSync(base, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			if (SKIPPED_DIRECTORIES.has(entry.name) || depth >= maxDepth) continue
			files.push(...walk(root, posix.join(toPosix(directory), entry.name), maxDepth, depth + 1))
		} else files.push(posix.join(toPosix(directory), entry.name))
	}
	return files
}

/** Tokens del ejecutor de un script `test`: `bun test --isolate ./tests/*.test.ts` → `['bun', 'test', '--isolate']`. */
export function parseRunner(script: string) {
	for (const segment of script.split('&&')) {
		const tokens = segment.trim().split(/\s+/)
		const index = tokens[0] === 'bun' && tokens[1] === 'test' ? 1 : tokens.indexOf('--test')
		if (index < 0) continue
		const runner = tokens.slice(0, index + 1)
		for (const token of tokens.slice(index + 1)) {
			if (!token.startsWith('--')) break
			runner.push(token)
		}
		return runner
	}
}

/** Paquetes con pruebas: `packages/*` y `apps/*` con runner legible, más `scripts/` como paquete raíz. */
export function discoverPackages(root: string): TestPackage[] {
	const packages: TestPackage[] = [{ name: '(scripts)', dir: '.', testDirectory: 'scripts', runner: BUN_TEST, builds: false }]
	for (const group of ['packages', 'apps']) {
		if (!existsSync(join(root, group))) continue
		for (const entry of readdirSync(join(root, group), { withFileTypes: true })) {
			const manifest = join(root, group, entry.name, 'package.json')
			if (!entry.isDirectory() || !existsSync(manifest)) continue
			const metadata: PackageManifest = JSON.parse(readFileSync(manifest, 'utf8'))
			const runner = RUNNER_OVERRIDES[metadata.name ?? ''] ?? (metadata.scripts?.test ? parseRunner(metadata.scripts.test) : undefined)
			packages.push({ name: metadata.name ?? entry.name, dir: `${group}/${entry.name}`, testDirectory: `${group}/${entry.name}/tests`, runner, builds: Boolean(metadata.scripts?.build) })
		}
	}
	return packages
}

/** Imports relativos estáticos de un texto: `from './x'`, `import './x'`, `import('./x')`, `require('./x')`. */
export function importsOf(text: string) {
	const found = new Set<string>()
	for (const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"])(\.{1,2}(?:\/[^'"\n]*)?)\1/g)) found.add(match[2] ?? '')
	return [...found]
}

/** Archivo de `files` al que apunta `specifier` desde `importer` (extensión `.js`→`.ts`, `.ts`, `.mjs`, `/index`). */
export function resolveImport(specifier: string, importer: string, files: ReadonlySet<string>) {
	const target = posix.normalize(posix.join(posix.dirname(importer), specifier))
	const swapped = target.replace(/\.(?:js|mjs|cjs)$/, '')
	const candidates = [target, ...SOURCE_EXTENSIONS.map((extension) => target + extension), ...SOURCE_EXTENSIONS.map((extension) => swapped + extension), ...SOURCE_EXTENSIONS.map((extension) => `${target}/index${extension}`)]
	return candidates.find((candidate) => files.has(candidate))
}

/** Grafo inverso de imports: archivo → archivos que lo importan. Cubre `src/`, `tests/` y `scripts/` de cada paquete. */
export function buildReverseGraph(root: string, packages: TestPackage[]) {
	const directories = new Set(packages.flatMap((pkg) => (pkg.dir === '.' ? ['scripts'] : [`${pkg.dir}/src`, `${pkg.dir}/tests`])))
	const files = new Set([...directories].flatMap((directory) => walk(root, directory).filter((file) => SOURCE_EXTENSIONS.includes(posix.extname(file)))))
	const reverse = new Map<string, Set<string>>()
	for (const file of files) {
		for (const specifier of importsOf(readFileSync(join(root, file), 'utf8'))) {
			const imported = resolveImport(specifier, file, files)
			if (!imported || imported === file) continue
			const importers = reverse.get(imported) ?? new Set<string>()
			reverse.set(imported, importers.add(file))
		}
	}
	return reverse
}

/** Pruebas ejecutables de cada paquete: `*.test.ts|mjs` de primer nivel (como los globs de sus scripts `test`), sin e2e. */
function collectTests(root: string, packages: TestPackage[]) {
	const tests = new Map<TestPackage, string[]>()
	const nested = new Set<string>()
	for (const pkg of packages) {
		const all = walk(root, pkg.testDirectory).filter((file) => TEST_FILE.test(file) && !E2E_FILE.test(file))
		const direct = all.filter((file) => posix.dirname(file) === pkg.testDirectory)
		tests.set(pkg, direct)
		for (const file of all) if (!direct.includes(file)) nested.add(file)
	}
	return { tests, nested }
}

function globToRegExp(glob: string) {
	return new RegExp(
		`^${glob
			.split('*')
			.map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
			.join('[^/]*')}$`,
	)
}

/** Nombre base en minúsculas sin ninguna extensión: `Counter.generated.ts` → `counter`. */
function nameOf(file: string) {
	const [stem = ''] = posix.basename(file).split('.')
	return stem.toLowerCase()
}

const usable = (stem: string) => stem.length >= 4 && !GENERIC_STEMS.has(stem)

/**
 * Decide qué pruebas ejecutar para `changed` (rutas relativas a `root`).
 * Devuelve `{ runs: Map<paquete, Map<prueba, Set<motivo>>>, skipped, unmatched }`.
 */
export function mapChanged(root: string, changed: string[], { maxTransitive = 25, build = true }: { maxTransitive?: number; build?: boolean } = {}): ChangedMapping {
	const packages = discoverPackages(root)
	const reverse = buildReverseGraph(root, packages)
	const { tests, nested } = collectTests(root, packages)
	const packageOf = (file: string) => packages.filter((pkg) => pkg.dir !== '.' && file.startsWith(`${pkg.dir}/`)).sort((a, b) => b.dir.length - a.dir.length)[0] ?? (file.startsWith('scripts/') ? packages[0] : undefined)
	const testToPackage = new Map([...tests].flatMap(([pkg, list]) => list.map((file) => [file, pkg])))
	const runs: TestRuns = new Map()
	const skipped: FileReason[] = []
	const unmatched: FileReason[] = []
	const capped: CappedFile[] = []
	const add = (test: string, reason: string) => {
		const pkg = testToPackage.get(test)
		if (!pkg?.runner) return false
		const tests = runs.get(pkg) ?? new Map<string, Set<string>>()
		runs.set(pkg, tests)
		const reasons = tests.get(test) ?? new Set<string>()
		tests.set(test, reasons.add(reason))
		return true
	}

	for (const file of changed) {
		if (E2E_FILE.test(file)) {
			skipped.push({ file, reason: 'e2e: nunca se ejecuta' })
			continue
		}
		if (nested.has(file)) {
			skipped.push({ file, reason: 'prueba fuera del glob de primer nivel del paquete' })
			continue
		}
		if (testToPackage.has(file)) {
			add(file, 'cambiada')
			continue
		}
		if (!existsSync(join(root, file))) {
			unmatched.push({ file, reason: 'eliminado' })
			continue
		}
		const pkg = packageOf(file)
		if (!pkg) {
			unmatched.push({ file, reason: 'fuera de los paquetes con pruebas' })
			continue
		}
		let matched = 0

		// 2. Grafo de imports. Los importadores directos se ejecutan siempre; los transitivos sólo si no son
		// demasiados: un módulo central (config, utilidades) arrastraría casi toda la suite.
		const seen = new Set([file])
		const queue = [file]
		const transitive: string[] = []
		// El iterador también recorre lo que se añade a la cola mientras tanto.
		for (const current of queue) {
			for (const importer of reverse.get(current) ?? []) {
				if (seen.has(importer)) continue
				seen.add(importer)
				queue.push(importer)
				if (!testToPackage.has(importer)) continue
				if (current === file) {
					if (add(importer, `${file} (importa)`)) matched++
				} else transitive.push(importer)
			}
		}
		if (transitive.length <= maxTransitive) {
			for (const test of transitive) if (add(test, `${file} (importa transitivo)`)) matched++
		} else capped.push({ file, count: transitive.length })

		// 3. Mapa manual y respaldo por nombre.
		for (const [key, globs] of Object.entries(MANUAL_MAP)) {
			if (key.endsWith('/') ? !file.startsWith(key) : file !== key) continue
			for (const glob of globs) {
				const pattern = globToRegExp(glob)
				for (const test of testToPackage.keys()) if (pattern.test(test) && add(test, `${file} (mapa manual)`)) matched++
			}
		}
		const siblings = (tests.get(pkg) ?? []).filter((test) => testToPackage.get(test) === pkg)
		const stem = nameOf(file)
		if (usable(stem)) for (const test of siblings) if (nameOf(test).includes(stem) && add(test, `${file} (nombre)`)) matched++
		const folder = posix.basename(posix.dirname(file)).toLowerCase()
		if (!matched && usable(folder)) for (const test of siblings) if (nameOf(test).includes(folder) && add(test, `${file} (carpeta)`)) matched++

		if (!matched) unmatched.push({ file, reason: pkg.runner ? 'sin pruebas asociadas' : 'sin pruebas asociadas (el paquete no tiene runner de pruebas)' })
	}
	const smoke = changed.filter((file) => PUBLISHED_CORE.test(file))
	// `bun pm pack` construye `dist` antes de empaquetar, así que no hay forma de probarlo sin construir.
	if (!build && smoke.length) skipped.push({ file: 'package:smoke', reason: '--no-build: empaquetar construye dist' })
	return { runs, skipped, unmatched, capped, smoke: build ? smoke : [], packages }
}

/**
 * ¿Hay que construir el paquete antes de sus pruebas? Los de `packages/`, siempre: tardan alrededor de un segundo y
 * muchas pruebas usan su `dist` sin nombrarlo, al enlazarlo en un proyecto temporal. Una web, que tarda más, sólo si
 * alguna de sus pruebas nombra `dist/`.
 */
function needsBuild(root: string, pkg: TestPackage, tests: string[]) {
	if (!pkg.builds) return false
	return pkg.dir.startsWith('packages/') || tests.some((test) => /\bdist\//.test(readFileSync(join(root, test), 'utf8')))
}

function git(root: string, ...args: string[]) {
	const result = spawnSync('git', ['--no-optional-locks', ...args], { cwd: root, encoding: 'utf8', windowsHide: true })
	if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.trim()}`)
	return result.stdout.split('\n').filter(Boolean)
}

/** Archivos cambiados respecto a HEAD (o al merge-base con `base`), más los sin seguimiento. */
export function changedFiles(root: string, base?: string) {
	const [from = 'HEAD'] = base ? git(root, 'merge-base', base, 'HEAD') : []
	return [...new Set([...git(root, 'diff', '--name-only', from), ...git(root, 'ls-files', '--others', '--exclude-standard', '--', '.')])].sort()
}

export function parseArguments(argv: string[]): Options {
	const options: Options = { base: undefined, list: false, build: true, timeout: 600, maxTransitive: 25, paths: [] }
	for (let index = 0; index < argv.length; index++) {
		const argument = argv[index] ?? ''
		if (argument === '--list') options.list = true
		else if (argument === '--no-build') options.build = false
		else if (argument === '--base') options.base = argv[++index]
		else if (argument === '--max-transitive') options.maxTransitive = Number(argv[++index])
		else if (argument === '--timeout') options.timeout = Number(argv[++index])
		else if (argument.startsWith('--')) throw new Error(`Opción desconocida: ${argument}`)
		else options.paths.push(argument)
	}
	if (options.base === undefined && argv.includes('--base')) throw new Error('--base necesita una referencia')
	if (!Number.isFinite(options.timeout) || options.timeout <= 0) throw new Error('--timeout necesita un número positivo de segundos')
	return options
}

/** El primer motivo y cuántos más hay. */
const firstOf = (reasons: Iterable<string>) => {
	const [first, ...others] = reasons
	return `${first}${others.length ? ` (+${others.length})` : ''}`
}

function describe({ runs, skipped, unmatched, capped, smoke }: ChangedMapping, root: string, withBuild: boolean) {
	const lines = ['Pruebas a ejecutar:']
	if (!runs.size) lines.push('  (ninguna)')
	for (const [pkg, map] of runs) {
		const build = needsBuild(root, pkg, [...map.keys()])
		lines.push(`  ${pkg.dir === '.' ? 'scripts' : pkg.dir} [${pkg.runner?.join(' ')}]${build && withBuild ? ' (construye dist antes)' : ''}`)
		for (const [test, reasons] of map) lines.push(`    ${relative(pkg.dir === '.' ? '' : pkg.dir, test) || test}  <- ${firstOf(reasons)}`)
	}
	if (smoke.length) lines.push('Consumidor externo del paquete:', `  ${CORE_DIRECTORY}: bun run package:smoke  <- ${firstOf(smoke)}`)
	if (capped.length) lines.push('Dependientes transitivos omitidos por ser demasiados (--max-transitive):', ...capped.map(({ file, count }) => `  ${file}  (${count} pruebas)`))
	if (skipped.length) lines.push('Omitidos:', ...skipped.map(({ file, reason }) => `  ${file}  (${reason})`))
	if (unmatched.length) lines.push('Sin pruebas asociadas:', ...unmatched.map(({ file, reason }) => `  ${file}  (${reason})`))
	return lines
}

function run(command: string, args: string[], cwd: string, timeoutSeconds: number) {
	const result = spawnSync(command, args, {
		cwd,
		stdio: 'inherit',
		windowsHide: true,
		shell: process.platform === 'win32' && command !== process.execPath,
		timeout: timeoutSeconds * 1000,
		killSignal: 'SIGKILL',
		env: { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, '--max-old-space-size=8192'].filter(Boolean).join(' ') },
	})
	const error: NodeJS.ErrnoException | undefined = result.error
	if (error) {
		console.error(`  ${command}: ${error.code === 'ETIMEDOUT' ? `tiempo agotado (${timeoutSeconds} s)` : error.message}`)
		return 1
	}
	return result.status ?? 1
}

export async function main(argv: string[] = process.argv.slice(2), root: string = resolve(dirname(fileURLToPath(import.meta.url)), '..')) {
	const options = parseArguments(argv)
	const changed = options.paths.length ? [...new Set(options.paths.map((path) => toPosix(relative(root, resolve(path)))))].sort() : changedFiles(root, options.base)
	console.log(`Archivos cambiados (${changed.length})${options.base ? ` respecto a ${options.base}` : ''}`)
	if (!changed.length) return 0
	const mapping = mapChanged(root, changed, { maxTransitive: options.maxTransitive, build: options.build })
	const { runs, skipped, unmatched } = mapping
	console.log(describe(mapping, root, options.build).join('\n'))
	if (options.list) return 0

	const failures: string[] = []
	const executed: { label: string; detail: string; status: number }[] = []
	for (const [pkg, map] of runs) {
		const cwd = join(root, pkg.dir)
		// `./`: sin él, `bun test` toma la ruta como un filtro.
		const files = [...map.keys()].map((test) => `./${toPosix(relative(cwd, join(root, test)))}`)
		const label = pkg.dir === '.' ? 'scripts' : pkg.dir
		if (options.build && needsBuild(root, pkg, [...map.keys()])) {
			console.log(`\n> ${label}: bun run --filter ${pkg.name} build`)
			if (run('bun', ['run', '--filter', pkg.name, 'build'], root, options.timeout) !== 0) {
				failures.push(`${label} (build)`)
				continue
			}
		}
		const [command = '', ...rest] = pkg.runner ?? []
		console.log(`\n> ${label}: ${pkg.runner?.join(' ')} ${files.length} archivo(s)`)
		const status = run(command === 'bun' ? process.execPath : command, [...rest, ...files], cwd, options.timeout)
		executed.push({ label, detail: `${files.length} archivo(s) de prueba`, status })
		if (status !== 0) failures.push(label)
	}
	// Al final: es el paso más lento, y las pruebas dan antes su resultado.
	if (mapping.smoke.length) {
		console.log(`\n> ${CORE_DIRECTORY}: bun run package:smoke`)
		const status = run(process.execPath, ['run', 'package:smoke'], join(root, CORE_DIRECTORY), options.timeout)
		executed.push({ label: CORE_DIRECTORY, detail: 'package:smoke', status })
		if (status !== 0) failures.push(`${CORE_DIRECTORY} (package:smoke)`)
	}

	console.log('\nResumen')
	console.log(`  Archivos cambiados: ${changed.length}`)
	for (const { label, detail, status } of executed) console.log(`  ${status === 0 ? 'ok   ' : 'FALLA'} ${label}: ${detail}`)
	console.log(`  Omitidos: ${skipped.length}`)
	console.log(`  Sin pruebas asociadas: ${unmatched.length}${unmatched.length ? ` (${unmatched.map(({ file }) => basename(file)).join(', ')})` : ''}`)
	if (failures.length) console.log(`  Fallos: ${failures.join(', ')}`)
	return failures.length ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	process.exitCode = await main().catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : error)
		return 1
	})
}
