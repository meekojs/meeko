// Client of the GitHub Project over GraphQL. It asks only for what it uses: GitHub charges a query by what it could
// return, and `gh project item-list` and `item-edit` cost 101 points per 100 items of the 5000 of an hour (#980).
import { FIELD } from './lib.ts'

const PAGE_SIZE = 100

/** Sends a GraphQL document and gives its `data`; it throws when GitHub reports an error. */
export type Graphql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>

interface ProjectField {
	id: string
	name: string
	options?: { id: string; name: string; color?: string; description?: string }[]
}
export interface Project {
	id: string
	number: number
	title: string
	fields: ProjectField[]
}
/** Values of the fields of an item by the name of the field; a field without a value is not there. */
export type FieldValues = Readonly<Record<string, string | undefined>>
export interface ProjectItem {
	id: string
	title: string
	fields: FieldValues
	/** Not there for a draft, or when the token cannot read the repository. */
	content?: { type: string; number: number; url: string }
}

interface RawValue {
	text?: string
	name?: string
}
type RawItem = { id: string; content?: { __typename: string; title?: string; number?: number; url?: string } | null } & { [alias: string]: unknown }

/** Fields that the commands read. Each one is asked for by its name: the list of all the values of an item is what makes it expensive. */
const READ_FIELDS = [FIELD.status, FIELD.priority, FIELD.component, FIELD.targetVersion, FIELD.releasedVersion]
const ITEM_FIELDS = `${READ_FIELDS.map((name, i) => `f${i}: fieldValueByName(name: ${JSON.stringify(name)}) { ...value }`).join(' ')}`
const VALUE_FRAGMENT = `fragment value on ProjectV2ItemFieldValue {
	... on ProjectV2ItemFieldSingleSelectValue { name }
	... on ProjectV2ItemFieldTextValue { text }
}`

const PROJECT_QUERY = `query($owner: String!, $title: String!) {
	repositoryOwner(login: $owner) { ... on ProjectV2Owner { projectsV2(first: 20, query: $title) { nodes {
		id number title
		fields(first: 50) { nodes { ... on ProjectV2FieldCommon { id name } ... on ProjectV2SingleSelectField { options { id name color description } } } }
	} } } }
}`
const ITEMS_QUERY = `query($project: ID!, $first: Int!, $after: String) {
	node(id: $project) { ... on ProjectV2 { items(first: $first, after: $after) {
		pageInfo { hasNextPage endCursor }
		nodes { id ${ITEM_FIELDS} content {
			__typename
			... on DraftIssue { title }
			... on Issue { title number url }
			... on PullRequest { title number url }
		} }
	} } }
}
${VALUE_FRAGMENT}`
const ISSUE_QUERY = `query($url: URI!) {
	resource(url: $url) {
		... on Issue { id projectItems(first: 20) { nodes { id project { id } ${ITEM_FIELDS} } } }
		... on PullRequest { id projectItems(first: 20) { nodes { id project { id } ${ITEM_FIELDS} } } }
	}
}
${VALUE_FRAGMENT}`
const ADD_MUTATION = `mutation($project: ID!, $content: ID!) {
	addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
}`

/** One mutation for every field: GitHub runs them in order, so the last one is written only after the others. */
const updateMutation = (count: number) => {
	const indexes = Array.from({ length: count }, (_, i) => i)
	const params = indexes.map((i) => `$field${i}: ID!, $value${i}: ProjectV2FieldValue!`).join(', ')
	const updates = indexes.map((i) => `u${i}: updateProjectV2ItemFieldValue(input: { projectId: $project, itemId: $item, fieldId: $field${i}, value: $value${i} }) { clientMutationId }`)
	return `mutation($project: ID!, $item: ID!, ${params}) { ${updates.join(' ')} }`
}

function valuesOf(raw: RawItem): FieldValues {
	return Object.fromEntries(
		READ_FIELDS.flatMap((name, i) => {
			const value = raw[`f${i}`] as RawValue | null | undefined
			const text = value?.name ?? value?.text
			return text ? [[name, text]] : []
		}),
	)
}

function itemOf(raw: RawItem): ProjectItem {
	const { content } = raw
	return {
		id: raw.id,
		title: content?.title ?? '',
		fields: valuesOf(raw),
		...(content?.number && content.url ? { content: { type: content.__typename, number: content.number, url: content.url } } : {}),
	}
}

/** The Project of `owner` with that exact title and its fields, or null if it does not exist. */
export async function readProject(graphql: Graphql, owner: string, title: string): Promise<Project | null> {
	type Raw = Omit<Project, 'fields'> & { fields: { nodes: ProjectField[] } }
	const data = await graphql<{ repositoryOwner: { projectsV2?: { nodes: Raw[] } } | null }>(PROJECT_QUERY, { owner, title })
	const found = data.repositoryOwner?.projectsV2?.nodes.find((p) => p.title === title)
	return found ? { ...found, fields: found.fields.nodes } : null
}

/** The first `limit` items of the Project; without a limit, all of them. */
export async function readItems(graphql: Graphql, project: Project, limit = Infinity): Promise<ProjectItem[]> {
	type Page = { node: { items: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: RawItem[] } } }
	const items: ProjectItem[] = []
	let after: string | null = null
	while (items.length < limit) {
		const { node }: Page = await graphql<Page>(ITEMS_QUERY, { project: project.id, first: Math.min(PAGE_SIZE, limit - items.length), after })
		items.push(...node.items.nodes.map(itemOf))
		if (!node.items.pageInfo.hasNextPage) break
		after = node.items.pageInfo.endCursor
	}
	return items
}

interface IssueInProject {
	/** Node id of the issue or PR. */
	contentId: string
	/** Null when it is not in the Project. */
	item: { id: string; fields: FieldValues } | null
}

/** The item of an issue or PR, without reading the rest of the Project. */
export async function readIssueItem(graphql: Graphql, project: Project, url: string): Promise<IssueInProject> {
	type Raw = { resource: { id?: string; projectItems?: { nodes: (RawItem & { project: { id: string } })[] } } | null }
	const { resource } = await graphql<Raw>(ISSUE_QUERY, { url })
	if (!resource?.id) throw new Error(`GitHub no encuentra ${url}.`)
	const raw = resource.projectItems?.nodes.find((i) => i.project.id === project.id)
	return { contentId: resource.id, item: raw ? { id: raw.id, fields: valuesOf(raw) } : null }
}

/** Adds an issue or PR to the Project (idempotent). @returns id of the item */
export async function addItem(graphql: Graphql, project: Project, contentId: string): Promise<string> {
	const data = await graphql<{ addProjectV2ItemById: { item: { id: string } } }>(ADD_MUTATION, { project: project.id, content: contentId })
	return data.addProjectV2ItemById.item.id
}

function inputFor(project: Project, name: string, value: string) {
	const field = project.fields.find((f) => f.name === name)
	if (!field) throw new Error(`El Project no tiene el campo «${name}». Créalo con: meeko-feedback project-setup`)
	if (!field.options) return { fieldId: field.id, value: { text: value } }
	const option = field.options.find((o) => o.name === value)
	if (!option) throw new Error(`El campo «${name}» no tiene la opción «${value}». Créala con: meeko-feedback project-setup`)
	return { fieldId: field.id, value: { singleSelectOptionId: option.id } }
}

/** Writes fields of an item, in the order of `values`. */
export async function writeFields(graphql: Graphql, project: Project, itemId: string, values: Readonly<Record<string, string>>): Promise<void> {
	const inputs = Object.entries(values).map(([name, value]) => inputFor(project, name, value))
	const variables = Object.fromEntries(inputs.flatMap((input, i) => [[`field${i}`, input.fieldId], [`value${i}`, input.value]]))
	await graphql(updateMutation(inputs.length), { project: project.id, item: itemId, ...variables })
}
