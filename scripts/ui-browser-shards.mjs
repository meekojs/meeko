// Ejecuta un shard de las pruebas de navegador de UI, icon y la web de UI, repartidas por duración.
//
// Uso: node scripts/ui-browser-shards.mjs <índice>/<total> [--list]
//   --list  sólo imprime los archivos del shard.
//
// `node --test-shard` reparte por posición alfabética: un archivo nuevo baraja el reparto y un shard puede
// tardar el doble que otro. Aquí cada archivo pesa lo que tardó en CI (`ui-browser-weights.json`, en
// segundos) y va al shard menos cargado, del más pesado al más ligero. Un archivo sin peso cuenta como la
// mediana, así que añadir una prueba no exige tocar los pesos. Dentro del shard los archivos siguen en serie.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repository = new URL('../', import.meta.url)
/** Carpetas cuyos `*.e2e.mjs` forman la suite, relativas a la raíz. */
export const testFolders = ['apps/ui/tests/', 'packages/icon/tests/', 'packages/ui/tests/']
/** Segundos por archivo observados en CI, relativos a la raíz. */
export const weightsFile = 'scripts/ui-browser-weights.json'
/** Peso de un archivo cuando ninguno tiene uno registrado. */
const fallbackWeight = 30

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
export function assignShards(files, weights, total) {
	const unknown = median(files.filter((file) => Object.hasOwn(weights, file)).map((file) => weights[file]))
	const weightOf = (file) => (Object.hasOwn(weights, file) ? weights[file] : unknown)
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

function main() {
	const args = process.argv.slice(2)
	const list = args.includes('--list')
	const { index, total } = parseShard(args.find((arg) => arg !== '--list'))
	const files = assignShards(browserTestFiles(), readWeights(), total)[index - 1]
	// Sin archivos, `node --test` buscaría los suyos por todo el repositorio.
	if (list || files.length === 0) {
		console.log(files.join('\n'))
		return
	}
	const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], { cwd: fileURLToPath(repository), stdio: 'inherit' })
	if (result.error) throw result.error
	process.exitCode = result.status ?? 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
