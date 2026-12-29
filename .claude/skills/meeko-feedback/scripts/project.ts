// GitHub Project (v2) operations. Every function may throw MissingScopeError (no `project` scope)
// or ProjectMissingError; `tryProject` turns those into warnings so callers can degrade.
import { addItem, readIssueItem, readItems, readProject, writeFields } from './board.ts'
import type { FieldValues, Graphql, Project, ProjectItem } from './board.ts'
import { MissingScopeError, requireJson, run } from './gh.ts'
import { AUTH_REFRESH_COMMAND, FIELD, FIELD_OPTIONS, ISSUE_REPOS, PROJECT_TITLE, REPO, REPO_OWNER, STATUS_BACKLOG, STATUS_OPTIONS, MUTATION_GAP_MS, TEXT_FIELDS, capitalize, createPacer, errorMessage } from './lib.ts'

const OWNER = REPO_OWNER
/** Every Project write waits its turn, so a loop over many issues does not burst (#663). */
const paceMutation = createPacer(MUTATION_GAP_MS)

/** The variables go through stdin. `gh` exits with an error when the answer has `errors`. */
const graphql: Graphql = async <T>(query: string, variables: Record<string, unknown>) => {
	const { data } = await requireJson<{ data: T }>(['api', 'graphql', '--input', '-'], { input: JSON.stringify({ query, variables }) })
	return data
}

export class ProjectMissingError extends Error {
	constructor() {
		super(`No existe el Project «${PROJECT_TITLE}» de ${OWNER}. Créalo con: meeko-feedback project-setup`)
		this.name = 'ProjectMissingError'
	}
}

let cachedProject: Project | null | undefined

/** The Project of the repo owner with its fields, or null if it does not exist. It is read once per run. */
export async function findProject(): Promise<Project | null> {
	if (cachedProject === undefined) cachedProject = await readProject(graphql, OWNER, PROJECT_TITLE)
	return cachedProject
}

async function requireProject() {
	const project = await findProject()
	if (!project) throw new ProjectMissingError()
	return project
}

/** The first `limit` items of the Project; without a limit, all of them. */
export const listItems = async (limit?: number): Promise<ProjectItem[]> => readItems(graphql, await requireProject(), limit)

/** Field values of an issue in the Project, or null if it is not there. */
export async function issueFields(url: string): Promise<FieldValues | null> {
	return (await readIssueItem(graphql, await requireProject(), url)).item?.fields ?? null
}

/** Writes fields of an item that is already in the Project, in the order of `values`. */
export async function setItemFields(itemId: string, values: Readonly<Record<string, string>>) {
	const project = await requireProject()
	await paceMutation()
	await writeFields(graphql, project, itemId, values)
}

/** Writes fields of an issue, adding it to the Project first if it is not there. */
export async function setIssueFields(url: string, values: Readonly<Record<string, string>>) {
	const project = await requireProject()
	const { contentId, item } = await readIssueItem(graphql, project, url)
	let itemId = item?.id
	if (!itemId) {
		await paceMutation()
		itemId = await addItem(graphql, project, contentId)
	}
	await setItemFields(itemId, values)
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
		await setIssueFields(url, { [FIELD.status]: STATUS_BACKLOG, [FIELD.priority]: capitalize(priority), [FIELD.component]: component })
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

/** Options of `names` that the field does not have yet, ready to be created. */
export const missingOptions = (field: Project['fields'][number], names: string[]) => names.filter((name) => !field.options?.some((o) => o.name === name)).map((name) => ({ name, color: 'GRAY', description: '' }))

const sameOptions = (field: Project['fields'][number], names: string[]) => JSON.stringify(field.options?.map((o) => o.name)) === JSON.stringify(names)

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

	let project: Pick<Project, 'number' | 'fields'> | null = null
	try {
		project = await findProject()
	} catch (err) {
		if (!dryRun || !(err instanceof MissingScopeError)) throw err
		warnings.push(`No se pudo leer el estado actual (falta el scope «project»; ${AUTH_REFRESH_COMMAND}). El plan asume que no existe nada.`)
	}

	if (!project) {
		await step(`Crear Project privado «${PROJECT_TITLE}» bajo ${OWNER}`, async () => {
			const created = await requireJson<{ number: number }>(['project', 'create', '--owner', OWNER, '--title', PROJECT_TITLE, '--format', 'json'])
			project = { number: created.number, fields: [] }
			await run(['project', 'edit', String(created.number), '--owner', OWNER, '--visibility', 'PRIVATE'])
		})
	}
	for (const repo of ISSUE_REPOS) {
		await step(`Enlazar el Project a ${repo} (si no lo estaba)`, () =>
			run(['project', 'link', String(project?.number), '--owner', OWNER, '--repo', repo]).catch((e) => {
				if (!/already/i.test(errorMessage(e))) throw e
			}),
		)
		if (repo !== REPO) await step(`Copiar a ${repo} las etiquetas de ${REPO} que le falten`, () => run(['label', 'clone', REPO, '-R', repo]))
	}

	const fields = project?.fields ?? []
	for (const wanted of desiredFields()) {
		const existing = fields.find((f) => f.name === wanted.name)
		if (existing) {
			const missing = missingOptions(existing, wanted.options ?? [])
			// With their id, the options that are already there keep the values of the items.
			if (missing.length) await step(`Añadir a «${wanted.name}»: ${missing.map((o) => o.name).join(', ')}`, () => graphql(GRAPHQL_UPDATE_FIELD, { fieldId: existing.id, options: [...(existing.options ?? []), ...missing] }))
			continue
		}
		const args = ['project', 'field-create', String(project?.number), '--owner', OWNER, '--name', wanted.name, '--data-type', wanted.type]
		if (wanted.options) args.push('--single-select-options', wanted.options.join(','))
		await step(`Crear campo ${wanted.type === 'TEXT' ? 'de texto' : 'single-select'} «${wanted.name}»`, () => run(args))
	}

	const statusNames = STATUS_OPTIONS.map((o) => o.name)
	const status = fields.find((f) => f.name === FIELD.status)
	if (!project || !status || !sameOptions(status, statusNames)) {
		await step(`Sustituir las opciones de Status por: ${statusNames.join(', ')} (los items con una opción eliminada pierden su valor)`, async () => {
			// A Project just created has its Status field only now.
			const current = status ?? (await readProject(graphql, OWNER, PROJECT_TITLE))?.fields.find((f) => f.name === FIELD.status)
			if (!current) throw new Error('El Project no tiene el campo Status.')
			await graphql(GRAPHQL_UPDATE_FIELD, { fieldId: current.id, options: STATUS_OPTIONS })
		})
	}
	warnings.push('No automatizable por API: crear vistas (tablero/tabla) y activar los workflows integrados del Project. Hazlo en la web.')
	return { actions, warnings }
}
