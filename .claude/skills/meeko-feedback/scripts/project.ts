// GitHub Project (v2) operations. Every function may throw MissingScopeError (no `project` scope)
// or ProjectMissingError; `tryProject` turns those into warnings so callers can degrade.
import { MissingScopeError, requireJson, run, runJson } from './gh.ts'
import { AUTH_REFRESH_COMMAND, CliError, boardTruncation, FIELD, FIELD_OPTIONS, PROJECT_TITLE, REPO_NAME, REPO_OWNER, STATUS_BACKLOG, STATUS_OPTIONS, MUTATION_GAP_MS, TEXT_FIELDS, capitalize, createPacer, errorMessage } from './lib.ts'

interface Project {
	number: number
	title: string
}
interface ProjectField {
	id: string
	name: string
	options?: { name: string }[]
}
/** An item of the Project; the value of each field comes as one more key, read with `fieldValue`. */
export interface ProjectItem {
	title: string
	content?: { number?: number; repository?: string; title?: string; type?: string; url?: string }
}

const OWNER = REPO_OWNER
/** Upper bound of one read of the board; `gh` pages internally up to it. Above it, `listItems` fails instead of truncating (#826). */
const MAX_ITEMS = 5000
/** Every Project write waits its turn, so a loop over many issues does not burst (#663). */
const paceMutation = createPacer(MUTATION_GAP_MS)

export class ProjectMissingError extends Error {
	constructor() {
		super(`No existe el Project «${PROJECT_TITLE}» de ${OWNER}. Créalo con: meeko-feedback project-setup`)
		this.name = 'ProjectMissingError'
	}
}

let cachedProject: Project | null | undefined

/** The Project of the repo owner, or null if it does not exist. */
export async function findProject(): Promise<Project | null> {
	if (cachedProject !== undefined) return cachedProject
	const data = await runJson<{ projects?: Project[] }>(['project', 'list', '--owner', OWNER, '--format', 'json', '--limit', '100'])
	cachedProject = data?.projects?.find((p) => p.title === PROJECT_TITLE) ?? null
	return cachedProject
}

export async function requireProject() {
	const project = await findProject()
	if (!project) throw new ProjectMissingError()
	return project
}

/** @param number project number */
export async function listFields(number: number) {
	const data = await runJson<{ fields?: ProjectField[] }>(['project', 'field-list', String(number), '--owner', OWNER, '--format', 'json', '--limit', '100'])
	return data?.fields ?? []
}

/** Project items (raw JSON from gh). */
export async function listItems(limit = MAX_ITEMS) {
	const { number } = await requireProject()
	const data = await runJson<{ items?: ProjectItem[]; totalCount?: number }>(['project', 'item-list', String(number), '--owner', OWNER, '--format', 'json', '--limit', String(limit)])
	const items = data?.items ?? []
	// Only a read of the whole board must be complete: `board --limit N` asks for a prefix on purpose.
	const truncated = limit >= MAX_ITEMS ? boardTruncation(items.length, data?.totalCount) : null
	if (truncated) throw new CliError(truncated)
	return items
}

/** Adds an issue/PR URL to the Project (idempotent). */
export async function ensureItem(url: string) {
	const { number } = await requireProject()
	await paceMutation()
	await run(['project', 'item-add', String(number), '--owner', OWNER, '--url', url])
}

/**
 * Sets a field on the Project item of an issue. Text and single-select fields both use --value. Adds the issue to
 * the Project first unless `ensure` is false (for items that come from `listItems`, which are already there).
 */
export async function setItemField(url: string, field: string, value: string, { ensure = true } = {}) {
	const { number } = await requireProject()
	if (ensure) await ensureItem(url)
	await paceMutation()
	await run(['project', 'item-edit', String(number), '--owner', OWNER, '--url', url, '--field', field, '--value', value])
}

/**
 * Runs a Project operation, converting a missing scope / missing Project / failure into a warning.
 */
export async function tryProject<T>(fn: () => Promise<T>, warnings: string[]): Promise<T | null> {
	try {
		return await fn()
	} catch (err) {
		const msg = err instanceof MissingScopeError ? `Falta el scope «project»: no se actualizó el tablero. Ejecuta: ${AUTH_REFRESH_COMMAND}` : `Project no actualizado: ${errorMessage(err).split('\n')[0]}`
		if (!warnings.includes(msg)) warnings.push(msg)
		return null
	}
}

/** Adds a new issue to the Project with Status=Backlog and its Priority and Component. */
export async function addIssueToProject(url: string, { priority, component }: { priority: string; component: string }, warnings: string[]) {
	const done = await tryProject(async () => {
		await ensureItem(url)
		const values: [field: string, value: string][] = [
			[FIELD.status, STATUS_BACKLOG],
			[FIELD.priority, capitalize(priority)],
			[FIELD.component, component],
		]
		for (const [field, value] of values) await setItemField(url, field, value)
		return true
	}, warnings)
	return done === true
}

// ------------------------------------------------------------ project-setup

const GRAPHQL_UPDATE_FIELD = `mutation($fieldId: ID!, $options: [ProjectV2SingleSelectFieldOptionInput!]!) {
  updateProjectV2Field(input: {fieldId: $fieldId, singleSelectOptions: $options}) {
    projectV2Field { ... on ProjectV2SingleSelectField { id options { id name } } }
  }
}`

/** Desired non-Status fields as `{name, type, options?}`. */
export function desiredFields(): { name: string; type: string; options?: string[] }[] {
	return [
		...Object.entries(FIELD_OPTIONS).map(([name, options]) => ({ name, type: 'SINGLE_SELECT', options: [...options] })),
		...TEXT_FIELDS.map((name) => ({ name, type: 'TEXT' })),
	]
}

const sameOptions = (field: ProjectField, names: string[]) => JSON.stringify(field.options?.map((o) => o.name)) === JSON.stringify(names)

/**
 * Idempotent Project setup. With `dryRun` only reads and returns the plan.
 */
export async function setupProject({ dryRun }: { dryRun: boolean }): Promise<{ actions: string[]; warnings: string[] }> {
	const actions: string[] = []
	const warnings: string[] = []
	const step = async (text: string, fn: () => Promise<unknown>) => {
		actions.push(text)
		if (!dryRun) await fn()
	}

	let project: Project | null = null
	try {
		project = await findProject()
	} catch (err) {
		if (!dryRun || !(err instanceof MissingScopeError)) throw err
		warnings.push(`No se pudo leer el estado actual (falta el scope «project»; ${AUTH_REFRESH_COMMAND}). El plan asume que no existe nada.`)
	}

	if (!project) {
		await step(`Crear Project privado «${PROJECT_TITLE}» bajo ${OWNER} y enlazarlo a ${REPO_OWNER}/${REPO_NAME}`, async () => {
			const created = await requireJson<Project>(['project', 'create', '--owner', OWNER, '--title', PROJECT_TITLE, '--format', 'json'])
			project = created
			await run(['project', 'edit', String(created.number), '--owner', OWNER, '--visibility', 'PRIVATE'])
			await run(['project', 'link', String(created.number), '--owner', OWNER, '--repo', REPO_NAME])
		})
	} else {
		const { number } = project
		await step(`Enlazar el Project #${number} al repo (si no lo estaba)`, () =>
			run(['project', 'link', String(number), '--owner', OWNER, '--repo', REPO_NAME]).catch((e) => {
				if (!/already/i.test(errorMessage(e))) throw e
			}),
		)
	}

	const fields = project ? await listFields(project.number) : []
	for (const wanted of desiredFields()) {
		if (fields.some((f) => f.name === wanted.name)) continue
		const args = ['project', 'field-create', String(project?.number), '--owner', OWNER, '--name', wanted.name, '--data-type', wanted.type]
		if (wanted.options) args.push('--single-select-options', wanted.options.join(','))
		await step(`Crear campo ${wanted.type === 'TEXT' ? 'de texto' : 'single-select'} «${wanted.name}»`, () => run(args))
	}

	const statusNames = STATUS_OPTIONS.map((o) => o.name)
	const status = fields.find((f) => f.name === FIELD.status)
	if (!project || !status || !sameOptions(status, statusNames)) {
		await step(`Sustituir las opciones de Status por: ${statusNames.join(', ')} (los items con una opción eliminada pierden su valor)`, async () => {
			// A Project just created has its Status field only now.
			const current = status ?? (await listFields((await requireProject()).number)).find((f) => f.name === FIELD.status)
			if (!current) throw new Error('El Project no tiene el campo Status.')
			const body = JSON.stringify({ query: GRAPHQL_UPDATE_FIELD, variables: { fieldId: current.id, options: STATUS_OPTIONS } })
			await run(['api', 'graphql', '--input', '-'], { input: body })
		})
	}
	warnings.push('No automatizable por API: crear vistas (tablero/tabla) y activar los workflows integrados del Project. Hazlo en la web.')
	return { actions, warnings }
}
