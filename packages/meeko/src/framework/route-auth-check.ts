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
		const text = await readFile(endpoint.file, 'utf8')
		const file = ts.createSourceFile(endpoint.file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
		const definition = definitionLiteral(file)
		if (!definition || declaresAccess(definition)) continue
		const start = definition.getStart(file)
		const position = file.getLineAndCharacterOfPosition(start)
		diagnostics.push({
			code: missingAuthDiagnostic,
			filename: endpoint.file,
			location: { offset: start, line: position.line + 1, column: position.character + 1 },
			severity: 'warning',
			message: `Cualquiera puede usar ${endpointLabel(endpoint)}, que no declara auth ni authorize. Si es público a propósito, escribe auth: "public"; si no, auth: "required", auth: { can } o authorize`,
		})
	}
	return diagnostics
}
