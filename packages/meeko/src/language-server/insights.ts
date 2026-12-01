import type { Location } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { ApiEndpoint } from '../server/runtime/discovery'
import type { AppTarget } from './app-index'
import type { FeatureContext } from './features'
import type { VirtualComponent } from './model'
import type { ReactiveAccess, ReactiveDeclaration } from './reactivity'

import { isServerRouteMiddleware } from '../framework/route-middleware-discovery'
import { appTargetAt, handlerContract, routeParams } from './app-index'
import { componentSummary, componentSummaryMarkdown } from './components'
import { t } from './l10n'
import { projectPath } from './lenses'
import { analyzeNativeForms, formActionAttributeAt, formActionEndpoints } from './native-forms'
import { analyzeReactivity, crossing, nodeAt, reactiveDeclarationAt } from './reactivity'

/** A Markdown section that the hover appends to TypeScript's quick info. */
export interface HoverSection {
	readonly markdown: string
	/** Source range of the hovered name, if TypeScript gives none. */
	readonly range?: readonly [number, number]
}

/** Link to a position of a file; VS Code opens `#L<line>,<column>` at that position. */
export function positionLink(uri: string, line: number, character: number): string {
	return `${uri}#L${line + 1},${character + 1}`
}

export function fileUri(context: FeatureContext, file: string): string {
	return context.locate(file)?.uri ?? pathToFileURL(file).href
}

const maximumListed = 8

function accessList(context: FeatureContext, accesses: readonly ReactiveAccess[]): string[] {
	const { document } = context
	const lines = accesses.slice(0, maximumListed).map((access) => {
		const position = document.positionAt(access.start)
		// `where` names code (`computed`, `on:click`, `setup`); only the words around it are translated.
		const where = access.template ? t('template `{0}`', access.where) : access.where.replace(/^function\b/, t('function'))
		return t('- [line {0}]({1}) {2}', position.line + 1, positionLink(document.uri, position.line, position.character), where)
	})
	if (accesses.length > maximumListed) lines.push(t('- … and {0} more', accesses.length - maximumListed))
	return lines
}

/** Name of a reactive declaration family. */
function kindName(kind: ReactiveDeclaration['kind']): string {
	switch (kind) {
		case 'signal':
			return t('signal')
		case 'computed':
			return t('computed value')
		case 'resource':
			return t('resource')
	}
}

/** Summary of a reactive declaration: its type, where it is read and written and whether it crosses to the client. */
export function reactiveMarkdown(context: FeatureContext, declaration: ReactiveDeclaration): string {
	const reads = declaration.accesses.filter((access) => access.read)
	const writes = declaration.accesses.filter((access) => access.write)
	const kind = kindName(declaration.kind)
	return [
		declaration.origin === 'composable' ? `**${kind}** \`${declaration.name}\`: \`${declaration.type}\`` : t('**{0}** `{1}` from `{2}`: `{3}`', kind, declaration.name, declaration.origin, declaration.type),
		'',
		reads.length ? t('**Reads ({0})**', reads.length) : t('**Reads ({0})**: none', reads.length),
		...accessList(context, reads),
		'',
		writes.length ? t('**Writes ({0})**', writes.length) : t('**Writes ({0})**: none', writes.length),
		...accessList(context, writes),
		'',
		crossing(declaration),
	].join('\n')
}

/** Reactive summary of the declaration at a source offset of the component's script or template. */
export function reactiveHover(context: FeatureContext, sourceOffset: number): HoverSection | undefined {
	const analysis = analyzeReactivity(context.project.service, context.component)
	const declaration = reactiveDeclarationAt(analysis, sourceOffset)
	return declaration ? { markdown: reactiveMarkdown(context, declaration) } : undefined
}

/**
 * The component behind a `X.d.meeko.ts` declaration that `meeko types` writes, next to it or under
 * `.meeko/types`: TypeScript (NodeNext or Bundler resolution) resolves `./X.meeko` to it.
 */
function generatedDeclarationOwner(context: FeatureContext, fileName: string): VirtualComponent | undefined {
	if (!fileName.endsWith('.d.meeko.ts')) return undefined
	const sibling = `${fileName.slice(0, -'.d.meeko.ts'.length)}.meeko`
	const types = `${context.project.root.replaceAll('\\', '/')}/.meeko/types/`
	const normalized = sibling.replaceAll('\\', '/')
	const source = normalized.toLowerCase().startsWith(types.toLowerCase()) ? `${context.project.root}/${normalized.slice(types.length)}` : sibling
	return context.project.component(source)
}

/** The `.meeko` module that an identifier names, such as `AppButton` of `import * as AppButton`. */
export function componentModuleAt(context: FeatureContext, generatedOffset: number): { component: VirtualComponent; node: ts.Identifier } | undefined {
	const program = context.project.service.getProgram()
	const file = program?.getSourceFile(context.component.virtualFilename)
	const node = file && nodeAt(file, generatedOffset)
	if (!program || !node || !ts.isIdentifier(node)) return undefined
	const checker = program.getTypeChecker()
	let symbol = checker.getSymbolAtLocation(node)
	if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
	const declaration = symbol?.declarations?.[0]
	if (!declaration || !ts.isSourceFile(declaration)) return undefined
	const component = context.project.virtualEntry(declaration.fileName) ?? generatedDeclarationOwner(context, declaration.fileName)
	return component && component.filename.endsWith('.meeko') && component !== context.component ? { component, node } : undefined
}

/** Types that the module of a component exports for its channels. */
const componentTypeNames: ReadonlySet<string> = new Set(['ComponentProps', '__MeekoComponentProps', '__MeekoPropsOnly', '__MeekoEmits', 'ComponentSnippets', 'ComponentModels', 'ComponentExposed'])

/**
 * The component whose channel type an identifier names: `AppCardSnippets`, the autoimported type
 * of `<AppCard>`, or `CardSnippets` of `import type { ComponentSnippets as CardSnippets }`.
 */
export function componentTypeAt(context: FeatureContext, generatedOffset: number): { component: VirtualComponent; node: ts.Identifier; type: string } | undefined {
	const program = context.project.service.getProgram()
	const file = program?.getSourceFile(context.component.virtualFilename)
	const node = file && nodeAt(file, generatedOffset)
	if (!program || !node || !ts.isIdentifier(node)) return undefined
	const checker = program.getTypeChecker()
	let symbol = checker.getSymbolAtLocation(node)
	if (!symbol || !(symbol.flags & ts.SymbolFlags.Alias)) return undefined
	symbol = checker.getAliasedSymbol(symbol)
	const declaration = symbol.declarations?.[0]
	if (!declaration || !ts.isTypeAliasDeclaration(declaration) || !componentTypeNames.has(declaration.name.text)) return undefined
	const fileName = declaration.getSourceFile().fileName
	const component = context.project.virtualEntry(fileName) ?? generatedDeclarationOwner(context, fileName)
	return component && component.filename.endsWith('.meeko') && component !== context.component ? { component, node, type: declaration.name.text === '__MeekoComponentProps' || declaration.name.text === '__MeekoPropsOnly' ? 'ComponentProps' : declaration.name.text === '__MeekoEmits' ? 'ComponentEmits' : declaration.name.text } : undefined
}

/** Tag name of a component: its autoimport (`AppCard` for `app/components/App/Card.meeko`) or its file name. */
export function componentTagName(context: FeatureContext, child: VirtualComponent): string {
	const key = child.filename.replaceAll('\\', '/').toLowerCase()
	const entry = context.project.autoImports().find((candidate) => candidate.component && !candidate.deprecatedFor && candidate.file.replaceAll('\\', '/').toLowerCase() === key)
	return entry?.name ?? basename(child.filename, '.meeko')
}

/** Link to a component's file, relative to the project: `[app/components/App/Card.meeko](file:///…)`. */
export function componentFile(context: FeatureContext, file: string): { label: string; uri: string } {
	return { label: projectPath(context.project.root, file), uri: fileUri(context, file) }
}

/**
 * Props, events, models, snippets and exposed members of a child component: its signature as a tag
 * in a TypeScript block, a link to its `.meeko` and the JSDoc of its members.
 */
export function componentMarkdown(context: FeatureContext, child: VirtualComponent, name = componentTagName(context, child), withFile = true): string | undefined {
	const program = context.project.service.getProgram()
	const summary = program && componentSummary(program, child)
	return summary ? componentSummaryMarkdown(summary, name, withFile ? componentFile(context, child.filename) : undefined) : undefined
}

function nodeRange(context: FeatureContext, node: ts.Node): readonly [number, number] | undefined {
	const file = node.getSourceFile()
	const start = context.component.toSource(node.getStart(file))
	return start === undefined ? undefined : [start, start + node.getWidth(file)]
}

function schemaLines(schemas: ReturnType<typeof handlerContract>): string[] {
	return (schemas?.schemas ?? []).map((schema) => (schema.from ? t('- {0}: `{1}` from `{2}`', schema.name, schema.text, schema.from) : `- ${schema.name}: \`${schema.text}\``))
}

function targetMarkdown(context: FeatureContext, target: AppTarget): string {
	const root = context.project.root
	if (target.kind === 'route') {
		if (!target.route) return t('**Route** `{0}` is not a page of this project.', target.id)
		const route = target.route
		const params = routeParams(target.id)
		return [
			t('**Route** `{0}` → [{1}]({2})', target.id, projectPath(root, route.file), fileUri(context, route.file)),
			'',
			params.length ? `- params: \`{ ${params.map((param) => `${param.name}: string`).join('; ')} }\`` : t('- params: none'),
			`- render: ${route.render ?? 'ssr'}`,
			route.layout ? `- layout: \`${route.layout.name}\`` : t('- layout: none'),
			route.layouts.length ? `- layouts: ${route.layouts.map((layout) => projectPath(root, layout)).join(' › ')}` : t('- layouts: none'),
		].join('\n')
	}
	if (target.kind === 'layout') {
		if (!target.file) return t('**Layout** `{0}` does not exist: create `app/layouts/{0}.meeko`.', target.name)
		const pages = (context.app?.routes ?? []).filter((route) => route.layout?.name === target.name).map((route) => `\`${route.id}\``)
		return [
			`**Layout** \`${target.name}\` → [${projectPath(root, target.file)}](${fileUri(context, target.file)})`,
			'',
			pages.length ? t('- pages: {0}', pages.join(', ')) : t('- pages: none'),
		].join('\n')
	}
	if (target.kind === 'middleware') {
		if (!target.file) {
			const global = context.app?.middleware?.global.get(target.name)
			return global ? t('**Middleware** `{0}` is global ([{1}]({2})): it already runs on every route.', target.name, projectPath(root, global), fileUri(context, global)) : t('**Middleware** `{0}` does not exist: create `app/middleware/{0}.ts` with `defineRouteMiddleware(..., { global: false })`, or `app/middleware/{0}.server.ts` with `defineServerRouteMiddleware` for a server one.', target.name)
		}
		const file = target.file
		const pages = (context.app?.routes ?? []).filter((route) => route.middleware?.includes(file) || route.serverMiddleware?.includes(file)).map((route) => `\`${route.id}\``)
		return [
			`**Middleware** \`${target.name}\` → [${projectPath(root, file)}](${fileUri(context, file)})`,
			'',
			// Since 1.6, `*.server.ts` route middleware runs only on the server.
			...(isServerRouteMiddleware(file) ? [t('- server only: it runs on the server, with the request session, and never reaches the browser')] : []),
			pages.length ? t('- pages: {0}', pages.join(', ')) : t('- pages: none'),
		].join('\n')
	}
	if (target.kind === 'api' && target.action) return formActionMarkdown(context, target.label, target.endpoints)
	if (target.kind === 'api') {
		if (!target.endpoints.length) return t('**API** `{0}` has no GET handler in `server/api`.', target.label)
		return target.endpoints
			.map((endpoint) => {
				const contract = handlerContract(endpoint.file, 'api')
				const link = contract ? positionLink(fileUri(context, endpoint.file), contract.line, contract.character) : fileUri(context, endpoint.file)
				return [
					`**${endpoint.method}** \`${endpoint.pathname}\` → handler [${projectPath(root, endpoint.file)}](${link})`,
					...(contract?.schemas.length || contract?.contentType ? [''] : []),
					...schemaLines(contract),
					...(contract?.contentType ? [`- contentType: \`${contract.contentType}\``] : []),
				].join('\n')
			})
			.join('\n\n')
	}
	if (!target.endpoint) return t('**RPC** `{0}` has no procedure in `server/rpc`.', target.id)
	const contract = handlerContract(target.endpoint.file, 'rpc')
	const link = contract ? positionLink(fileUri(context, target.endpoint.file), contract.line, contract.character) : fileUri(context, target.endpoint.file)
	return [
		`**RPC** \`${target.id}\` (POST \`${target.endpoint.pathname}\`) → handler [${projectPath(root, target.endpoint.file)}](${link})`,
		...(contract?.schemas.length ? ['', ...schemaLines(contract)] : []),
	].join('\n')
}

/**
 * The `action` of a form: the `POST` route it posts to, the `body` schema of its handler and its
 * `form` options (`files`, `echo`, `redirect`) as the handler declares them.
 */
function formActionMarkdown(context: FeatureContext, action: string, endpoints: readonly ApiEndpoint[]): string {
	const root = context.project.root
	if (!endpoints.length) return t('**Form action** `{0}` has no POST handler in `server/api`.', action)
	return endpoints
		.map((endpoint) => {
			const contract = handlerContract(endpoint.file, 'api')
			const link = contract ? positionLink(fileUri(context, endpoint.file), contract.line, contract.character) : fileUri(context, endpoint.file)
			const body = contract?.schemas.find((schema) => schema.name === 'body')
			const form = contract?.form
			return [
				t('**Form action** `{0}`: **POST** `{1}` → handler [{2}]({3})', action, endpoint.pathname, projectPath(root, endpoint.file), link),
				'',
				body ? (body.from ? t('- {0}: `{1}` from `{2}`', 'body', body.text, body.from) : `- body: \`${body.text}\``) : t('- body: none'),
				...(form
					? [
							form.files === undefined ? t('- files: not readable statically') : `- files: \`${form.files}\``,
							...(form.echo ? [form.echo.length ? `- echo: ${form.echo.map((name) => `\`${name}\``).join(', ')}` : t('- echo: none')] : []),
							...(form.redirect ? [t('- redirect: declared')] : []),
						]
					: [t('- form: not declared, so the route does not accept a native form')]),
			].join('\n')
		})
		.join('\n\n')
}

/** Locations of the handlers of some endpoints or procedures, at their `handler` member. */
function handlerLocations(context: FeatureContext, files: readonly string[], kind: 'api' | 'rpc'): Location[] {
	const start = { line: 0, character: 0 }
	return files.map((file): Location => {
		const contract = handlerContract(file, kind)
		const position = contract ? { line: contract.line, character: contract.character } : start
		return { uri: fileUri(context, file), range: { start: position, end: position } }
	})
}

/** The static `action="…"` of a `<form>` of a form at a source offset, with its routes. */
function templateFormAction(context: FeatureContext, sourceOffset: number): { action: string; start: number; end: number; endpoints: ApiEndpoint[] } | undefined {
	if (!context.app) return undefined
	const found = formActionAttributeAt(context.component.source, context.component.filename, sourceOffset)
	return found && { action: found.value.trim(), start: found.start, end: found.end, endpoints: formActionEndpoints(context.app.api, found.value.trim()) }
}

/** Hover on the static `action="…"` of a `<form>` that belongs to a form of `useForm`. */
export function formActionHover(context: FeatureContext, sourceOffset: number): HoverSection | undefined {
	const found = templateFormAction(context, sourceOffset)
	return found && { markdown: formActionMarkdown(context, found.action, found.endpoints), range: [found.start, found.end] }
}

/** Definition of the static `action="…"` of a `<form>` of a form: its handler. */
export function formActionDefinition(context: FeatureContext, sourceOffset: number): Location[] | undefined {
	const found = templateFormAction(context, sourceOffset)
	const locations = found
		? handlerLocations(
				context,
				found.endpoints.map((endpoint) => endpoint.file),
				'api',
			)
		: []
	return locations.length ? locations : undefined
}

/** The static `action="…"` of the `<form>`s of forms with their handler, for the document links. */
export function formActionLinks(context: FeatureContext): Array<{ start: number; end: number; location: Location }> {
	if (!context.app) return []
	const links: Array<{ start: number; end: number; location: Location }> = []
	for (const found of analyzeNativeForms(context.component.source, context.component.filename).actions) {
		const [location] = handlerLocations(
			context,
			formActionEndpoints(context.app.api, found.value.trim()).map((endpoint) => endpoint.file),
			'api',
		)
		if (location && found.end > found.start) links.push({ start: found.start, end: found.end, location })
	}
	return links
}

function targetAt(context: FeatureContext, generatedOffset: number): AppTarget | undefined {
	const program = context.project.service.getProgram()
	return program && context.app ? appTargetAt(program, context.component.virtualFilename, generatedOffset, context.app) : undefined
}

/** Route of `href(...)`, endpoint of `useApi`/`api.*` or procedure of `useRpcQuery`/`useRpcMutation`/`rpc.*`. */
export function appTargetHover(context: FeatureContext, generatedOffset: number): HoverSection | undefined {
	const target = targetAt(context, generatedOffset)
	if (!target) return undefined
	const range = nodeRange(context, target.node)
	return { markdown: targetMarkdown(context, target), ...(range ? { range } : {}) }
}

/** Definition of a route id (its page) or of an endpoint or procedure (its handler). */
export function appTargetDefinition(context: FeatureContext, generatedOffset: number): Location[] | undefined {
	const target = targetAt(context, generatedOffset)
	if (!target) return undefined
	const start = { line: 0, character: 0 }
	if (target.kind === 'route') return target.route ? [{ uri: fileUri(context, target.route.file), range: { start, end: start } }] : undefined
	if (target.kind === 'layout' || target.kind === 'middleware') return target.file ? [{ uri: fileUri(context, target.file), range: { start, end: start } }] : undefined
	const files = target.kind === 'api' ? target.endpoints.map((endpoint) => endpoint.file) : target.endpoint ? [target.endpoint.file] : []
	const locations = handlerLocations(context, files, target.kind === 'api' ? 'api' : 'rpc')
	return locations.length ? locations : undefined
}
