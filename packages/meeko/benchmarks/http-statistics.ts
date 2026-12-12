// What benchmarks/http.ts derives from its measurements: the paired ratios of two builds, the
// memory a long run retains and the fingerprint of the fixture both were measured on.
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

const requestsPerMillion = 1_000_000
/** Directories that a build or an installation leaves in a project: not part of what was written. */
const generatedDirectories = new Set(['node_modules', '.meeko'])

/** Median of a list that is not empty; with an even count, the mean of the two in the middle. */
export function median(numbers: readonly number[]): number {
	const sorted = [...numbers].sort((a, b) => a - b)
	const middle = sorted.length >> 1
	return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/** Ratio of a target to the first one, paired by round: the drift of the machine between rounds cancels out. */
export interface PairedRatio {
	readonly median: number
	/** Its lowest and highest round: how much of the median may be noise. */
	readonly minimum: number
	readonly maximum: number
}

const rounded = (ratio: number): number => Number(ratio.toFixed(4))

/** `values[round] / first[round]` over every round. */
export function pairedRatio(values: readonly number[], first: readonly number[]): PairedRatio {
	if (!values.length || values.length !== first.length) throw new TypeError('Paired targets need the same number of rounds')
	const ratios = values.map((value, round) => value / first[round]!)
	return { median: rounded(median(ratios)), minimum: rounded(Math.min(...ratios)), maximum: rounded(Math.max(...ratios)) }
}

/**
 * The order in which a round measures its targets: as given in one round and reversed in the next,
 * so a machine that slows down within every round does not always favour the same target.
 */
export function roundOrder(targets: number, round: number): number[] {
	const order = Array.from({ length: targets }, (_, index) => index)
	return round % 2 ? order.reverse() : order
}

/** The memory left after a forced collection once the server has answered `requests`. */
export interface MemoryCheckpoint {
	readonly requests: number
	readonly heapUsedMb: number
	readonly rssMb: number
}

/** Megabytes of heap that a million requests retain: the slope of the least squares line of the checkpoints. */
export function retainedPerMillion(checkpoints: readonly MemoryCheckpoint[]): number {
	const mean = (read: (checkpoint: MemoryCheckpoint) => number) => checkpoints.reduce((sum, checkpoint) => sum + read(checkpoint), 0) / checkpoints.length
	const requests = mean((checkpoint) => checkpoint.requests)
	const heap = mean((checkpoint) => checkpoint.heapUsedMb)
	let covariance = 0
	let variance = 0
	for (const checkpoint of checkpoints) {
		covariance += (checkpoint.requests - requests) * (checkpoint.heapUsedMb - heap)
		variance += (checkpoint.requests - requests) ** 2
	}
	return variance === 0 ? 0 : Number(((covariance / variance) * requestsPerMillion).toFixed(3))
}

/**
 * SHA-256 of the files under `directory` but the generated ones, by their relative path and content: two reports with
 * different fingerprints served different applications, so their difference is not a regression.
 * Line endings do not count, so a checkout on Windows matches one on Linux.
 */
export async function directoryFingerprint(directory: string): Promise<string> {
	const entries = await readdir(directory, { recursive: true, withFileTypes: true })
	const files = entries
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name))
		.map((file) => ({ file, name: relative(directory, file).split(sep).join('/') }))
		.filter(({ name }) => !name.split('/').some((segment) => generatedDirectories.has(segment)))
		.sort((a, b) => (a.name < b.name ? -1 : 1))
	const hash = createHash('sha256')
	for (const { file, name } of files) hash.update(`${name}\0${(await readFile(file, 'utf8')).replaceAll('\r\n', '\n')}\0`)
	return hash.digest('hex')
}
