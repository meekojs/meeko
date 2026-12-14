// The rules the written pages of the API reference follow, checked against the package and the
// taxonomy: what `apps/meeko/tests/reference.test.mjs` asserted when the pages were files of the
// repository. The pages live in the database now, so the check is a function of the current source
// context that the health report and the gate of the agent run over the documents they hold.
import type TS from '@typescript/typescript6'

import { join } from 'node:path'

import type { WrittenPage } from './reference'

import { apiSlugSet } from './api'
import { pageSections, referencePage, referenceSymbol, resolvedTaxonomy, writtenPages } from './reference'
import { taxonomyPath } from './reference-taxonomy'
import { repositoryRoot } from './repository'

/** A rule that a written page of the reference, or the taxonomy, does not follow. */
export interface ReferenceProblem {
	/** The page file from the repository root, or the taxonomy's when the problem is not in one page. */
	readonly file: string
	readonly message: string
}

/**
 * The names the `ts` examples of the reference use without importing them, by specifier: they are
 * files of a Framework app, which Meeko auto-imports. A test keeps them equal to the registry.
 */
export const exampleAutoImports: Readonly<Record<string, readonly string[]>> = {
	'@meekojs/meeko/server': ['defineApiRoute', 'defineRpc', 'defineServerMiddleware', 'defineSocketChannel', 'defineServerRuntime', 'ApiError'],
	'@meekojs/meeko/framework': ['defer', 'defineServerRouteMiddleware', 'ClientError', 'isClientError'],
}

/** Auto-imported names that are also types, so the examples may write them as such. */
const autoImportedClasses: ReadonlySet<string> = new Set(['ApiError', 'ClientError'])

/** A `##` section of a body, its `###` subsections and the info string of each code fence they hold. */
interface Section {
	readonly title: string
	readonly subsections: Array<{ readonly title: string; readonly fences: string[] }>
	readonly fences: string[]
}

/** The `##` and `###` headings of a body and the fences of each, outside code blocks, and the text before the first `##`. */
export function pageOutline(body: string): { readonly intro: string; readonly sections: readonly Section[] } {
	const sections: Section[] = []
	let fence: string | null = null
	let current: Section | null = null
	let subsection: Section['subsections'][number] | null = null
	let intro = ''
	for (const line of body.split('\n')) {
		const marker = /^(`{3,}|~{3,})(.*)$/.exec(line)
		if (marker && !fence) {
			fence = marker[1]!
			const info = marker[2]!.trim()
			subsection?.fences.push(info)
			current?.fences.push(info)
			continue
		}
		if (fence) {
			if (line.startsWith(fence) && !line.slice(fence.length).trim()) fence = null
			continue
		}
		const h2 = /^## (.+)$/.exec(line)
		if (h2) {
			current = { title: h2[1]!.trim(), subsections: [], fences: [] }
			subsection = null
			sections.push(current)
			continue
		}
		const h3 = /^### (.+)$/.exec(line)
		if (h3 && current) {
			subsection = { title: h3[1]!.trim(), fences: [] }
			current.subsections.push(subsection)
			continue
		}
		if (!current) intro += line
	}
	return { intro, sections }
}

/** The written sections of the template: the ones the page writes, not those the site generates. */
const writtenSections = pageSections.filter((section) => !('generated' in section && section.generated))

/**
 * Why the `##` titles of a page do not follow the template, or `null` when they do: every written
 * section in order, once, with topic sections allowed only between them, and never a generated one.
 */
export function sectionOrderProblem(titles: readonly string[], required: ReadonlyArray<{ readonly titles: readonly string[] }> = writtenSections): string | null {
	const generated = new Set(pageSections.filter((section) => 'generated' in section && section.generated).flatMap((section) => section.titles as readonly string[]))
	const seen = new Set<string>()
	let next = 0
	for (const title of titles) {
		if (seen.has(title)) return `section "${title}" is duplicated or out of order`
		seen.add(title)
		if (generated.has(title)) return `generated section "${title}" must not be written`
		if (required[next]?.titles.includes(title)) {
			next++
			continue
		}
		if (!(next > 0 && next < required.length)) return `"${title}" must be between template sections`
		if (required.some((section) => section.titles.includes(title))) return `template section "${title}" is duplicated or out of order`
	}
	return next === required.length ? null : `the sections must include ${required.map((section) => section.titles.join(' | ')).join(', ')} in order; found ${titles.join(', ')}`
}

/** What a page must have beyond the order of its sections: a description before «Uso», and a bad and a good block per common mistake. */
function structureProblems(page: WrittenPage): string[] {
	const problems: string[] = []
	const { intro, sections } = pageOutline(page.body)
	if (!intro.trim()) problems.push('the page starts with its description, before "## Uso"')
	const order = sectionOrderProblem(sections.map((section) => section.title))
	if (order) problems.push(order)
	const mistakes = sections.find((section) => section.title === 'Errores comunes')
	if (mistakes) {
		if (!mistakes.subsections.length) problems.push('"Errores comunes" needs at least one ### mistake')
		for (const mistake of mistakes.subsections) {
			const verdicts = mistake.fences.map((info) => info.split(/\s+/).slice(1))
			if (!verdicts.some((words) => words.includes('bad'))) problems.push(`"${mistake.title}" needs a \`\`\` bad block with the incorrect code`)
			if (!verdicts.some((words) => words.includes('good'))) problems.push(`"${mistake.title}" needs a \`\`\` good block with the correct code`)
		}
	}
	const examples = sections.find((section) => section.title === 'Ejemplos')
	if (examples && !examples.fences.length) problems.push('"Ejemplos" needs code')
	return problems
}

/** The frontmatter and the render of a page against the package: versions, symbols, the generated «Tipo» and its links. */
async function contentProblems(page: WrittenPage): Promise<string[]> {
	const problems: string[] = []
	if (!/^\d+\.\d+\.\d+$/.test(page.since)) problems.push('since must be a version such as 1.2.0')
	if (/\]\(|\n/.test(page.description)) problems.push('description is one line without links')
	for (const id of [...page.symbols, ...page.types]) if (!(await referenceSymbol(id))) problems.push(`${id} is not a symbol of the package`)
	for (const id of page.related) {
		if (/\.md(?:#|$)/.test(id)) continue
		if (!(await referenceSymbol(id))) problems.push(`related ${id} is not a symbol of the package`)
	}
	const info = (await referenceSymbol(page.symbols[0]!))?.info
	if (info?.since && page.since !== info.since) problems.push(`since must be the @since of ${info.name}: ${info.since}`)
	// Renders: the generated types, the related links and the guide sections it names.
	try {
		const rendered = await referencePage(page.slug)
		if (!rendered?.body.includes('class="type-block"')) problems.push('the "Tipo" section is empty')
		for (const [, href] of rendered?.body.matchAll(/href="([^"]+)"/g) ?? []) {
			// A guide resolved from the page's folder instead of the repository root.
			if (/docs\/reference\/[\w-]+\/docs\//.test(href!)) problems.push(`the link ${href} should be a page of the site`)
		}
	} catch (error) {
		problems.push(`it does not render: ${error instanceof Error ? error.message : String(error)}`)
	}
	return problems
}

/** A `ts` example of a page: where it starts in its file, and its code. */
interface Example {
	readonly page: WrittenPage
	/** The line of the page body where the code starts, from 1. */
	readonly line: number
	readonly code: string
}

/** The comment before a `ts` example of the reference that cannot compile alone: the check skips it and the site does not show it. */
export const noCheckMarker = '<!-- no-check -->'

/**
 * The `ts` fences of a page that must compile: not those marked `bad`, nor the ones that follow a
 * `<!-- no-check -->` comment.
 */
export function pageExamples(page: WrittenPage): Example[] {
	const lines = page.body.split('\n')
	const examples: Example[] = []
	let fence: { readonly marker: string; readonly check: boolean } | null = null
	let code: string[] = []
	let start = 0
	for (const [index, line] of lines.entries()) {
		if (!fence) {
			const marker = /^(`{3,})(\S*)(.*)$/.exec(line)
			if (marker) {
				const words = marker[3]!.trim().split(/\s+/)
				const previous = lines
					.slice(0, index)
					.reverse()
					.find((candidate) => candidate.trim())
				fence = { marker: marker[1]!, check: /^(?:ts|typescript)$/.test(marker[2]!) && !words.includes('bad') && previous?.trim() !== noCheckMarker }
				code = []
				start = index + 1
			}
			continue
		}
		if (line.startsWith(fence.marker) && !line.slice(fence.marker.length).trim()) {
			if (fence.check) examples.push({ page, line: start + 1, code: code.join('\n') })
			fence = null
			continue
		}
		code.push(line)
	}
	return examples
}

/** Compiler options of the examples: those of a strict Framework app. */
function exampleOptions(ts: typeof TS): TS.CompilerOptions {
	return {
		target: ts.ScriptTarget.ES2022,
		module: ts.ModuleKind.ESNext,
		moduleResolution: ts.ModuleResolutionKind.Bundler,
		lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
		types: ['node'],
		strict: true,
		noUncheckedIndexedAccess: true,
		exactOptionalPropertyTypes: true,
		skipLibCheck: true,
		noEmit: true,
	}
}

/**
 * Compiles the `ts` examples of `pages` against `@meekojs/meeko`, as files of a Framework app: the
 * names of {@link exampleAutoImports} need no import. A page whose examples fail has one problem per
 * diagnostic, with the line of its body where the block starts.
 */
export async function exampleProblems(pages: readonly WrittenPage[]): Promise<ReferenceProblem[]> {
	const examples = pages.flatMap(pageExamples)
	if (!examples.length) return []
	const ts = (await import('@typescript/typescript6')).default
	const folder = join(repositoryRoot(), 'packages', 'docs-content', '.reference-examples').replaceAll('\\', '/')
	const declarations = Object.entries(exampleAutoImports).flatMap(([specifier, names]) => names.flatMap((name) => [`\tconst ${name}: typeof import('${specifier}').${name}`, ...(autoImportedClasses.has(name) ? [`\ttype ${name} = import('${specifier}').${name}`] : [])]))
	const files = new Map([[`${folder}/autoimports.d.ts`, `declare global {\n${declarations.join('\n')}\n}\nexport {}\n`]])
	const owners = new Map<string, Example>()
	for (const [index, example] of examples.entries()) {
		const name = `${folder}/example-${index}.ts`
		files.set(name, `${example.code}\nexport {};\n`)
		owners.set(name, example)
	}
	const options = exampleOptions(ts)
	const host = ts.createCompilerHost(options)
	const { fileExists, readFile, getSourceFile } = host
	const normalize = (file: string): string => file.replaceAll('\\', '/')
	host.fileExists = (file) => files.has(normalize(file)) || fileExists.call(host, file)
	host.readFile = (file) => files.get(normalize(file)) ?? readFile.call(host, file)
	host.getSourceFile = (file, language, ...rest) => (files.has(normalize(file)) ? ts.createSourceFile(file, files.get(normalize(file))!, language, true) : getSourceFile.call(host, file, language, ...rest))
	const program = ts.createProgram([...files.keys()], options, host)
	const problems: ReferenceProblem[] = []
	for (const diagnostic of ts.getPreEmitDiagnostics(program)) {
		const owner = diagnostic.file && owners.get(normalize(diagnostic.file.fileName))
		if (!diagnostic.file || !owner) continue
		const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0)
		problems.push({ file: owner.page.file, message: `ts example at line ${owner.line + line}: TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}; fix it or mark it <!-- no-check -->` })
	}
	return problems
}

/** Options of {@link referenceProblems}. */
export interface ReferenceCheckOptions {
	/** Only the written pages of these files; every one of the context by default. The taxonomy is always checked. */
	readonly files?: readonly string[]
	/** `false` skips the compilation of the `ts` examples, which is most of the time. */
	readonly examples?: boolean
}

/**
 * What the written pages of the current source context, and the taxonomy against them, do against
 * the rules of the reference: every page belongs to the entry of its first symbol, in the folder
 * and under the slug of the taxonomy; its frontmatter names real symbols and the `@since` of the
 * package; its sections follow the template; its common mistakes show the bad and the good code; its
 * examples compile; and every entry that needs a slug or a page has it. It reads the code of the
 * working tree and the pages of the context, so call it inside `withSourceContext`.
 */
export async function referenceProblems(options: ReferenceCheckOptions = {}): Promise<ReferenceProblem[]> {
	const { entries } = await resolvedTaxonomy()
	const written = writtenPages()
	const pages = options.files ? written.filter((page) => options.files!.includes(page.file)) : written
	const problems: ReferenceProblem[] = []
	const add = (file: string, messages: readonly string[]): void => {
		for (const message of messages) problems.push({ file, message })
	}
	const generated = await apiSlugSet()
	for (const { entry, group } of entries) {
		const symbol = await referenceSymbol(entry.symbols[0]!)
		if (!symbol?.info && !entry.slug) add(taxonomyPath, [`${group.id}/${entry.name}: ${entry.symbols[0]} has no generated page; give the entry a "slug"`])
		if (symbol?.info && entry.slug && !written.some((page) => page.slug === entry.slug && page.symbols.includes(entry.symbols[0]!))) add(taxonomyPath, [`${group.id}/${entry.name}: an explicit slug needs a written page for its symbol`])
		if (entry.slug && generated.has(entry.slug)) add(taxonomyPath, [`${group.id}/${entry.name}: slug ${entry.slug} is already a generated page`])
	}
	for (const page of pages) {
		const owner = entries.find((candidate) => candidate.page === page)
		if (!owner) {
			add(page.file, ['it belongs to no entry of the taxonomy: its folder and slug must be those of the entry of its first symbol'])
			continue
		}
		if (page.group !== owner.group.id) add(page.file, ['group must be its folder'])
		if (page.symbols[0] !== owner.entry.symbols[0]) add(page.file, ['the first symbol must be the one of its entry'])
		add(page.file, [...(await contentProblems(page)), ...structureProblems(page)])
	}
	if (options.examples !== false) problems.push(...(await exampleProblems(pages)))
	return problems
}
