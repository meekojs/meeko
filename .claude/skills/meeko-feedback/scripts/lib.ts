// Pure logic for meeko-feedback: constants, normalization, sanitizing, argument parsing,
// body construction and decisions over data already fetched (no network, no gh).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

// -------------------------------------------------------------------- types

/** An issue as the REST API or `gh issue list` gives it (`html_url` is filled in for both). */
export interface IssueItem {
	number: number
	state: string
	body?: string | null
	html_url?: string
	pull_request?: unknown
}
export interface IssueComment {
	id: number
	body?: string | null
	created_at: string
	html_url?: string
	user?: { login?: string }
}
export interface Claim {
	agent: string
	branch: string
	at: string
	commentId: number
	createdAt: string
	createdMs: number
	login?: string
}
export interface ReportOptions {
	type: string
	title: string
	component: string
	priority: string
	version?: string
	source?: string
}
export type Flags = ReturnType<typeof parseOptions>['values']

// ---------------------------------------------------------------- constants

export const REPO = process.env.MEEKO_FEEDBACK_REPO || 'meekojs/meeko'
export const [REPO_OWNER = '', REPO_NAME = ''] = REPO.split('/')
export const PROJECT_TITLE = process.env.MEEKO_FEEDBACK_PROJECT || 'MeekoJS'
export const NPM_PACKAGE = '@meekojs/meeko'

/** Repositorio donde se registra y se corrige una incidencia, y paquete de npm con el que se publica (null si no sale en npm). */
export interface ReleaseTarget {
	repo: string
	package: string | null
}

/** Una incidencia: cada repositorio lleva su propia numeración, así que el número solo no basta. */
export interface IssueRef {
	repo: string
	number: number
}

const CORE_TARGET: ReleaseTarget = Object.freeze({ repo: REPO, package: NPM_PACKAGE })
const NPM_COMPONENTS = ['ui', 'editor', 'icon', 'i18n', 'ai', 'utils', 'eslint-plugin', 'prettier-plugin']
const TOOL_COMPONENTS = ['vscode', 'devtools']
/** Componentes con repositorio propio, que se llama como ellos; el resto es del núcleo. */
const COMPONENT_TARGETS: Readonly<Record<string, ReleaseTarget>> = Object.freeze(
	Object.fromEntries([...NPM_COMPONENTS.map((name) => [name, { repo: `${REPO_OWNER}/${name}`, package: `@meekojs/${name}` }]), ...TOOL_COMPONENTS.map((name) => [name, { repo: `${REPO_OWNER}/${name}`, package: null }])]) as Record<string, ReleaseTarget>,
)
/** Todos los repositorios con incidencias, el núcleo primero. */
export const ISSUE_REPOS: readonly string[] = Object.freeze([REPO, ...Object.values(COMPONENT_TARGETS).map((t) => t.repo)])
/** Paquetes que admite `release`. */
export const RELEASE_PACKAGES: readonly string[] = Object.freeze([NPM_PACKAGE, ...NPM_COMPONENTS.map((name) => `@meekojs/${name}`)])

/** Repositorio y paquete de un componente; el núcleo si no tiene uno propio o no se conoce. */
export function targetForComponent(component: string | null | undefined): ReleaseTarget {
	return (component && COMPONENT_TARGETS[component]) || CORE_TARGET
}

/** Destino de un paquete de npm (`@meekojs/ui`), o null si no es uno de los publicados por separado ni el núcleo. */
export function targetForPackage(pkg: string): ReleaseTarget | null {
	if (pkg === NPM_PACKAGE) return CORE_TARGET
	return Object.values(COMPONENT_TARGETS).find((t) => t.package === pkg) ?? null
}

/** Destino de una incidencia: lo decide su repositorio y, en las del núcleo anteriores al reparto (#1205), su componente. */
export function targetForIssue(repo: string, component: string | null | undefined): ReleaseTarget {
	return Object.values(COMPONENT_TARGETS).find((t) => t.repo === repo) ?? targetForComponent(component)
}

/** Componente que declara el cuerpo de una incidencia creada por `report` (`- **Componente:** ui`). */
export function componentFromBody(body: string | null | undefined): string | null {
	return /^- \*\*Componente:\*\*[ \t]*(\S+)[ \t]*$/m.exec(body ?? '')?.[1] ?? null
}
export const SECURITY_ADVISORY_URL = 'https://github.com/meekojs/meeko/security/advisories/new'
export const AUTH_REFRESH_COMMAND = 'gh auth refresh -h github.com -s project'

export const TYPE_LABELS: Readonly<Record<string, string[]>> = Object.freeze({
	bug: ['bug'],
	feature: ['feature'],
	enhancement: ['enhancement'],
	performance: ['performance'],
	regression: ['regression', 'bug'],
	dx: ['dx'],
	docs: ['documentation'],
})
export const PRIORITIES: readonly string[] = Object.freeze(['critical', 'high', 'medium', 'low'])
export const TRIAGE_LABEL = 'needs-triage'
export const DUPLICATE_LABEL = 'duplicate'
export const COMPONENTS: readonly string[] = Object.freeze([
	'compiler',
	'runtime',
	'server',
	'router',
	'forms',
	'auth',
	'rpc',
	'ui',
	'editor',
	'icon',
	'i18n',
	'ai',
	'utils',
	'cli',
	'eslint-plugin',
	'prettier-plugin',
	'vscode',
	'devtools',
	'docs',
	'skill',
	'deploy',
	'ci',
	'dashboard',
	'other',
])
export const STATUSES: readonly string[] = Object.freeze(['Backlog', 'Ready', 'In Progress', 'In Review', 'Done', 'Released'])
export const STATUS_BACKLOG = 'Backlog'
export const STATUS_IN_PROGRESS = 'In Progress'
export const STATUS_DONE = 'Done'
export const STATUS_RELEASED = 'Released'
export const FIELD = Object.freeze({
	status: 'Status',
	priority: 'Priority',
	component: 'Component',
	targetVersion: 'Target Version',
	releasedVersion: 'Released Version',
	effort: 'Effort',
})
// No "Type" field: GitHub reserves that name, and the type labels (bug, feature…) already carry it.
/** Single-select field options created by `project-setup` (Status and Component are derived from the lists above). */
export const FIELD_OPTIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
	[FIELD.priority]: ['Critical', 'High', 'Medium', 'Low'],
	[FIELD.component]: COMPONENTS,
	[FIELD.effort]: ['XS', 'S', 'M', 'L', 'XL'],
})
export const TEXT_FIELDS: readonly string[] = Object.freeze([FIELD.targetVersion, FIELD.releasedVersion])
/** Status options with the colors and descriptions written by `project-setup`. */
export const STATUS_OPTIONS = Object.freeze([
	{ name: 'Backlog', color: 'GRAY', description: 'Pendiente de priorizar' },
	{ name: 'Ready', color: 'BLUE', description: 'Listo para trabajar' },
	{ name: 'In Progress', color: 'YELLOW', description: 'En curso (reclamado)' },
	{ name: 'In Review', color: 'ORANGE', description: 'PR abierto en revisión' },
	{ name: 'Done', color: 'GREEN', description: 'Fusionado, aún sin publicar' },
	{ name: 'Released', color: 'PURPLE', description: 'Publicado en npm' },
])

export const FP_LENGTH = 12
export const MARKER_VERSION = 1
export const CLAIM_TTL_MS = 24 * 60 * 60 * 1000
export const SIMILAR_WORDS = 5
export const MAX_DUP_PAGES = 3

export const EXIT = Object.freeze({ OK: 0, ERROR: 1, USAGE: 2, DUPLICATES: 3, BLOCKED: 4, CLAIMED: 5 })

const FP_MARKER_RE = /<!-- meeko-feedback:fp=([0-9a-f]{12}) v=\d+ -->/
const CLAIM_RE = /<!-- meeko-claim agent=(\S+) branch=(\S+) at=(\S+) -->/
const UNCLAIM_RE = /<!-- meeko-unclaim agent=(\S+) at=(\S+) -->/
const STOPWORDS = new Set(('a al algo con como cual cuando de del donde el ella en es esta este esto la las lo los mas me mi no para pero por que se si sin sobre su sus un una uno y ya ' + 'about after all also and any are because been before but can could does doing for from has have into its not only should that the their then there these this those when where which while will with would').split(/\s+/))

// ------------------------------------------------------------------- errors

export class CliError extends Error {
	readonly exitCode: number
	readonly data: Record<string, unknown>

	constructor(message: string, exitCode: number = EXIT.ERROR, data: Record<string, unknown> = {}) {
		super(message)
		this.name = 'CliError'
		this.exitCode = exitCode
		this.data = data
	}
}
export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err))
export const usageError = (message: string) => new CliError(message, EXIT.USAGE)

// ----------------------------------------------------- normalization / hashes

const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex')

/** Lowercase, no diacritics, no quotes/backticks/punctuation, collapsed spaces. */
export function normalizeTitle(title: string) {
	return title
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[`'"‘’“”«»]/g, '')
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim()
}

/** Deterministic 12-hex fingerprint of a report. */
export function fingerprint(title: string, component: string) {
	return sha256Hex(`${normalizeTitle(title)}|${component}`).slice(0, FP_LENGTH)
}

/** Up to `max` most significant words of a title (stopwords removed, longest first, original order kept). */
export function significantWords(title: string, max: number = SIMILAR_WORDS) {
	const unique = [...new Set(normalizeTitle(title).split(' '))].filter((w) => w.length >= 3 && !STOPWORDS.has(w))
	const keep = new Set([...unique].sort((a, b) => b.length - a.length).slice(0, max))
	return unique.filter((w) => keep.has(w))
}

export const fingerprintMarker = (fp: string) => `<!-- meeko-feedback:fp=${fp} v=${MARKER_VERSION} -->`
export const hasFingerprint = (body: string | null | undefined, fp: string) => (body ?? '').match(FP_MARKER_RE)?.[1] === fp

/** Hash identifying a comment: the explicit key, or the whitespace/case-normalized body. */
export function commentHash(body: string, key?: string) {
	const basis = key ? `key:${key}` : `body:${body.toLowerCase().replace(/\s+/g, ' ').trim()}`
	return sha256Hex(basis).slice(0, FP_LENGTH)
}
export const commentMarker = (hash: string) => `<!-- meeko-feedback:c=${hash} -->`
export const hasCommentMarker = (body: string | null | undefined, hash: string) => (body ?? '').includes(commentMarker(hash))

// ---------------------------------------------------------------- sanitizing

const SECRET_PATTERNS: ReadonlyArray<readonly [name: string, pattern: RegExp]> = [
	['token de GitHub (gh*_)', /\bgh[pousr]_[A-Za-z0-9]{30,}/],
	['token de GitHub (github_pat_)', /\bgithub_pat_[A-Za-z0-9_]{20,}/],
	['clave tipo sk-', /\bsk-[A-Za-z0-9_-]{20,}/],
	['clave de AWS (AKIA)', /\bAKIA[0-9A-Z]{16}\b/],
	['token de Slack (xox)', /\bxox[bap]-[A-Za-z0-9-]{10,}/],
	['clave privada (BEGIN PRIVATE KEY)', /-----BEGIN [A-Z ]*PRIVATE KEY/],
	['JWT', /\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/],
	['asignación password/secret/token', /\b(?:password|secret|token)\s*=\s*["']?(?![<${*.\s"'])[^\s"'&]{3,}/i],
	['URL con credenciales', /:\/\/[^\s/:@]+:[^\s/@]+@/],
]

/** Name of the first secret pattern found in `text` (never the value), or null. */
export function findSecret(text: string): string | null {
	return SECRET_PATTERNS.find(([, re]) => re.test(text))?.[0] ?? null
}

const PATH_PATTERNS = [
	/\/mnt\/[a-z]\/Users\/[^/\s"'`]+/gi,
	/[A-Za-z]:[\\/]Users[\\/][^\\/\s"'`]+/g,
	/\/home\/[^/\s"'`]+/g,
	/\/Users\/[^/\s"'`]+/g,
]

/** Replaces personal home directories with `~`. */
export function redactPaths(text: string) {
	return PATH_PATTERNS.reduce((acc, re) => acc.replace(re, '~'), text)
}

/**
 * Aborts (exit 4) when a secret is present, otherwise returns the text with personal paths redacted.
 * @param what name of the field, for the error message
 */
export function sanitize(text: string, what: string) {
	const pattern = findSecret(text)
	if (pattern) throw new CliError(`Bloqueado: ${what} contiene un posible secreto (${pattern}). Quítalo y vuelve a intentarlo.`, EXIT.BLOCKED, { pattern, field: what })
	return redactPaths(text)
}

// ------------------------------------------------------------- argument parsing

const OPTIONS = {
	json: { type: 'boolean' },
	help: { type: 'boolean', short: 'h' },
	'dry-run': { type: 'boolean' },
	'force-new': { type: 'boolean' },
	state: { type: 'string' },
	limit: { type: 'string' },
	type: { type: 'string' },
	title: { type: 'string' },
	component: { type: 'string' },
	priority: { type: 'string' },
	'body-file': { type: 'string' },
	version: { type: 'string' },
	source: { type: 'string' },
	key: { type: 'string' },
	agent: { type: 'string' },
	branch: { type: 'string' },
	status: { type: 'string' },
} as const
const parseOptions = (args: string[]) => parseArgs({ args, options: OPTIONS, allowPositionals: true, strict: true })

/** Allowed positional counts per command (after the command name). */
export const COMMANDS: Readonly<Record<string, readonly [min: number, max: number]>> = Object.freeze({
	doctor: [0, 0],
	search: [1, Infinity],
	report: [0, 0],
	comment: [1, 1],
	status: [1, 1],
	'fixed-in': [1, 1],
	board: [0, 0],
	claim: [1, 1],
	unclaim: [1, 1],
	'set-status': [2, 2],
	release: [1, 2],
	'project-setup': [0, 0],
})

/**
 * Parses argv into `{command, positionals, flags}`; throws a usage error (exit 2) on any problem.
 */
export function parseArgv(argv: string[]): { command: string | undefined; positionals: string[]; flags: Flags } {
	let parsed: ReturnType<typeof parseOptions>
	try {
		parsed = parseOptions(argv)
	} catch (err) {
		throw usageError(`Uso incorrecto: ${errorMessage(err)}`)
	}
	const [command, ...positionals] = parsed.positionals
	const flags = parsed.values
	if (command && !flags.help) {
		const range = COMMANDS[command]
		if (!range) throw usageError(`Comando desconocido: ${command}`)
		if (positionals.length < range[0] || positionals.length > range[1]) throw usageError(`Número de argumentos incorrecto para «${command}».`)
	}
	if (flags.state !== undefined && !['open', 'closed', 'all'].includes(flags.state)) throw usageError('--state debe ser open, closed o all.')
	if (flags.limit !== undefined && !/^[1-9]\d{0,3}$/.test(flags.limit)) throw usageError('--limit debe ser un entero positivo.')
	return { command, positionals, flags }
}

const ISSUE_REF_RES = [/^(?<name>)#?(?<number>[1-9]\d*)$/, /^(?:(?<owner>[\w.-]+)\/)?(?<name>[\w.-]+)#(?<number>[1-9]\d*)$/, /^https:\/\/github\.com\/(?<owner>[\w.-]+)\/(?<name>[\w.-]+)\/issues\/(?<number>[1-9]\d*)(?:[?#].*)?$/]

/** @param raw `12` or `#12` (core), `ui#12`, `meekojs/ui#12` or the URL of the issue */
export function parseIssueRef(raw: string): IssueRef {
	const found = ISSUE_REF_RES.map((re) => re.exec(raw)?.groups).find(Boolean)
	if (!found) throw usageError(`Incidencia no válida: ${raw}. Usa 12 (núcleo), ui#12 o su URL.`)
	const repo = `${found.owner ?? REPO_OWNER}/${found.name || REPO_NAME}`
	if (!ISSUE_REPOS.includes(repo)) throw usageError(`${repo} no es un repositorio de Meeko. Valores: ${ISSUE_REPOS.join(', ')}`)
	return { repo, number: Number(found.number) }
}

/** `#12` for the core and `ui#12` for the other repositories, as `parseIssueRef` reads it. */
export const issueLabel = ({ repo, number }: IssueRef) => `${repo === REPO ? '' : repo.split('/')[1]}#${number}`

/** Repository of an issue or PR by its URL. */
export const repoOfUrl = (url: string) => /^https:\/\/github\.com\/([^/]+\/[^/]+)\//.exec(url)?.[1] ?? REPO

/**
 * Validates and normalizes the options of `report`.
 */
export function validateReportFlags(flags: Flags & { [name: string]: unknown }): ReportOptions {
	const { type, title, component, priority } = flags
	if (type === 'security') throw new CliError(`Los problemas de seguridad no se reportan como issue público. Usa el informe privado: ${SECURITY_ADVISORY_URL}`, EXIT.BLOCKED, { advisoryUrl: SECURITY_ADVISORY_URL })
	if (!type || !(type in TYPE_LABELS)) throw usageError(`--type obligatorio. Valores: ${Object.keys(TYPE_LABELS).join(', ')}`)
	if (!title?.trim()) throw usageError('--title es obligatorio.')
	if (!component || !COMPONENTS.includes(component)) throw usageError(`--component obligatorio. Valores: ${COMPONENTS.join(', ')}`)
	if (!priority || !PRIORITIES.includes(priority)) throw usageError(`--priority obligatorio. Valores: ${PRIORITIES.join(', ')}`)
	return { type, title: title.trim(), component, priority, version: flags.version, source: flags.source }
}

/** Labels for a new issue. */
export const labelsFor = (type: string, priority: string) => [...(TYPE_LABELS[type] ?? []), `priority:${priority}`, TRIAGE_LABEL]

// --------------------------------------------------------------- body building

/**
 * Final issue body: user text + metadata block + fingerprint marker.
 */
export function buildBody(userBody: string, { version, component, priority, source }: { version: string; component: string; priority: string; source?: string }, fp: string) {
	const lines = [
		`- **Versión de Meeko:** ${version}`,
		`- **Componente:** ${component}`,
		`- **Prioridad sugerida:** ${priority}`,
		...(source ? [`- **Origen:** ${source}`] : []),
	]
	return `${userBody.trim()}\n\n---\n${lines.join('\n')}\n\n${fingerprintMarker(fp)}\n`
}

/** Comment body plus its dedupe marker. */
export const buildCommentBody = (body: string, hash: string) => `${body.trim()}\n\n${commentMarker(hash)}\n`

// ------------------------------------------------------- reconciliation (pure)

/**
 * Among REST issue items carrying the fingerprint, picks the canonical one (lowest open number,
 * or lowest overall when none is open) and lists the extra open duplicates.
 */
export function pickCanonical<T extends IssueItem>(issues: T[], fp: string): { canonical: T | null; duplicates: T[]; matches: T[] } {
	const matches = issues.filter((i) => !i.pull_request && hasFingerprint(i.body, fp)).sort((a, b) => a.number - b.number)
	const open = matches.filter((i) => i.state === 'open')
	const canonical = open[0] ?? matches[0] ?? null
	return { canonical, duplicates: open.filter((i) => i !== canonical), matches }
}

/**
 * Decides who holds an issue claim. Oldest live claim (GitHub creation order) wins; claims older than
 * the TTL and claims followed by an unclaim of the same agent are ignored.
 * @param now epoch ms
 */
export function resolveClaim(comments: IssueComment[], now: number): { winner: Claim | null; active: Claim[] } {
	const ordered = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
	const live = new Map<string, Claim>()
	for (const c of ordered) {
		const claim = c.body?.match(CLAIM_RE)
		const unclaim = c.body?.match(UNCLAIM_RE)
		const createdMs = Date.parse(c.created_at)
		if (claim?.[1] && claim[2] && claim[3]) {
			const prev = live.get(claim[1])
			if (prev && createdMs - prev.createdMs < CLAIM_TTL_MS) continue
			live.set(claim[1], { agent: claim[1], branch: claim[2], at: claim[3], commentId: c.id, createdAt: c.created_at, createdMs, login: c.user?.login })
		} else if (unclaim?.[1]) {
			live.delete(unclaim[1])
		}
	}
	const active = [...live.values()].filter((c) => now - c.createdMs < CLAIM_TTL_MS)
	return { winner: active[0] ?? null, active }
}

const safeToken = (value: string | undefined) => String(value || '-').replace(/[^\w.@/-]/g, '_')
export const claimMarker = (agent: string, branch: string, at: string) => `<!-- meeko-claim agent=${safeToken(agent)} branch=${safeToken(branch)} at=${at} -->`
export const unclaimMarker = (agent: string, at: string) => `<!-- meeko-unclaim agent=${safeToken(agent)} at=${at} -->`
export { safeToken }

// ------------------------------------------------------------ versions & tags

const TAG_RE = /^v(\d+)\.(\d+)\.(\d+)$/
export const isSemver = (v: string) => /^\d+\.\d+\.\d+$/.test(v)
export const tagFor = (version: string) => `v${version}`

/** Stable release tags (vX.Y.Z) sorted ascending by version. */
export function sortReleaseTags(names: string[]) {
	return names.filter((n) => TAG_RE.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

/** A commit is contained in a tag when `compare <tag>...<sha>` reports behind/identical. */
export const isContainedStatus = (status: string) => status === 'behind' || status === 'identical'

/** What `gh pr view --json commits` gives of each commit. */
export interface PrCommit {
	oid: string
	messageHeadline: string
	messageBody: string
}

/** Commits of a PR of `prRepo` that name the issue. A bare `#n` is an issue of the repository of the PR. */
export function fixShas(commits: PrCommit[], { repo, number }: IssueRef, prRepo: string) {
	const reference = new RegExp(`(?<![\\w/-])(?:${repo}${prRepo === repo ? '|' : ''})#${number}(?!\\d)`)
	return commits.filter((c) => reference.test(`${c.messageHeadline}\n${c.messageBody}`)).map((c) => c.oid)
}

/**
 * Whether a tag has the fix of a merged PR. The tag of a patch goes on the version commit when `main` already has changes of the next version, so it may
 * have every commit of the fix without the merge (#1067).
 */
export async function isPrInTag({ sha, fixes }: { sha: string | null; fixes: string[] }, inTag: (sha: string) => Promise<boolean> | boolean) {
	if (!sha) return false
	if (await inTag(sha)) return true
	for (const fix of fixes) if (!(await inTag(fix))) return false
	return fixes.length > 0
}

/**
 * First element for which an async predicate holds, assuming it is monotonic (false...false true...true).
 */
export async function firstTrue<T>(items: T[], predicate: (item: T) => Promise<boolean> | boolean): Promise<T | null> {
	let [lo, hi] = [0, items.length]
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if (await predicate(items[mid] as T)) hi = mid
		else lo = mid + 1
	}
	return items[lo] ?? null
}

/** Highest lifecycle stage of an issue given its PRs and release info. */
export function lifecycleStage({ prs, tag, onNpm }: { prs: Array<{ state: string }>; tag: string | null; onNpm: boolean }) {
	if (tag && onNpm) return 'disponible'
	if (tag) return 'publicada'
	if (prs.some((p) => p.state === 'MERGED')) return 'fusionada'
	if (prs.some((p) => p.state === 'OPEN')) return 'implementada'
	return 'sin-pr'
}

/** Walks up from `startDir` looking for node_modules/@meekojs/meeko/package.json. @returns installed version */
export function detectInstalledVersion(startDir = process.cwd()): string | null {
	for (let dir = resolve(startDir); ; dir = dirname(dir)) {
		const file = join(dir, 'node_modules', '@meekojs', 'meeko', 'package.json')
		if (existsSync(file)) {
			try {
				return (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version ?? null
			} catch {
				return null
			}
		}
		if (dirname(dir) === dir) return null
	}
}

// ---------------------------------------------------------------- misc helpers

/** Unique issues by URL, keeping the first occurrence: the number repeats between repositories. */
export function mergeByUrl<T extends { html_url?: string }>(...lists: T[][]): T[] {
	const map = new Map<string | undefined, T>()
	for (const item of lists.flat()) if (!map.has(item.html_url)) map.set(item.html_url, item)
	return [...map.values()]
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Minimum gap between two Project mutations: a burst of writes trips GitHub's secondary rate limit (#663). */
export const MUTATION_GAP_MS = 1000

/**
 * Returns a function that resolves once at least `gapMs` have passed since the previous call it let through.
 * `now` and `sleep` are injectable for tests.
 */
export function createPacer(gapMs: number, { now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: { now?: () => number; sleep?: (ms: number) => Promise<void> } = {}) {
	let last = -Infinity
	return async () => {
		const wait = last + gapMs - now()
		if (wait > 0) await sleep(wait)
		last = now()
	}
}
