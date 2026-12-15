/** Why <UIFileInput> left a file out: its type is not one of `accept`, or `max` (one file without `multiple`) was already reached. */
export type FileRejection = 'max' | 'type'

/** A file that <UIFileInput> left out, and why. */
export interface RejectedFile {
	readonly file: File
	readonly reason: FileRejection
}

/** The files of a choice or a drop split as the control takes them. */
export interface FileSelection {
	readonly accepted: readonly File[]
	readonly rejected: readonly RejectedFile[]
}

/**
 * Whether a file is one of those that the `accept` of an `<input type="file">` names, which is how the browser reads it: a
 * comma-separated list of extensions (`.pdf`), types (`image/png`) and groups of types (`image/*`), without regard to case. The
 * dialog of the browser filters with it, but a dropped file or a file picked with «All files» is not filtered, so the control
 * checks it again. Without `accept` every file is one.
 *
 * @example
 * ```ts
 * acceptsFile(new File([], 'cat.PNG', { type: 'image/png' }), 'image/*,.pdf') // true
 * ```
 */
export function acceptsFile(file: Pick<File, 'name' | 'type'>, accept: string | undefined): boolean {
	const tokens = (accept ?? '')
		.split(',')
		.map((token) => token.trim().toLowerCase())
		.filter(Boolean)
	if (tokens.length === 0) return true
	const name = file.name.toLowerCase()
	const type = file.type.toLowerCase()
	return tokens.some((token) => (token.startsWith('.') ? name.endsWith(token) : token.endsWith('/*') ? type.startsWith(token.slice(0, -1)) : type === token))
}

/**
 * The files of a choice or a drop as <UIFileInput> takes them, in order: those that `accept` does not name are left out, and
 * so are those past `limit` (the files it takes in all). A file that is of another type does not use up the `limit`.
 *
 * @example
 * ```ts
 * splitFiles(files, 'image/*', 2) // { accepted: [first two images], rejected: [{ file, reason: 'type' }, …] }
 * ```
 */
export function splitFiles(files: readonly File[], accept: string | undefined, limit: number): FileSelection {
	const accepted: File[] = []
	const rejected: RejectedFile[] = []
	for (const file of files) {
		if (!acceptsFile(file, accept)) rejected.push({ file, reason: 'type' })
		else if (accepted.length >= limit) rejected.push({ file, reason: 'max' })
		else accepted.push(file)
	}
	return { accepted, rejected }
}
