import ts from '@typescript/typescript6'

/** Parsea el texto de una expresión de plantilla con TypeScript; `undefined` si no es una expresión válida. */
export function parseExpression(text: string): { file: ts.SourceFile; expression: ts.Expression } | undefined {
	const file = ts.createSourceFile('expression.ts', `(${text})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const statement = file.statements[0]
	if (file.statements.length !== 1 || !statement || !ts.isExpressionStatement(statement) || !ts.isParenthesizedExpression(statement.expression)) return undefined
	if ((file as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics?.length) return undefined
	return { file, expression: statement.expression.expression }
}

/** La clave y el valor de una propiedad `clave: valor` o `clave` de un objeto literal, si la clave es fija. */
export function plainProperty(property: ts.ObjectLiteralElementLike): { key: string; value: ts.Expression } | undefined {
	if (ts.isShorthandPropertyAssignment(property)) return { key: property.name.text, value: property.name }
	if (ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) return { key: property.name.text, value: property.initializer }
	return undefined
}
