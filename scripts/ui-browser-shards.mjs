// Ejecuta un shard de las pruebas de navegador de UI, icon y la web de UI, repartidas por duración.
//
// Uso: node scripts/ui-browser-shards.mjs <índice>/<total> [--list] [--durations <archivo>]
//      node scripts/ui-browser-shards.mjs --update-weights <duraciones.json…>
//   --list            sólo imprime los archivos del shard; con --sites, los sitios que construiría.
//   --durations       escribe en <archivo> los segundos que tardó cada archivo (ver ui-browser-durations-reporter.mjs).
//   --update-weights  reescribe `ui-browser-weights.json` con la media de las duraciones de una o varias ejecuciones.
//
// `node --test-shard` reparte por posición alfabética: un archivo nuevo baraja el reparto y un shard puede
// tardar el doble que otro. Aquí cada archivo pesa lo que tardó en CI (`ui-browser-weights.json`, en
// segundos) y va al shard menos cargado, del más pesado al más ligero. Un archivo sin peso cuenta como la
// mediana, así que añadir una prueba no exige tocar los pesos. Dentro del shard los archivos siguen en serie.
//
// Sólo `markdown-editor.e2e.mjs` y las pruebas de `apps/ui` usan la salida compilada de los sitios
// (`apps/<app>/.meeko/output`); el resto monta su propia app o arranca `meeko dev`. Por eso cada shard construye únicamente los sitios que sus archivos leen, y el
// tiempo de esa construcción cuenta en el peso del archivo que la necesita.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { commandSpec, nodeOptions } from './process-utils.mjs'

const repository = new URL('../', import.meta.url)
/** Carpetas cuyos `*.e2e.mjs` forman la suite, relativas a la raíz. */
export const testFolders = ['apps/ui/tests/', 'packages/icon/tests/', 'packages/ui/tests/']
/** Segundos por archivo observados en CI, relativos a la raíz. */
export const weightsFile = 'scripts/ui-browser-weights.json'
/** Peso de un archivo cuando ninguno tiene uno registrado. */
const fallbackWeight = 30
/** Segundos de `pnpm -F <sitio> run build` en CI, que se suman al peso del archivo que lee ese sitio. */
export const siteBuildSeconds = { 'meeko-i18n-site': 15, 'meeko-ui-site': 70 }
const reporterFile = 'scripts/ui-browser-durations-reporter.mjs'
const outputReference = /apps\/([\w-]+)\/\.meeko\/output/g
/** Las pruebas de la propia web (`apps/<app>/tests/`) la arrancan con `meeko start`, que sirve esa salida. */
const siteTest = /^apps\/([\w-]+)\/tests\//g

/** Los archivos de la suite, ordenados. */
export function browserTestFiles(root = repository) {
	return testFolders
		.flatMap((folder) =>
			readdirSync(new URL(folder, root))
				.filter((file) => file.endsWith('.e2e.mjs'))
				.map((file) => folder + file),
		)
		.sort()
}

export function readWeights(root = repository) {
	return JSON.parse(readFileSync(new URL(weightsFile, root), 'utf8'))
}

/**
 * Los sitios (nombre de paquete de `apps/*`) cuya salida compilada leen los archivos, en orden alfabético.
 * @param {string[]} files Archivos de la suite, relativos a la raíz.
 */
export function sitesRead(files, root = repository) {
	const apps = new Set(files.flatMap((file) => [...file.matchAll(siteTest), ...readFileSync(new URL(file, root), 'utf8').matchAll(outputReference)].map((match) => match[1])))
	return [...apps].map((app) => JSON.parse(readFileSync(new URL(`apps/${app}/package.json`, root), 'utf8')).name).sort()
}

function median(values) {
	if (values.length === 0) return fallbackWeight
	const sorted = [...values].sort((a, b) => a - b)
	const middle = Math.floor(sorted.length / 2)
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * Reparte los archivos en `total` shards de carga parecida. Es determinista: todos los runners calculan el
 * mismo reparto, y cada archivo cae exactamente en un shard.
 */
export function assignShards(files, weights, total, extra = {}) {
	const unknown = median(files.filter((file) => Object.hasOwn(weights, file)).map((file) => weights[file]))
	const weightOf = (file) => (Object.hasOwn(weights, file) ? weights[file] : unknown) + (extra[file] ?? 0)
	const shards = Array.from({ length: total }, () => ({ files: [], load: 0 }))
	for (const file of [...files].sort((a, b) => weightOf(b) - weightOf(a) || a.localeCompare(b))) {
		const lightest = shards.reduce((best, shard) => (shard.load < best.load ? shard : best))
		lightest.files.push(file)
		lightest.load += weightOf(file)
	}
	return shards.map((shard) => shard.files.sort())
}

/** Lee `índice/total`, con 1 <= índice <= total. */
export function parseShard(value) {
	const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value ?? '')
	if (!match || Number(match[1]) > Number(match[2])) throw new Error('The shard must have the form index/total, with 1 <= index <= total')
	return { index: Number(match[1]), total: Number(match[2]) }
}

/** Peso extra de los archivos que leen un sitio: lo que tarda en construirse. */
export function buildWeights(files, root = repository) {
	return Object.fromEntries(files.flatMap((file) => [[file, sitesRead([file], root).reduce((sum, site) => sum + (siteBuildSeconds[site] ?? 0), 0)]]).filter(([, seconds]) => seconds > 0))
}

/**
 * Nuevos pesos a partir de las duraciones de una o varias ejecuciones: la media de lo observado por archivo, en
 * segundos enteros (mínimo 1). Los archivos sin observación conservan su peso y los que ya no existen se retiran.
 * @param {Record<string, number>} current Pesos actuales.
 * @param {Array<Record<string, number>>} reports Duraciones de cada ejecución (`--durations`).
 * @param {string[]} files Archivos de la suite.
 */
export function updatedWeights(current, reports, files) {
	const next = {}
	for (const file of files) {
		const observed = reports.flatMap((report) => (Object.hasOwn(report, file) ? [report[file]] : []))
		const weight = observed.length > 0 ? Math.max(1, Math.round(observed.reduce((sum, value) => sum + value, 0) / observed.length)) : current[file]
		if (weight !== undefined) next[file] = weight
	}
	return next
}

function updateWeights(reportFiles) {
	if (reportFiles.length === 0) throw new Error('--update-weights needs the duration files of at least one run')
	const reports = reportFiles.map((file) => JSON.parse(readFileSync(file, 'utf8')))
	const current = readWeights()
	const next = updatedWeights(current, reports, browserTestFiles())
	writeFileSync(new URL(weightsFile, repository), `${JSON.stringify(next, null, '\t')}\n`)
	for (const [file, weight] of Object.entries(next)) if (current[file] !== weight) console.log(`${file}: ${current[file] ?? 'sin peso'} -> ${weight}`)
	console.log(`${weightsFile}: ${Object.keys(next).length} archivos de ${reports.length} ejecución(es)`)
}

/** Ejecuta una orden de pnpm en la raíz y termina el proceso si falla. */
function pnpm(args, root) {
	const spec = commandSpec('pnpm', args)
	console.log(`[ui-browser] pnpm ${args.join(' ')}`)
	const result = spawnSync(spec.command, spec.args, { cwd: root, env: { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS || nodeOptions }, shell: spec.shell, stdio: 'inherit', windowsHide: true })
	if (result.error) throw result.error
	if (result.status !== 0) process.exit(result.status ?? 1)
}

function main() {
	const args = process.argv.slice(2)
	const update = args.indexOf('--update-weights')
	if (update !== -1) return updateWeights(args.slice(update + 1))
	const durationsAt = args.indexOf('--durations')
	const durations = durationsAt === -1 ? undefined : args[durationsAt + 1]
	if (durationsAt !== -1 && !durations) throw new Error('--durations needs a file')
	const list = args.includes('--list')
	const { index, total } = parseShard(args.find((arg, position) => (!arg.startsWith('--') && durationsAt === -1) || position !== durationsAt + 1))
	const all = browserTestFiles()
	const files = assignShards(all, readWeights(), total, buildWeights(all))[index - 1]
	const sites = sitesRead(files)
	// Sin archivos, `node --test` buscaría los suyos por todo el repositorio.
	if (list || files.length === 0) {
		console.log((args.includes('--sites') ? sites : files).join('\n'))
		return
	}
	const root = fileURLToPath(repository)
	for (const site of sites) pnpm(['-F', site, 'run', 'build'], root)
	const reporters = durations ? ['--test-reporter=spec', '--test-reporter-destination=stdout', `--test-reporter=${new URL(reporterFile, repository).href}`, `--test-reporter-destination=${durations}`] : []
	const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...reporters, ...files], { cwd: root, stdio: 'inherit' })
	if (result.error) throw result.error
	process.exitCode = result.status ?? 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
