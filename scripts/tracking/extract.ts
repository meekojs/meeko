import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const DATA_FILE = 'data.json'
const HASH_LENGTH = 8
const COMMIT_MARK = '@'
const FIELD_SEPARATOR = '|'
const UNKNOWN_KIND = 'otro'
const CONVENTIONAL_SUBJECT = /^([a-z]+)(?:\(([^)]*)\))?!?:\s*(.*)$/
const REPOSITORY = 'meekojs/meeko'
const ISSUE_FIELDS = 'number,title,state,stateReason,labels,createdAt,closedAt,closedByPullRequestsReferences'
const ISSUE_LIMIT = 2000
const PRIORITY_LABEL = /^priority:(critical|high|medium|low)$/
const PRIORITY_NAMES: Record<string, string> = { critical: 'alta', high: 'alta', low: 'baja', medium: 'media' }
const NO_GROUP = 'Sin etiqueta'
const PR_SUBJECT = /^Merge pull request #(\d+)\b|\(#(\d+)\)$/
const ROADMAP_FILE = 'docs/roadmap.md'
const ROADMAP_MILESTONE = /^## (\S+) — (.*)$/
const ROADMAP_DUE = /^- \*\*Fecha objetivo:\*\*\s*(\d{4}-\d{2}-\d{2})/
const ROADMAP_GOAL = /^- \*\*Meta:\*\*\s*(.*)$/
const ROADMAP_ITEM = /^- (?!\*\*)(.+)$/
const ROADMAP_ISSUE = /^#(\d+)(?:\s+(.*))?$/

export interface Tag {
	name: string
	ts: number
}

/** Un commit: hash, fecha Unix, tipo, ámbito, mensaje, líneas añadidas y eliminadas y versión. */
export interface Commit {
	a: number
	d: number
	h: string
	k: string
	m: string
	s: string
	t: number
	v: string
}

export interface Issue {
	date: string
	dropped: boolean
	group: string
	number: number
	p: string
	stage: 'open' | 'merged' | 'released'
	title: string
	version: string
}

export interface Milestone<Item = { note: string; number: number }> {
	due: string
	goal: string
	items: Item[]
	title: string
	version: string
}

/** Una incidencia tal como la dan `gh` o el tablero; los datos son externos y pueden faltar. */
interface RawIssue {
	number?: unknown
	/** Sólo en la exportación del tablero, que trae las de todos los repositorios. */
	repo?: unknown
	title?: unknown
	state?: unknown
	stateReason?: unknown
	labels?: (string | { name: string })[] | null
	status?: unknown
	priority?: unknown
	createdAt?: unknown
	closedByPullRequestsReferences?: { number: number }[] | null
}

type RawIssues = RawIssue[] | { items?: RawIssue[]; data?: { items?: RawIssue[] } }

function git(root: string, args: string[]) {
	return execFileSync('git', ['--no-optional-locks', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

function lines(text: string) {
	return text.split('\n').filter(Boolean)
}

/** Lee las etiquetas de versión (`v1.2.3`) en orden ascendente. */
function readTags(root: string): Tag[] {
	return lines(git(root, ['tag', '--list', 'v[0-9]*', '--sort=version:refname', `--format=%(refname:short)${FIELD_SEPARATOR}%(creatordate:unix)`])).map((line) => {
		const [name = '', ts] = line.split(FIELD_SEPARATOR)
		return { name, ts: Number(ts) }
	})
}

/** Asigna a cada commit (con sus fusiones, si `merges`) la primera versión que lo contiene. */
function readVersions(root: string, tags: Tag[], merges = false) {
	const versions = new Map<string, string>()
	let previous: string | undefined
	for (const tag of tags) {
		const range = previous ? `${previous}..${tag.name}` : tag.name
		for (const hash of lines(git(root, ['rev-list', ...(merges ? [] : ['--no-merges']), `--abbrev=${HASH_LENGTH}`, '--abbrev-commit', range]))) {
			if (!versions.has(hash)) versions.set(hash, tag.name)
		}
		previous = tag.name
	}
	return versions
}

/**
 * Convierte la salida de `git log --format=@%h|%at|%s --shortstat` en commits, del más antiguo al más reciente.
 * Cada commit lleva hash (`h`), fecha Unix (`t`), tipo (`k`), ámbito (`s`), mensaje (`m`), líneas añadidas (`a`) y eliminadas (`d`) y versión (`v`).
 */
export function parseLog(log: string, versions = new Map<string, string>()) {
	const commits: Commit[] = []
	let current: Commit | undefined
	for (const line of log.split('\n')) {
		if (line.startsWith(COMMIT_MARK)) {
			const [h = '', ts, ...rest] = line.slice(COMMIT_MARK.length).split(FIELD_SEPARATOR)
			const subject = rest.join(FIELD_SEPARATOR)
			const [, k = UNKNOWN_KIND, s = '', m = subject] = CONVENTIONAL_SUBJECT.exec(subject) ?? []
			current = { a: 0, d: 0, h, k, m, s, t: Number(ts), v: versions.get(h) ?? '' }
			commits.push(current)
		} else if (current && line.includes('changed')) {
			current.a = Number(/(\d+) insertion/.exec(line)?.[1] ?? 0)
			current.d = Number(/(\d+) deletion/.exec(line)?.[1] ?? 0)
		}
	}
	return commits.reverse()
}

/**
 * Primera versión que contiene la fusión de cada PR, por el asunto de la fusión (`Merge pull request #n`) o del
 * commit de una fusión con squash (`… (#n)`). Una PR fusionada y aún sin etiqueta que la contenga no aparece.
 * @param log Salida de `git log --format=%h|%s`.
 * @param versions Versión de cada commit abreviado.
 * @returns Versión de cada número de PR.
 */
export function parsePullRequestVersions(log: string, versions: Map<string, string>) {
	const prs = new Map<number, string>()
	for (const line of lines(log)) {
		const [hash = '', ...rest] = line.split(FIELD_SEPARATOR)
		const match = PR_SUBJECT.exec(rest.join(FIELD_SEPARATOR))
		const number = Number(match?.[1] ?? match?.[2])
		const version = versions.get(hash)
		if (number && version && !prs.has(number)) prs.set(number, version)
	}
	return prs
}

/**
 * Convierte las incidencias que da `gh issue list --json …` (o un JSON exportado con la misma forma, o la salida
 * `--json` de `board` de meeko-feedback) en las que usa la página. Cada una lleva su número, título, estado
 * (`open`, `merged` o `released`), prioridad (`alta`, `media`, `baja` o vacía), grupo y fecha. `merged` es una incidencia
 * cerrada cuya PR aún no está en ninguna etiqueta de versión; `released`, la que ya lo está (con su `version`).
 * @param raw Lista de `gh` o `{ items }` del tablero.
 * @param pullRequests Versión de cada PR fusionada.
 */
export function normalizeIssues(raw: RawIssues, pullRequests = new Map<number, string>()): Issue[] {
	const list = Array.isArray(raw) ? raw : (raw?.items ?? raw?.data?.items ?? [])
	return list
		.filter((item): item is RawIssue & { number: number } => typeof item.number === 'number' && (item.repo === undefined || item.repo === REPOSITORY))
		.map((item) => {
			const labels = (item.labels ?? []).map((label) => (typeof label === 'string' ? label : label.name))
			const priority = labels.map((label) => PRIORITY_LABEL.exec(label)?.[1]).find(Boolean)
			const board = typeof item.status === 'string' ? item.status : ''
			const closed = item.state ? String(item.state).toUpperCase() === 'CLOSED' : board === 'Done' || board === 'Released'
			const version = closed ? ((item.closedByPullRequestsReferences ?? []).map((pr) => pullRequests.get(pr.number)).find(Boolean) ?? '') : ''
			const stage: Issue['stage'] = !closed ? 'open' : version || board === 'Released' ? 'released' : 'merged'
			return {
				date: String(item.createdAt ?? '').slice(0, 10),
				dropped: item.stateReason === 'NOT_PLANNED' || labels.some((label) => label === 'duplicate' || label === 'wontfix' || label === 'invalid'),
				group: labels.find((label) => !PRIORITY_LABEL.test(label) && !label.startsWith('needs-')) ?? NO_GROUP,
				number: item.number,
				p: priority ? (PRIORITY_NAMES[priority] ?? '') : '',
				stage,
				title: String(item.title ?? ''),
				version,
			}
		})
		.sort((a, b) => a.number - b.number)
}

/**
 * Extrae de `docs/roadmap.md` los hitos con su versión, título, fecha objetivo, meta y puntos. Cada punto es el número
 * de una incidencia (`- #123`), con un comentario opcional detrás que sólo sirve de ayuda al leer el archivo: título,
 * estado y prioridad salen siempre de GitHub. Un punto que no cumple ese formato, o repetido, es un error.
 * @param markdown Contenido de `docs/roadmap.md`.
 */
export function parseRoadmap(markdown: string): Milestone[] {
	const milestones: Milestone[] = []
	const seen = new Set<number>()
	let milestone: Milestone | undefined
	for (const line of markdown.split('\n')) {
		const milestoneMatch = ROADMAP_MILESTONE.exec(line)
		if (milestoneMatch) {
			const [, version = '', title = ''] = milestoneMatch
			milestone = { due: '', goal: '', items: [], title, version }
			milestones.push(milestone)
			continue
		}
		if (!milestone) continue
		const text = ROADMAP_ITEM.exec(line)?.[1]?.trim()
		if (text) {
			const item = ROADMAP_ISSUE.exec(text)
			if (!item) throw new Error(`${ROADMAP_FILE}, ${milestone.version}: «${text}» no es el número de una incidencia (#123)`)
			const number = Number(item[1])
			if (seen.has(number)) throw new Error(`${ROADMAP_FILE}: #${number} aparece más de una vez`)
			seen.add(number)
			milestone.items.push({ note: item[2] ?? '', number })
		}
		milestone.due ||= ROADMAP_DUE.exec(line)?.[1] ?? ''
		milestone.goal ||= ROADMAP_GOAL.exec(line)?.[1] ?? ''
	}
	return milestones
}

/**
 * Resuelve cada punto del plan con su incidencia: título, si está hecho (cerrada) y en qué fase está. Un número sin
 * incidencia es un error, no un punto hecho: el roadmap nunca cuenta como resuelto lo que no encuentra.
 */
export function resolveRoadmap(milestones: Milestone[], issues: Issue[]) {
	const byNumber = new Map(issues.map((issue) => [issue.number, issue]))
	const missing = milestones.flatMap((milestone) => milestone.items.filter((item) => !byNumber.has(item.number)).map((item) => `#${item.number} (${milestone.version})`))
	if (missing.length > 0) throw new Error(`${ROADMAP_FILE} cita incidencias que no existen en ${REPOSITORY}: ${missing.join(', ')}`)
	return milestones.map((milestone) => ({
		...milestone,
		items: milestone.items.map(({ number }) => {
			const issue = byNumber.get(number)
			if (!issue) throw new Error(`${ROADMAP_FILE}: no hay incidencia #${number}`)
			const { dropped, stage, title, version } = issue
			return { done: stage !== 'open', dropped, number, stage, title, version }
		}),
	}))
}

/** Lee las incidencias de GitHub con `gh` (necesita sólo el permiso `repo`). */
function readIssuesWithGh(): RawIssues {
	try {
		return JSON.parse(execFileSync('gh', ['issue', 'list', '-R', REPOSITORY, '--state', 'all', '--limit', String(ISSUE_LIMIT), '--json', ISSUE_FIELDS], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }))
	} catch (error) {
		throw new Error(`No se pudieron leer las incidencias de ${REPOSITORY} con gh (${error instanceof Error ? error.message.split('\n')[0] : error}). Autentica gh o pasa un JSON exportado con --issues <archivo>.`, { cause: error })
	}
}

/**
 * Reúne los datos de la página de seguimiento: etiquetas, commits, incidencias abiertas y plan por versión.
 * @param root Raíz del repositorio.
 * @param rawIssues Incidencias exportadas; sin ellas se leen de GitHub con `gh`.
 */
export function collect(root: string, rawIssues: RawIssues = readIssuesWithGh()) {
	const tags = readTags(root)
	const log = git(root, ['log', '--no-merges', `--abbrev=${HASH_LENGTH}`, `--format=${COMMIT_MARK}%h${FIELD_SEPARATOR}%at${FIELD_SEPARATOR}%s`, '--shortstat'])
	const pullRequests = parsePullRequestVersions(git(root, ['log', `--abbrev=${HASH_LENGTH}`, `--format=%h${FIELD_SEPARATOR}%s`]), readVersions(root, tags, true))
	const issues = normalizeIssues(rawIssues, pullRequests)
	const roadmap = join(root, ROADMAP_FILE)
	return {
		commits: parseLog(log, readVersions(root, tags)),
		generated: Math.floor(Date.now() / 1000),
		issues: issues.filter((issue) => issue.stage === 'open'),
		plan: existsSync(roadmap) ? resolveRoadmap(parseRoadmap(readFileSync(roadmap, 'utf8')), issues) : [],
		tags,
	}
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
	const args = process.argv.slice(2)
	const exportAt = args.indexOf('--issues')
	const exported = exportAt === -1 ? undefined : args[exportAt + 1]
	const positional = args.filter((arg, index) => !arg.startsWith('--') && (exportAt === -1 || index !== exportAt + 1))
	const check = args.includes('--check')
	const outDir = positional[0]
	if ((!outDir && !check) || (exportAt !== -1 && !exported)) {
		console.error('Uso: bun scripts/tracking/extract.ts <carpeta de salida> [--issues <incidencias.json>]\n     bun scripts/tracking/extract.ts --check [--issues <incidencias.json>]   sólo valida que el roadmap cite incidencias que existen')
		process.exit(1)
	}
	const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
	const issues = exported ? JSON.parse(readFileSync(exported, 'utf8')) : undefined
	const data = issues === undefined ? collect(root) : collect(root, issues)
	const planned = data.plan.flatMap((milestone) => milestone.items)
	const done = planned.filter((item) => item.done)
	if (!check && outDir) {
		mkdirSync(outDir, { recursive: true })
		writeFileSync(join(outDir, DATA_FILE), JSON.stringify(data))
	}
	console.log(`${outDir ? join(outDir, DATA_FILE) : ROADMAP_FILE}: ${data.commits.length} commits, ${data.tags.length} versiones, ${data.issues.length} incidencias abiertas, ${planned.length} puntos planificados (${done.length} cerrados, ${done.filter((item) => item.stage === 'released').length} publicados)`)
}
