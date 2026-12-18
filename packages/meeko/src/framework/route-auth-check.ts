import ts from '@typescript/typescript6'
import { readFile } from 'node:fs/promises'

import type { CompileDiagnostic } from '../compiler/parser/sfc'
import type { ApiEndpoint, RpcEndpoint, SocketEndpoint } from '../server/runtime/discovery'

import { discoverServerManifest } from '../server/api/manifest-discovery'

export const missingAuthDiagnostic = 'MEEK157'

/** Who the warning names: the method and path of a route, a procedure or a channel. */
function endpointLabel(endpoint: ApiEndpoint | RpcEndpoint | SocketEndpoint): string {
	if (endpoint.kind === 'api') return `la ruta ${endpoint.method} ${endpoint.pathname}`
	if (endpoint.kind === 'rpc') return `el procedimiento ${endpoint.id}`
	return `el canal ${endpoint.name}`
}

/**
 * The object literal of `export default defineX({...})`, through `as`, `satisfies` and parentheses.
 * `undefined` when the definition is built elsewhere (a variable, a factory), which cannot be read here.
 */
function definitionLiteral(file: ts.SourceFile): ts.ObjectLiteralExpression | undefined {
	const assignment = file.statements.find((statement): statement is ts.ExportAssignment => ts.isExportAssignment(statement) && !statement.isExportEquals)
	let node: ts.Expression | undefined = assignment?.expression
	while (node && !ts.isObjectLiteralExpression(node)) {
		if (ts.isCallExpression(node)) node = node.arguments[0]
		else if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) node = node.expression
		else return undefined
	}
	return node
}

/** Whether the definition says who may call it. A spread may bring `auth`, so it counts as an answer. */
function declaresAccess(definition: ts.ObjectLiteralExpression): boolean {
	return definition.properties.some((property) => {
		if (ts.isSpreadAssignment(property)) return true
		const name = property.name
		return name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name)) && (name.text === 'auth' || name.text === 'authorize')
	})
}

/** The property `name` of a definition, when it is a plain assignment. */
function definitionProperty(definition: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
	for (const property of definition.properties) {
		if (ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && property.name.text === name) return property.initializer
	}
	return undefined
}

/** The definition literal of an endpoint file and its position, or `undefined` when it is built elsewhere. */
async function endpointDefinition(endpoint: ApiEndpoint | RpcEndpoint | SocketEndpoint): Promise<{ readonly definition: ts.ObjectLiteralExpression; readonly location: CompileDiagnostic['location'] } | undefined> {
	const text = await readFile(endpoint.file, 'utf8')
	const file = ts.createSourceFile(endpoint.file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const definition = definitionLiteral(file)
	if (!definition) return undefined
	const start = definition.getStart(file)
	const position = file.getLineAndCharacterOfPosition(start)
	return { definition, location: { offset: start, line: position.line + 1, column: position.character + 1 } }
}

/** A public endpoint without its own `rateLimit`, for `meeko doctor --security`. */
export interface UnlimitedPublicEndpoint {
	readonly file: string
	/** Line of the definition, from 1. */
	readonly line: number
	/** The endpoint as `MEEK157` names it: "la ruta POST /api/contact". */
	readonly label: string
}

/**
 * Mutations of `server/api` (every method but `GET`) and procedures of `server/rpc` that declare
 * `auth: "public"` or `"optional"` and no `rateLimit`: anyone can call them as often as they like.
 * Definitions that are not an object literal, or that spread another object, are not reported.
 */
export async function publicEndpointsWithoutRateLimit(projectRoot: string): Promise<UnlimitedPublicEndpoint[]> {
	const manifest = await discoverServerManifest(projectRoot).catch(() => undefined)
	if (!manifest) return []
	const found: UnlimitedPublicEndpoint[] = []
	for (const endpoint of [...manifest.api.filter((route) => route.method !== 'GET'), ...manifest.rpc]) {
		const read = await endpointDefinition(endpoint)
		if (!read || read.definition.properties.some(ts.isSpreadAssignment)) continue
		const auth = definitionProperty(read.definition, 'auth')
		if (!auth || !ts.isStringLiteralLike(auth) || (auth.text !== 'public' && auth.text !== 'optional')) continue
		if (definitionProperty(read.definition, 'rateLimit')) continue
		found.push({ file: endpoint.file, line: read.location.line, label: endpointLabel(endpoint) })
	}
	return found
}

/**
 * `MEEK157`: a route of `server/api`, a procedure of `server/rpc` or a channel of `server/socket`
 * whose definition declares neither `auth` nor `authorize`, so anyone can call it. It is a warning,
 * since the route works: what it asks is that being public is written down, with `auth: "public"`,
 * and not the result of forgetting `auth`. A definition that is not an object literal in the file
 * itself, or that spreads another object, is not reported.
 */
export async function routesWithoutAuth(projectRoot: string): Promise<CompileDiagnostic[]> {
	// A name that does not fit the conventions is reported by its own check.
	const manifest = await discoverServerManifest(projectRoot).catch(() => undefined)
	if (!manifest) return []
	const diagnostics: CompileDiagnostic[] = []
	for (const endpoint of [...manifest.api, ...manifest.rpc, ...(manifest.socket ?? [])]) {
		const read = await endpointDefinition(endpoint)
		if (!read || declaresAccess(read.definition)) continue
		diagnostics.push({
			code: missingAuthDiagnostic,
			filename: endpoint.file,
			location: read.location,
			severity: 'warning',
			message: `Cualquiera puede usar ${endpointLabel(endpoint)}, que no declara auth ni authorize. Si es público a propósito, escribe auth: "public"; si no, auth: "required", auth: { can } o authorize`,
		})
	}
	return diagnostics
}
