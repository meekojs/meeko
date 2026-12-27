// Command implementations: orchestration of gh calls around the pure logic in lib.ts.
// Each command returns `{data, text, exitCode?}`; the entry point prints it.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GhError, api, apiPages, requireJson, getScopes, isTransient, npmLatest, npmVersionExists, run, runJson } from './gh.ts'
import { AUTH_REFRESH_COMMAND, componentFromBody, targetForComponent, targetForPackage, CliError, DUPLICATE_LABEL, EXIT, FIELD, MAX_DUP_PAGES, NPM_PACKAGE, PROJECT_TITLE, REPO, STATUSES, STATUS_DONE, STATUS_IN_PROGRESS, STATUS_RELEASED, buildBody, buildCommentBody, claimMarker, commentHash, detectInstalledVersion, errorMessage, fingerprint, firstTrue, fixShas, hasCommentMarker, isContainedStatus, isPrInTag, isSemver, labelsFor, lifecycleStage, mergeByNumber, parseIssueNumber, pickCanonical, resolveClaim, safeToken, sanitize, significantWords, sortReleaseTags, tagFor, unclaimMarker, usageError, validateReportFlags } from './lib.ts'
import type { Claim, Flags, IssueComment, IssueItem, PrCommit } from './lib.ts'
import type { ProjectItem } from './board.ts'
import { addIssueToProject, findProject, issueFields, listItems, setIssueFields, setItemFields, setupProject, tryProject } from './project.ts'

interface CommandInput {
	positionals: string[]
	flags: Flags
}
interface CommandResult {
	data: Record<string, unknown>
	text: string
	exitCode?: number
}
type Label = string | { name: string }
interface PullRequest {
	number: number
	state: string
	url: string
	mergeCommit?: { oid: string } | null
	mergedAt?: string | null
}
interface ClosingPr extends PullRequest {
	/** Its merge commit. */
	sha: string | null
	/** Its commits that name the issue. */
	fixes: string[]
}
interface IssueRow {
	number: number
	title: string
	state: string
	url: string
	labels: Label[]
	body?: string
}
/** What `gh issue view` gives; only the fields that were asked for are there. */
interface IssueView {
	number: number
	title: string
	state: string
	stateReason?: string
	url: string
	labels: { name: string }[]
	milestone?: { title: string } | null
	body?: string
	closedByPullRequestsReferences?: { number: number; url: string }[]
}
interface Check {
	name: string
	ok: boolean
	level: 'ok' | 'warning' | 'error'
	detail: string
}
type TextPart = string | null | undefined

const ISSUE_LIST_FIELDS = 'number,title,state,url,labels,milestone,closedAt'
const SEARCH_LIMIT_SIMILAR = 10
const MAX_COMMENT_PAGES = 10
const MAX_TAG_PAGES = 5
const issueUrl = (n: number) => `https://github.com/${REPO}/issues/${n}`
const firstLine = (err: unknown) => errorMessage(err).split('\n')[0] ?? ''
const nowIso = () => new Date().toISOString()
const line = (label: string, value: string) => `${label}: ${value}`
const labelNames = (labels: Label[] | undefined) => (labels ?? []).map((l) => (typeof l === 'string' ? l : l.name)).join(', ') || '-'

// ------------------------------------------------------------------- inputs

/** Reads the body from --body-file or stdin. */
async function readBody(flags: Flags) {
	if (flags['body-file']) return readFileSync(flags['body-file'], 'utf8')
	if (process.stdin.isTTY) throw usageError('Falta el cuerpo: usa --body-file <archivo> o pásalo por stdin.')
	const chunks: Buffer[] = []
	for await (const chunk of process.stdin) chunks.push(chunk)
	return Buffer.concat(chunks).toString('utf8')
}

async function readSanitizedBody(flags: Flags) {
	const body = (await readBody(flags)).trim()
	if (!body) throw usageError('El cuerpo está vacío.')
	return sanitize(body, 'el cuerpo')
}

// Random on purpose: the id is published in a public comment, so it must not leak the hostname.
const defaultAgent = () => process.env.MEEKO_AGENT_ID || `agent-${randomBytes(4).toString('hex')}`

// ---------------------------------------------------------------- gh helpers

const listRestIssues = () => apiPages<IssueItem>(`repos/${REPO}/issues?state=all&sort=created&direction=desc`, MAX_DUP_PAGES)

async function searchIssues(query: string, { state = 'all', limit = 20, extra = '' } = {}) {
	const fields = extra ? `${ISSUE_LIST_FIELDS},${extra}` : ISSUE_LIST_FIELDS
	return (await runJson<IssueRow[]>(['issue', 'list', '-R', REPO, `--search=${query}`, '--state', state, '--limit', String(limit), '--json', fields])) ?? []
}

/** Issues carrying the fingerprint marker: consistent REST listing plus a body search. Returns REST-shaped items. */
async function findByFingerprint(fp: string) {
	const [rest, searched] = await Promise.all([listRestIssues(), searchIssues(`${fp} in:body`, { extra: 'body' })])
	const fromSearch: IssueItem[] = searched.map((i) => ({ ...i, state: i.state.toLowerCase(), html_url: i.url }))
	return pickCanonical(mergeByNumber(rest, fromSearch), fp)
}

const listComments = (n: number) => apiPages<IssueComment>(`repos/${REPO}/issues/${n}/comments`, MAX_COMMENT_PAGES)

function viewIssue(n: number, fields: string) {
	return requireJson<IssueView>(['issue', 'view', String(n), '-R', REPO, '--json', fields])
}

/** Closing PRs of an issue with their state, their merge commit and the commits of the fix. */
async function closingPrs(issue: IssueView): Promise<ClosingPr[]> {
	const refs = issue.closedByPullRequestsReferences ?? []
	return Promise.all(
		refs.map(async (ref) => {
			const [, repo = REPO] = ref.url.match(/github\.com\/([^/]+\/[^/]+)\/pull\//) ?? []
			const { commits, ...pr } = await requireJson<PullRequest & { commits: PrCommit[] }>(['pr', 'view', String(ref.number), '-R', repo, '--json', 'number,state,url,mergeCommit,mergedAt,commits'])
			return { ...pr, sha: pr.mergeCommit?.oid ?? null, fixes: fixShas(commits, issue.number, repo) }
		}),
	)
}

async function isShaInTag(tag: string, sha: string, repo = REPO) {
	try {
		const cmp = await api<{ status: string }>(`repos/${repo}/compare/${tag}...${sha}`)
		return isContainedStatus(cmp.status)
	} catch (err) {
		if (err instanceof GhError && /404/.test(err.stderr)) return false
		throw err
	}
}

/** First release tag (vX.Y.Z) with the fix of `pr`, or null. */
async function firstTagWith(pr: ClosingPr, repo = REPO) {
	const tags = await apiPages<{ name: string }>(`repos/${repo}/tags`, MAX_TAG_PAGES)
	return firstTrue(sortReleaseTags(tags.map((t) => t.name)), (tag) => isPrInTag(pr, (sha) => isShaInTag(tag, sha, repo)))
}

const printWarnings = (warnings: string[]) => warnings.map((w) => `Aviso: ${w}`)
const textOf = (...parts: (TextPart | TextPart[])[]) =>
	parts
		.flat()
		.filter((p) => p !== undefined && p !== null)
		.join('\n')

// ------------------------------------------------------------------- doctor

export async function doctor(): Promise<CommandResult> {
	const checks: Check[] = []
	const add = (name: string, ok: boolean, detail: string, level: Check['level'] = ok ? 'ok' : 'error') => checks.push({ name, ok, level, detail })
	let ghOk = true
	try {
		add('gh instalado', true, (await run(['--version'])).split('\n')[0] ?? '')
	} catch (err) {
		ghOk = false
		add('gh instalado', false, err instanceof GhError && err.code === 'ENOENT' ? 'No encontrado en el PATH. Instálalo desde https://cli.github.com' : errorMessage(err))
	}
	let scopes: string[] = []
	if (ghOk) {
		try {
			scopes = await getScopes()
			add('gh autenticado', true, `scopes: ${scopes.join(', ') || '(token fine-grained)'}`)
		} catch (err) {
			add('gh autenticado', false, `Ejecuta: gh auth login (${firstLine(err)})`)
		}
		try {
			const repo = await api<{ private: boolean; has_issues: boolean }>(`repos/${REPO}`)
			add(`acceso a ${REPO}`, true, repo.private ? 'privado' : 'público')
			add('issues habilitados', Boolean(repo.has_issues), repo.has_issues ? 'sí' : 'El repo tiene los issues desactivados')
		} catch (err) {
			add(`acceso a ${REPO}`, false, firstLine(err))
		}
		const hasProjectScope = scopes.includes('project') || scopes.includes('read:project')
		if (!hasProjectScope) add('scope «project»', false, `Falta (los comandos de tablero degradan con aviso). Ejecuta: ${AUTH_REFRESH_COMMAND}`, 'warning')
		else {
			try {
				const project = await findProject()
				add(`Project «${PROJECT_TITLE}»`, Boolean(project), project ? `#${project.number}` : 'No existe. Crea con: project-setup', project ? 'ok' : 'warning')
			} catch (err) {
				add(`Project «${PROJECT_TITLE}»`, false, firstLine(err), 'warning')
			}
		}
	}
	const installed = detectInstalledVersion()
	add(`${NPM_PACKAGE} instalado`, Boolean(installed), installed ?? 'No se encontró en node_modules (se usará «desconocida»)', installed ? 'ok' : 'warning')
	const latest = await npmLatest(NPM_PACKAGE)
	add(`${NPM_PACKAGE} última publicada`, Boolean(latest), latest ?? 'No se pudo consultar npm', latest ? 'ok' : 'warning')
	const failed = checks.some((c) => c.level === 'error')
	const text = checks.map((c) => `${{ ok: '[ok]   ', warning: '[aviso]', error: '[error]' }[c.level]} ${c.name}: ${c.detail}`).join('\n')
	return { data: { ok: !failed, checks, installed, latest }, text, exitCode: failed ? EXIT.ERROR : EXIT.OK }
}

// ------------------------------------------------------------------- search

const formatIssueRow = (i: IssueRow) => `#${i.number} [${i.state}] ${i.title} (${labelNames(i.labels)})\n    ${i.url}`

export async function search({ positionals, flags }: CommandInput): Promise<CommandResult> {
	const issues = await searchIssues(positionals.join(' '), { state: flags.state ?? 'all', limit: Number(flags.limit ?? 20) })
	return { data: { issues }, text: issues.length ? issues.map(formatIssueRow).join('\n') : 'Sin resultados.' }
}

// ------------------------------------------------------------------- report

/** Creates the issue; after a transient failure checks by fingerprint whether it was actually created. */
async function createIssue({ title, body, labels, fp }: { title: string; body: string; labels: string[]; fp: string }): Promise<string> {
	const dir = mkdtempSync(join(tmpdir(), 'meeko-feedback-'))
	const file = join(dir, 'body.md')
	writeFileSync(file, body)
	try {
		const args = ['issue', 'create', '-R', REPO, '--title', title, '--body-file', file, ...labels.flatMap((l) => ['--label', l])]
		const out = await run(args, { retry: false })
		return out.trim().split('\n').at(-1) ?? ''
	} catch (err) {
		if (!(err instanceof GhError) || !isTransient(err)) throw err
		const { canonical } = await findByFingerprint(fp)
		if (canonical?.html_url) return canonical.html_url
		throw err
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

/** Closes our issue as a duplicate when another open one with the same fingerprint has a lower number. */
async function reconcileAfterCreate(number: number, fp: string) {
	const { canonical, duplicates } = pickCanonical(await listRestIssues(), fp)
	if (!canonical || !duplicates.some((d) => d.number === number)) return null
	await run(['issue', 'comment', String(number), '-R', REPO, '--body', `Duplicado de #${canonical.number} (detectado automáticamente por meeko-feedback).`])
	await run(['issue', 'close', String(number), '-R', REPO, '--reason', 'not planned'])
	await run(['issue', 'edit', String(number), '-R', REPO, '--add-label', DUPLICATE_LABEL])
	return canonical
}

export async function report({ flags }: CommandInput): Promise<CommandResult> {
	const opts = validateReportFlags(flags)
	const title = sanitize(opts.title, 'el título')
	const userBody = await readSanitizedBody(flags)
	const version = opts.version ?? detectInstalledVersion() ?? 'desconocida'
	const fp = fingerprint(title, opts.component)
	const finalBody = buildBody(userBody, { version, component: opts.component, priority: opts.priority, source: opts.source }, fp)
	const labels = labelsFor(opts.type, opts.priority)
	const warnings: string[] = []

	const exact = await findByFingerprint(fp)
	if (exact.canonical) {
		const { number, html_url: url, state } = exact.canonical
		return { data: { reused: true, created: false, number, url, state, fingerprint: fp, warnings }, text: textOf(`Ya existe un issue con la misma huella (${exact.canonical.state}): #${exact.canonical.number}`, exact.canonical.html_url, 'No se ha creado nada. Añade información con «comment».') }
	}

	const words = significantWords(title)
	const candidates = flags['force-new'] || !words.length ? [] : await searchIssues(words.join(' '), { limit: SEARCH_LIMIT_SIMILAR })
	if (candidates.length) {
		const text = textOf('Posibles duplicados (requiere decisión):', candidates.map(formatIssueRow), '', 'Si es el mismo problema: usa «comment <n>» para aportar información.', 'Si es distinto: repite el comando con --force-new.')
		throw new CliError(text, EXIT.DUPLICATES, { candidates, fingerprint: fp, ...(flags['dry-run'] ? { dryRun: true } : {}) })
	}

	const plan = { title, labels, body: finalBody, fingerprint: fp, component: opts.component, priority: opts.priority, version }
	if (flags['dry-run']) {
		return { data: { dryRun: true, wouldCreate: plan, candidates }, text: textOf('[dry-run] No se escribe nada. Se crearía:', line('Título', title), line('Etiquetas', labels.join(', ')), line('Huella', fp), '--- cuerpo ---', finalBody) }
	}

	const url = await createIssue({ title, body: finalBody, labels, fp })
	const number = Number(url.split('/').pop())
	const canonical = await reconcileAfterCreate(number, fp)
	if (canonical) {
		return { data: { created: false, reused: true, duplicateOf: canonical.number, closedDuplicate: number, number: canonical.number, url: canonical.html_url, warnings }, text: textOf(`Se detectó una creación simultánea: #${number} se cerró como duplicado de #${canonical.number}.`, canonical.html_url) }
	}
	const inProject = await addIssueToProject(url, opts, warnings)
	return { data: { created: true, reused: false, number, url, labels, fingerprint: fp, inProject, warnings }, text: textOf(`Issue creado: ${url}`, line('En el Project', inProject ? 'sí' : 'no'), printWarnings(warnings)) }
}

// ------------------------------------------------------------------ comment

export async function comment({ positionals, flags }: CommandInput): Promise<CommandResult> {
	const n = parseIssueNumber(positionals[0] ?? '')
	const body = await readSanitizedBody(flags)
	const hash = commentHash(body, flags.key)
	const existing = await listComments(n)
	const dup = existing.find((c) => hasCommentMarker(c.body, hash))
	if (dup) return { data: { commented: false, skipped: true, reason: 'duplicate', commentUrl: dup.html_url }, text: `Omitido: ya existe un comentario equivalente (${dup.html_url}).` }
	const out = await run(['issue', 'comment', String(n), '-R', REPO, '--body-file', '-'], { input: buildCommentBody(body, hash) })
	return { data: { commented: true, url: out.trim() }, text: `Comentario añadido: ${out.trim()}` }
}

// ------------------------------------------------------------------- status

async function projectInfoFor(n: number, warnings: string[]) {
	const fields = await tryProject(() => issueFields(issueUrl(n)), warnings)
	if (!fields) return null
	return { status: fields[FIELD.status] ?? null, targetVersion: fields[FIELD.targetVersion] ?? null, releasedVersion: fields[FIELD.releasedVersion] ?? null }
}

export async function status({ positionals }: CommandInput): Promise<CommandResult> {
	const n = parseIssueNumber(positionals[0] ?? '')
	const warnings: string[] = []
	const issue = await viewIssue(n, 'number,title,state,stateReason,url,labels,milestone,closedAt,closedByPullRequestsReferences')
	const [prs, comments, project] = await Promise.all([closingPrs(issue), listComments(n), projectInfoFor(n, warnings)])
	const claim = resolveClaim(comments, Date.now()).winner
	const data = { number: n, title: issue.title, state: issue.state, url: issue.url, labels: issue.labels.map((l) => l.name), milestone: issue.milestone?.title ?? null, prs, claim, project, warnings }
	const text = textOf(`#${n} ${issue.title}`, line('Estado', `${issue.state}${issue.stateReason ? ` (${issue.stateReason})` : ''}`), line('Etiquetas', labelNames(issue.labels)), line('Milestone', data.milestone ?? '-'), line('PRs que lo cierran', prs.map((p) => `#${p.number} ${p.state}`).join(', ') || '-'), line('Claim', claim ? `${claim.agent} (rama ${claim.branch}, ${claim.createdAt})` : 'libre'), project ? [line('Project/Status', project.status ?? '-'), line('Target Version', project.targetVersion ?? '-'), line('Released Version', project.releasedVersion ?? '-')] : undefined, printWarnings(warnings), issue.url)
	return { data, text }
}

// ----------------------------------------------------------------- fixed-in

export async function fixedIn({ positionals }: CommandInput): Promise<CommandResult> {
	const n = parseIssueNumber(positionals[0] ?? '')
	const issue = await viewIssue(n, 'number,title,state,body,closedByPullRequestsReferences')
	// El componente (ui, editor, icon, i18n, ai) decide en qué repositorio están las etiquetas y qué paquete se consulta en npm.
	const target = targetForComponent(componentFromBody(issue.body))
	const prs = await closingPrs(issue)
	const merged = prs.find((p) => p.state === 'MERGED' && p.sha)
	const tag = merged ? await firstTagWith(merged, target.repo) : null
	const version = tag?.slice(1) ?? null
	const onNpm = version ? (await npmVersionExists(target.package, version)) === true : false
	const stage = lifecycleStage({ prs, tag, onNpm })
	const text = textOf(`#${n} ${issue.title}`, line('Fase', stage), ...prs.map((p) => `  PR #${p.number}: ${p.state}${p.sha ? ` (${p.sha.slice(0, 9)})` : ''} ${p.url}`), line('Primer tag que lo contiene', tag ?? '-'), line(`Disponible en npm (${target.package})`, tag ? (onNpm ? `sí (${version})` : 'no todavía') : '-'))
	return { data: { number: n, stage, prs, tag, version, onNpm, repo: target.repo, package: target.package }, text }
}

// -------------------------------------------------------------------- board

export async function board({ flags }: CommandInput): Promise<CommandResult> {
	const limit = Number(flags.limit ?? 50)
	if (flags.status && !STATUSES.includes(flags.status)) throw usageError(`--status debe ser uno de: ${STATUSES.join(', ')}`)
	const items = (await listItems(flags.status ? undefined : limit)).filter((i) => !flags.status || i.fields[FIELD.status] === flags.status).slice(0, limit)
	const rows = items.map((i) => ({ status: i.fields[FIELD.status] ?? '-', number: i.content?.number ?? null, title: i.title, priority: i.fields[FIELD.priority] ?? '-', url: i.content?.url ?? null }))
	return { data: { items: rows }, text: rows.length ? rows.map((r) => `[${r.status}] #${r.number ?? '-'} ${r.title} (${r.priority})`).join('\n') : 'Tablero vacío.' }
}

// -------------------------------------------------------------- claim/unclaim

const postComment = (n: number, body: string) => api<IssueComment>(`repos/${REPO}/issues/${n}/comments`, ['-X', 'POST', '--input', '-'], { input: JSON.stringify({ body }), retry: false })

const describeClaim = (c: Claim) => `${c.agent} (rama ${c.branch}, desde ${c.createdAt})`

export async function claim({ positionals, flags }: CommandInput): Promise<CommandResult> {
	const n = parseIssueNumber(positionals[0] ?? '')
	const agent = safeToken(flags.agent ?? defaultAgent())
	const branch = safeToken(flags.branch)
	const held = resolveClaim(await listComments(n), Date.now()).winner
	if (held && held.agent !== agent) throw new CliError(`El issue #${n} ya está reclamado por ${describeClaim(held)}.`, EXIT.CLAIMED, { holder: held })
	if (held) return { data: { claimed: true, agent, alreadyHeld: true, number: n }, text: `Ya tenías el claim de #${n} (${agent}).` }

	const posted = await postComment(n, `Reclamado por \`${agent}\` en la rama \`${branch}\`.\n\n${claimMarker(agent, branch, nowIso())}`)
	const { winner } = resolveClaim(await listComments(n), Date.now())
	if (winner?.commentId !== posted.id) {
		await run(['api', '-X', 'DELETE', `repos/${REPO}/issues/comments/${posted.id}`])
		throw new CliError(`Otro agente reclamó #${n} antes: ${winner ? describeClaim(winner) : 'desconocido'}.`, EXIT.CLAIMED, { holder: winner })
	}
	const warnings: string[] = []
	const moved = await tryProject(async () => {
		await setIssueFields(issueUrl(n), { [FIELD.status]: STATUS_IN_PROGRESS })
		return true
	}, warnings)
	return { data: { claimed: true, agent, branch, number: n, commentId: posted.id, statusUpdated: moved === true, warnings }, text: textOf(`Claim de #${n} obtenido. Agente: ${agent} (guárdalo para «unclaim --agent»).`, printWarnings(warnings)) }
}

export async function unclaim({ positionals, flags }: CommandInput): Promise<CommandResult> {
	const n = parseIssueNumber(positionals[0] ?? '')
	const { active } = resolveClaim(await listComments(n), Date.now())
	const explicit = flags.agent ?? process.env.MEEKO_AGENT_ID
	let mine: Claim[]
	if (explicit) mine = active.filter((c) => c.agent === safeToken(explicit))
	else {
		const login = (await api<{ login: string }>('user')).login
		mine = active.filter((c) => c.login === login)
	}
	for (const c of mine) await postComment(n, `Liberado por \`${c.agent}\`.\n\n${unclaimMarker(c.agent, nowIso())}`)
	const released = mine.map((c) => c.agent)
	return { data: { released, number: n }, text: released.length ? `Claim liberado en #${n}: ${released.join(', ')}` : `No hay ningún claim vigente tuyo en #${n}.` }
}

// --------------------------------------------------------------- set-status

export async function setStatus({ positionals }: CommandInput): Promise<CommandResult> {
	const n = parseIssueNumber(positionals[0] ?? '')
	const target = positionals[1] ?? ''
	if (!STATUSES.includes(target)) throw usageError(`Status no válido. Valores: ${STATUSES.join(', ')}`)
	if (target === STATUS_RELEASED) throw usageError('«Released» solo lo pone el comando «release» tras comprobar npm.')
	await setIssueFields(issueUrl(n), { [FIELD.status]: target })
	return { data: { number: n, status: target }, text: `#${n} → ${target}` }
}

// ------------------------------------------------------------------ release

/** Whether a Done item ships in `version`; returns the reason or null. */
async function releaseReason(item: ProjectItem, n: number, version: string, tag: string, repo: string) {
	const issue = await viewIssue(n, 'number,closedByPullRequestsReferences')
	const prs = (await closingPrs(issue)).filter((p) => p.state === 'MERGED' && p.sha)
	for (const pr of prs) if (await isPrInTag(pr, (sha) => isShaInTag(tag, sha, repo))) return `PR #${pr.number} contenido en ${tag}`
	if (!prs.length && item.fields[FIELD.targetVersion] === version) return 'Target Version coincide'
	return null
}

export async function release({ positionals, flags }: CommandInput): Promise<CommandResult> {
	// `release <versión>` es la del núcleo; `release <paquete> <versión>` la de un paquete con repositorio propio.
	const [pkg, rawVersion] = positionals.length > 1 ? [positionals[0] ?? '', positionals[1] ?? ''] : [NPM_PACKAGE, positionals[0] ?? '']
	const target = targetForPackage(pkg)
	if (!target) throw usageError(`Paquete desconocido: ${pkg}. Usa @meekojs/meeko, @meekojs/ui, @meekojs/editor, @meekojs/icon, @meekojs/i18n o @meekojs/ai.`)
	const version = rawVersion.replace(/^v/, '')
	if (!isSemver(version)) throw usageError('La versión debe tener la forma X.Y.Z.')
	const onNpm = await npmVersionExists(target.package, version)
	if (onNpm === null) throw new CliError('No se pudo consultar npm: no se puede confirmar la publicación.')
	if (!onNpm) throw new CliError(`${target.package}@${version} no está publicado en npm: fusionado no es publicado. Abortado.`)
	const tag = tagFor(version)
	// Sólo las incidencias de ese paquete: su Component decide a qué repositorio y a qué versión pertenecen.
	const done = (await listItems()).filter((i) => i.fields[FIELD.status] === STATUS_DONE && i.content?.type === 'Issue' && targetForComponent(i.fields[FIELD.component]).package === target.package)
	const released: { number: number; title: string; reason: string }[] = []
	for (const item of done) {
		const { title } = item
		const number = item.content?.number
		if (!number) continue
		const reason = await releaseReason(item, number, version, tag, target.repo)
		if (!reason) continue
		if (!flags['dry-run']) {
			// The version first and the status last: if the write stops in between, the item is still in Done and the next
			// run picks it up again.
			await setItemFields(item.id, { [FIELD.releasedVersion]: version, [FIELD.status]: STATUS_RELEASED })
		}
		released.push({ number, title, reason })
	}
	const verb = flags['dry-run'] ? 'Se marcarían' : 'Marcados'
	return {
		data: { package: target.package, version, dryRun: Boolean(flags['dry-run']), released, inDone: done.length },
		text: textOf(
			`${verb} como Released (${released.length} de ${done.length} en Done) para ${target.package}@${version}:`,
			released.map((r) => `  #${r.number} ${r.title} - ${r.reason}`),
		),
	}
}

// ------------------------------------------------------------ project-setup

export async function projectSetup({ flags }: CommandInput): Promise<CommandResult> {
	const { actions, warnings } = await setupProject({ dryRun: Boolean(flags['dry-run']) })
	const head = flags['dry-run'] ? '[dry-run] Se haría:' : 'Hecho:'
	return {
		data: { dryRun: Boolean(flags['dry-run']), actions, warnings },
		text: textOf(
			head,
			actions.map((a) => `  - ${a}`),
			actions.length ? '' : '  (nada que hacer, ya está configurado)',
			printWarnings(warnings),
		),
	}
}

export const COMMAND_HANDLERS: Readonly<Record<string, (input: CommandInput) => Promise<CommandResult>>> = {
	doctor,
	search,
	report,
	comment,
	status,
	'fixed-in': fixedIn,
	board,
	claim,
	unclaim,
	'set-status': setStatus,
	release,
	'project-setup': projectSetup,
}
