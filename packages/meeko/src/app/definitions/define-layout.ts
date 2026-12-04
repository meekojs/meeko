import ts from '@typescript/typescript6'

import { jsdoc } from './compiler-docs'

/** Code of a misplaced `defineLayout`: outside a named layout of `app/layouts`, or not a top-level statement. */
export const layoutMacroCode = 'MEEK144'

/** Names of named layouts: the path under `app/layouts` without `.meeko`, with `/` between folders. */
export const layoutNamePattern = /^[A-Za-z0-9][\w-]*(?:\/[A-Za-z0-9][\w-]*)*$/

export class LayoutMacroError extends Error {
	constructor(
		readonly code: string,
		message: string,
		readonly node: ts.Node,
	) {
		super(message)
	}
}

/** Whether `node` is the identifier of a `defineLayout` reference, not a property name. */
function isMacroReference(node: ts.Node): node is ts.Identifier {
	if (!ts.isIdentifier(node) || node.text !== 'defineLayout') return false
	const parent = node.parent
	if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
	if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)) && parent.name === node) return false
	return true
}

/** The first reference to `defineLayout` in a script, wherever it is. */
export function firstLayoutMacroReference(file: ts.SourceFile): ts.Identifier | undefined {
	let found: ts.Identifier | undefined
	const visit = (node: ts.Node): void => {
		if (found) return
		if (isMacroReference(node)) {
			found = node
			return
		}
		ts.forEachChild(node, visit)
	}
	visit(file)
	return found
}

/** Whether `statement` is a top-level `defineLayout(...)` statement, which the compiler removes. */
export function isLayoutMacroStatement(statement: ts.Statement): statement is ts.ExpressionStatement & { readonly expression: ts.CallExpression } {
	return ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) && ts.isIdentifier(statement.expression.expression) && statement.expression.expression.text === 'defineLayout' && ts.isSourceFile(statement.parent)
}

/**
 * The top-level `defineLayout(...)` statements of a script, in order. Any other reference (inside a
 * function, a condition or an expression) fails with `MEEK144`: the macro is read without running
 * the script, so it must be a statement of its own.
 */
export function analyzeLayoutMacro(file: ts.SourceFile): readonly (ts.ExpressionStatement & { readonly expression: ts.CallExpression })[] {
	const statements: (ts.ExpressionStatement & { readonly expression: ts.CallExpression })[] = []
	const visit = (node: ts.Node): void => {
		if (isMacroReference(node)) {
			const call = node.parent
			const statement = ts.isCallExpression(call) && call.expression === node ? call.parent : undefined
			if (!statement || !ts.isStatement(statement) || !isLayoutMacroStatement(statement) || statement.expression !== call) {
				throw new LayoutMacroError(layoutMacroCode, 'defineLayout debe ser una sentencia propia de nivel superior del <script>, como defineLayout({ pages: ["(dashboard)/**"] }), para que Meeko pueda leerla sin ejecutar el componente', node)
			}
			statements.push(statement)
		}
		ts.forEachChild(node, visit)
	}
	visit(file)
	return statements
}

/**
 * Where `defineLayout` is admitted: a named layout of `app/layouts` of a source other than
 * `default`. `undefined` when it is; otherwise the message of `MEEK144`.
 *
 * @param paths Paths of the file relative to each source root that contains it, with `/`.
 */
export function layoutMacroPlacementError(paths: readonly string[]): string | undefined {
	const names = paths.flatMap((path) => (path.startsWith('app/layouts/') && path.endsWith('.meeko') ? [path.slice('app/layouts/'.length, -'.meeko'.length)] : []))
	if (names.some((name) => name !== 'default' && layoutNamePattern.test(name))) return undefined
	if (names.includes('default')) return 'defineLayout no se admite en app/layouts/default.meeko: el layout default ya envuelve todas las páginas que no eligen otro. Usa defineLayout en otro layout con nombre de app/layouts'
	return 'defineLayout sólo se admite en un layout con nombre de app/layouts (app/layouts/<nombre>.meeko), donde declara las páginas que envuelve; aquí no tiene efecto. Las páginas, los componentes, los +layout.meeko, app/app.meeko, app/error.meeko y los layouts de meeko.addLayout no reclaman páginas'
}

/** Type of the argument of `defineLayout`, for the editor and for `meeko check`. */
export const layoutMacroOptionsType = '{ readonly pages: readonly string[] }'

export const defineLayoutDocs = jsdoc(
	'Macro de compilación de un layout con nombre de `app/layouts`: declara las páginas que envuelve',
	'sin repetir `definePage({ layout })` en cada una ni añadir un `+group.ts`. Meeko la lee sin',
	'ejecutar el componente y la quita del código compilado.',
	'',
	'Cada patrón de `pages` se compara con la ruta de la página bajo `app/pages`, con `/` y sin',
	'`.meeko` (`(dashboard)/reports/index`): `*` vale dentro de un segmento y `**` por cualquier número',
	'de segmentos, también ninguno. Un patrón que empieza por `!` excluye. Las carpetas de grupo',
	'`(nombre)` se escriben tal cual.',
	'',
	'El `layout` de la página (`definePage`) y el de sus `+group.ts` ganan; dos layouts que reclaman la',
	'misma página son un error. No se admite en `default` ni fuera de un layout con nombre (`MEEK144`).',
	'',
	'@since 1.15.0',
	'@example',
	'```html',
	'<!-- app/layouts/dashboard.meeko -->',
	'<script lang="ts">',
	'defineLayout({ pages: ["(dashboard)/**", "settings/**", "!settings/public"] });',
	'const props = defineProps<{ title?: string }>();',
	'</script>',
	'<template>',
	'  <aside>{props.title}</aside>',
	'  <MeekoOutlet />',
	'</template>',
	'```',
	'@see https://github.com/meekojs/meeko/blob/main/docs/routing-layouts.md#layouts-con-nombre',
)
