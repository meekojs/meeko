import ts from '@typescript/typescript6'

import { bindingNames, isWriteTarget, rootReferences } from '../../app/definitions/scope'

/** Whether `node` runs apart from its top-level statement: inside a function or a class. */
function isDeferred(node: ts.Node): boolean {
	for (let current = node.parent; !ts.isSourceFile(current); current = current.parent) {
		if (ts.isFunctionLike(current) || ts.isClassLike(current)) return true
	}
	return false
}

/**
 * Names of the `let` and `var` declarations of the synchronous setup that the script may write once
 * the setup has returned: inside a function (a handler, `onMounted`, an `effect`) or from `split` on,
 * the first statement of the browser continuation. A name that only the setup itself writes has its
 * final value when the template receives it.
 */
export function namesWrittenLater(file: ts.SourceFile, split: number): Set<string> {
	const declared = new Set<string>()
	for (const statement of file.statements.slice(0, split)) {
		if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Const) !== 0) continue
		for (const declaration of statement.declarationList.declarations) for (const name of bindingNames(declaration.name)) declared.add(name)
	}
	if (declared.size === 0) return declared
	const continuation = file.statements[split]?.pos ?? Infinity
	const written = rootReferences(file, (name) => declared.has(name)).filter((reference) => isWriteTarget(reference) && (reference.pos >= continuation || isDeferred(reference)))
	return new Set(written.map((reference) => reference.text))
}
