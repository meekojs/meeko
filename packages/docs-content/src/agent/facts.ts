// The code facts of the documentation: what the docs describe about the code, reduced to one hash
// per fact, so the agent can tell what changed since its last run without Git (production runs in
// an image without history). A fact is a symbol of the API index (its JSDoc, signatures, import and
// since), a command of the CLI, a diagnostic of the compiler or the checker (`MEEK138`), a key of
// `meeko.config.ts`, an autoimport or the props table of a component of `@meekojs/ui`. Its id is the
// symbol id the reference uses (`@meekojs/meeko#signal`, `syntax:bind`, `cli:dev`, `config:server`,
// `autoimport:useApi`), `diagnostic:<code>`, or `ui:<Component>`.
import { createHash } from 'node:crypto'

import type { SourceOverlay } from '../sources/overlay'

import { apiConfigKeys, apiIndex, apiSymbolInfo, apiSymbolMarkdown } from '../content/api'
import { diagnosticTexts } from '../content/core-code'
import { autoImportNames, cliCommands } from '../content/reference'
import { createSourceContext, withSourceContext } from '../content/repository'
import { documentedComponents } from '../content/ui-package'
import { uiPropTables } from '../content/ui-props'

/** What changed between two sets of facts, each list sorted. */
export interface FactChanges {
	readonly added: readonly string[]
	readonly removed: readonly string[]
	readonly changed: readonly string[]
}

/** Prefix of the id of the props table of a UI component. */
export const uiFactPrefix = 'ui:'

/** Prefix of the id of a diagnostic: `diagnostic:MEEK138`. */
export const diagnosticFactPrefix = 'diagnostic:'

/** The slug of a reference URL such as `/docs/reference/bind`. */
function slugOf(href: string): string {
	return href.slice(href.lastIndexOf('/') + 1)
}

/** The ids of the symbols of the API index: `<specifier>#<name>`, or `syntax:<slug>` for the syntax of `.meeko`. */
async function apiSymbolIds(): Promise<string[]> {
	const ids: string[] = []
	for (const group of await apiIndex()) for (const section of group.sections) for (const item of section.items) ids.push(group.specifier === null ? `syntax:${slugOf(item.href)}` : `${group.specifier}#${item.name}`)
	return ids
}

/**
 * The text of an API symbol that the docs describe: whether it is deprecated, its `@since`, the
 * file it is declared in and its generated Markdown (JSDoc, import, signatures, parameters, return
 * value and examples). `undefined` when the package has no such symbol.
 */
export async function describeApiSymbol(id: string): Promise<string | undefined> {
	const [info, markdown] = await Promise.all([apiSymbolInfo(id), apiSymbolMarkdown(id)])
	if (!info || markdown === undefined) return undefined
	const header = [`${info.name} (${info.kind}${info.specifier ? ` from ${info.specifier}` : ''})`, `since: ${info.since ?? 'unknown'}`, `deprecated: ${info.deprecated ? 'yes' : 'no'}`, `source: ${info.sourceLabel?.replace(/:\d+$/, '') ?? 'unknown'}`]
	return `${header.join('\n')}\n\n${markdown}`
}

/**
 * The text of every code fact, by id, sorted by id. It builds the API model of the package with
 * TypeScript, so it takes seconds; inside a source context its results stay in that context.
 */
export async function codeFactTexts(): Promise<ReadonlyMap<string, string>> {
	const texts = new Map<string, string>()
	for (const id of await apiSymbolIds()) {
		const text = await describeApiSymbol(id)
		if (text !== undefined) texts.set(id, text)
	}
	for (const [command, usage] of cliCommands()) texts.set(`cli:${command}`, usage)
	// What raises each code and its message: a new code, or a changed message, is a change of the agent skill's tooling reference.
	for (const [code, text] of diagnosticTexts()) texts.set(`${diagnosticFactPrefix}${code}`, text)
	for (const key of await apiConfigKeys()) texts.set(`config:${key.name}`, `${key.line}\n\n${key.description}`)
	for (const name of await autoImportNames()) texts.set(`autoimport:${name}`, name)
	// The Spanish table is the one written from the JSDoc; the English one is a translation, not code.
	const { tables, members, required } = uiPropTables(documentedComponents(), {})
	for (const [component, rows] of Object.entries(tables.es)) texts.set(`${uiFactPrefix}${component}`, JSON.stringify({ props: rows, members: members[component] ?? null, required: required[component] ?? [] }, null, 1))
	return new Map([...texts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}

/** SHA-256 of a text, in hexadecimal. */
function hash(text: string): string {
	return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** The fingerprint of `texts` (by default, {@link codeFactTexts}): one hash per fact id. */
export async function codeFacts(texts?: ReadonlyMap<string, string>): Promise<Record<string, string>> {
	// fromEntries defines own properties, so no id can reach the prototype.
	return Object.fromEntries([...(texts ?? (await codeFactTexts()))].map(([id, text]) => [id, hash(text)]))
}

/** The fingerprint of the code of this process, read in a context of its own over `documents`, as a run reads it. */
export function currentCodeFacts(documents: SourceOverlay): Promise<Record<string, string>> {
	return withSourceContext(createSourceContext(documents, 'es'), () => codeFacts())
}

/** The facts added, removed and changed from `previous` to `current`. */
export function diffFacts(previous: Readonly<Record<string, string>>, current: Readonly<Record<string, string>>): FactChanges {
	const has = (facts: Readonly<Record<string, string>>, id: string): boolean => Object.hasOwn(facts, id)
	const added = Object.keys(current).filter((id) => !has(previous, id))
	const removed = Object.keys(previous).filter((id) => !has(current, id))
	const changed = Object.keys(current).filter((id) => has(previous, id) && previous[id] !== current[id])
	return { added: added.sort(), removed: removed.sort(), changed: changed.sort() }
}

/** How many facts differ in `changes`. */
export function changedFactCount(changes: FactChanges): number {
	return changes.added.length + changes.removed.length + changes.changed.length
}
