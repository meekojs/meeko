// Comprobaciones de los CHANGELOG.md que no dependen de una revisión humana.
//
// Uso:
//   node scripts/changelog-check.ts [--base <ref>]      falla si el cambio añade líneas nuevas (netas) bajo una
//                                                        sección `## x.y.z — fecha` cuya etiqueta `vx.y.z` ya existe,
//                                                        o enlaces relativos a un archivo que no existe
//   node scripts/changelog-check.ts --fix-links <md…>   sustituye `../../docs/<página>.md` por su URL de meekojs.com/docs
//
// Una entrada escrita bajo una versión ya publicada no se anuncia nunca: pasó con nueve entradas de @meekojs/ui, que
// hubo que mover a mano al preparar la 1.16.0. Reescribir una línea de una sección publicada (una errata, un enlace)
// no cuenta: sólo las líneas netas añadidas. Tampoco cuentan las que la etiqueta ya lleva en esa sección: son las notas de
// una versión publicada desde otra rama (la 1.x), que se copian a `main`.
//
// Qué se compara: con `--base`, esa revisión contra el árbol de trabajo. Sin ella, `HEAD^1` si `HEAD` es una fusión (el
// checkout de una PR en GitHub Actions) o, si no, la base común con `origin/main` (o `main`). Las etiquetas salen de
// `git tag`: en CI hay que traerlas antes (`git fetch --no-tags --depth=1 origin 'refs/tags/v*:refs/tags/v*'`).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repository = fileURLToPath(new URL('../', import.meta.url))
/** Dirección pública de las páginas de la documentación, que vive en la base de datos y no en `docs/`. */
export const DOCS_URL = 'https://meekojs.com/docs/'
const releaseHeading = /^## (\d+\.\d+\.\d+)(?:\s|$)/
const hunkHeader = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/
const relativeLink = /\]\(((?:\.\.?\/)[^)\s#]*)(#[^)]*)?\)/g
/** `../../docs/<página>.md`: las páginas de primer nivel de la documentación que se borraron del repositorio. */
const retiredDocsLink = /\]\((?:\.\.\/)+docs\/([\w.-]+)\.md(#[^)]*)?\)/g

/** Un bloque de `git diff`: las líneas añadidas (número en el archivo nuevo) y cuántas se quitaron. */
export interface Hunk {
	added: { line: number; text: string }[]
	removed: number
}

/**
 * Los cambios de un archivo a partir de `git diff -U0`.
 * @param diff Salida de `git diff -U0 -- <archivo>`.
 * @returns Un elemento por bloque, con las líneas añadidas (número en el archivo nuevo) y cuántas se quitaron.
 */
export function parseHunks(diff: string): Hunk[] {
	const hunks: Hunk[] = []
	let hunk: Hunk | undefined
	let line = 0
	for (const text of diff.split('\n')) {
		const header = hunkHeader.exec(text)
		if (header) {
			hunk = { added: [], removed: 0 }
			hunks.push(hunk)
			line = Number(header[2])
		} else if (hunk && text.startsWith('+') && !text.startsWith('+++')) hunk.added.push({ line: line++, text: text.slice(1) })
		else if (hunk && text.startsWith('-') && !text.startsWith('---')) hunk.removed++
	}
	return hunks
}

/** La versión de la sección de `## x.y.z` que contiene la línea (empezando en 1), o `undefined` si está antes de la primera. */
export function versionAt(markdown: string, line: number) {
	let version: string | undefined
	for (const [index, text] of markdown.split('\n').entries()) {
		if (index + 1 > line) break
		const heading = releaseHeading.exec(text)
		if (heading) version = heading[1]
		else if (text.startsWith('## ')) version = undefined
	}
	return version
}

/**
 * Las líneas nuevas que cayeron en una sección ya publicada. Un bloque que quita tantas líneas como añade es una
 * reescritura y no cuenta.
 * @param markdown El CHANGELOG nuevo.
 * @param hunks Sus cambios.
 * @param released Versiones con etiqueta, sin la `v`.
 * @param taggedMarkdown El CHANGELOG de la etiqueta de una versión, cuyas líneas de esa sección sí se publicaron.
 */
export function entriesInReleasedSections(markdown: string, hunks: Hunk[], released: ReadonlySet<string>, taggedMarkdown: (version: string) => string | undefined = () => undefined) {
	const published = new Map<string, ReadonlySet<string>>()
	const wasPublished = (version: string, text: string) => {
		let lines = published.get(version)
		if (!lines) published.set(version, (lines = sectionLines(taggedMarkdown(version) ?? '', version)))
		return lines.has(text)
	}
	return hunks
		.filter((hunk) => hunk.added.length > hunk.removed)
		.flatMap((hunk) => hunk.added.map(({ line, text }) => ({ line, text, version: versionAt(markdown, line) })))
		.filter(({ text, version }) => text.trim() !== '' && version !== undefined && released.has(version) && !wasPublished(version, text))
}

/** Las líneas de la sección `## <version>`, con su encabezado. */
function sectionLines(markdown: string, version: string): ReadonlySet<string> {
	const lines = new Set<string>()
	let current: string | undefined
	for (const text of markdown.split('\n')) {
		if (text.startsWith('## ')) current = releaseHeading.exec(text)?.[1]
		if (current === version) lines.add(text)
	}
	return lines
}

/** Los enlaces relativos de las líneas añadidas que no llevan a ningún archivo. */
export function brokenLinks(hunks: Hunk[], directory: string, exists: (path: string) => boolean = existsSync) {
	return hunks.flatMap((hunk) => hunk.added).flatMap(({ line, text }) => [...text.matchAll(relativeLink)].map((match) => ({ line, target: match[1] ?? '' })).filter(({ target }) => !exists(resolve(directory, target))))
}

/**
 * Sustituye los enlaces a las páginas retiradas de `docs/` por su URL pública. Las páginas de la referencia
 * (`docs/reference/…`) no tienen una URL que se pueda deducir del archivo y se devuelven sin tocar.
 */
export function fixRetiredLinks(text: string, exists: (path: string) => boolean = existsSync, directory = repository): { text: string; fixed: number } {
	let fixed = 0
	const result = text.replace(retiredDocsLink, (link: string, page: string, fragment: string = '') => {
		if (exists(resolve(directory, 'docs', `${page}.md`))) return link
		fixed++
		return `](${DOCS_URL}${page}${fragment})`
	})
	return { text: result, fixed }
}

function git(args: string[]) {
	return execFileSync('git', ['--no-optional-locks', ...args], { cwd: repository, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

function tryGit(args: string[]) {
	try {
		return git(args).trim()
	} catch {
		return undefined
	}
}

/** Con qué se compara el árbol de trabajo (ver el encabezado). */
function defaultBase() {
	if (tryGit(['rev-parse', '--verify', '--quiet', 'HEAD^2'])) return 'HEAD^1'
	return tryGit(['merge-base', 'HEAD', 'origin/main']) ?? tryGit(['merge-base', 'HEAD', 'main'])
}

function check(base: string | undefined) {
	if (!base) throw new Error('No hay con qué comparar: pasa --base <ref> o trae origin/main')
	const released = new Set(
		git(['tag', '--list', 'v[0-9]*'])
			.split('\n')
			.filter(Boolean)
			.map((tag) => tag.slice(1)),
	)
	const files = git(['diff', '--name-only', '--diff-filter=AM', base, '--', '*CHANGELOG.md']).split('\n').filter(Boolean)
	const problems: string[] = []
	for (const file of files) {
		const hunks = parseHunks(git(['diff', '-U0', base, '--', file]))
		const markdown = readFileSync(resolve(repository, file), 'utf8')
		for (const { line, version } of entriesInReleasedSections(markdown, hunks, released, (tagged) => tryGit(['show', `v${tagged}:${file}`]))) {
			problems.push(`${file}:${line}: línea nueva bajo «## ${version}», que ya tiene la etiqueta v${version}. Muévela a la sección de la versión que se publicará.`)
		}
		for (const { line, target } of brokenLinks(hunks, dirname(resolve(repository, file)))) {
			problems.push(`${file}:${line}: el enlace ${target} no lleva a ningún archivo. Las páginas de la documentación se enlazan por su URL (${DOCS_URL}<página>).`)
		}
	}
	for (const problem of problems) console.error(problem)
	console.log(`${files.length} CHANGELOG revisado(s) contra ${base}: ${problems.length} problema(s)`)
	return problems.length === 0 ? 0 : 1
}

function main() {
	const args = process.argv.slice(2)
	const fix = args.indexOf('--fix-links')
	if (fix !== -1) {
		for (const file of args.slice(fix + 1)) {
			const { text, fixed } = fixRetiredLinks(readFileSync(file, 'utf8'))
			if (fixed > 0) writeFileSync(file, text)
			console.log(`${file}: ${fixed} enlace(s) sustituido(s)`)
		}
		return 0
	}
	const baseAt = args.indexOf('--base')
	return check(baseAt === -1 ? defaultBase() : args[baseAt + 1])
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main()
