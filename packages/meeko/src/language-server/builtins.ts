import type { Location } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'

import type { BuiltinTag } from './builtin-tags'
import type { ComponentMember, ComponentSummary } from './components'
import type { FeatureContext } from './features'
import type { ComponentTag } from './model'

import { builtinTag } from './builtin-tags'
import { componentMemberDocs, componentSignature, htmlAttribute, memberDocumentation, typeFormat } from './components'
import { positionLink } from './insights'
import { t } from './l10n'
import { locationOf } from './locations'

/** The props type of a built-in tag in the virtual code (`MeekoLinkProps<"/users/[id]">`) and the interface that declares it. */
interface BuiltinProps {
	readonly checker: ts.TypeChecker
	readonly type: ts.Type
	readonly at: ts.Node
	readonly declaration?: ts.Declaration & { readonly name?: ts.Node }
}

function builtinProps(context: FeatureContext, tag: ComponentTag): BuiltinProps | undefined {
	const program = context.project.service.getProgram()
	const file = program?.getSourceFile(context.component.virtualFilename)
	const alias = file?.statements.find((statement): statement is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(statement) && statement.name.text === tag.builtin?.alias)
	if (!program || !alias) return undefined
	const checker = program.getTypeChecker()
	const type = checker.getTypeAtLocation(alias.name)
	// A package before 1.4 does not declare the props type: the table describes the tag instead.
	if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return undefined
	const declaration = type.getSymbol()?.declarations?.[0] ?? type.aliasSymbol?.declarations?.[0]
	return { checker, type, at: alias, ...(declaration ? { declaration } : {}) }
}

/** The props of a built-in tag as attributes (`bind:params?: { id: string }`), from the package's type or the table. */
function builtinMembers(tag: BuiltinTag, props: BuiltinProps | undefined): ComponentMember[] {
	const attribute = (name: string): string => tag.props.find((prop) => prop.name === name)?.attributes[0] ?? name
	if (!props) {
		return tag.props.map((prop) => ({ name: prop.attributes[0]!, type: prop.type, optional: prop.optional, documentation: prop.documentation }))
	}
	const { checker, type, at } = props
	return checker.getPropertiesOfType(type).map((symbol) => {
		const optional = (symbol.flags & ts.SymbolFlags.Optional) !== 0
		let member = checker.getTypeOfSymbolAtLocation(symbol, at)
		if (optional) member = checker.getNonNullableType(member)
		const documentation = memberDocumentation(checker, symbol)
		return { name: attribute(symbol.name), type: checker.typeToString(member, at, typeFormat), optional, ...(documentation ? { documentation } : {}), ...(htmlAttribute(symbol) ? { inherited: true as const } : {}) }
	})
}

/**
 * Hover of `<MeekoLink>`, `<MeekoOutlet />` and the other built-in tags: their props with the types
 * of `@meekojs/meeko/framework` (the routes of `to`, the `params` of that route…), their content,
 * what they render and a link to the guide. `undefined` for a component tag.
 */
export function builtinTagHover(context: FeatureContext, tag: ComponentTag): string | undefined {
	const builtin = tag.builtin && builtinTag(tag.builtin.name)
	if (!builtin) return undefined
	const props = builtinProps(context, tag)
	const summary: ComponentSummary = {
		props: builtinMembers(builtin, props),
		events: [],
		models: [],
		snippets: builtin.snippets.map((snippet) => ({ name: snippet.name, type: `[${snippet.parameters}]`, optional: snippet.optional, documentation: snippet.documentation })),
	}
	const location = props && builtinTagDefinition(context, tag)?.[0]
	const kind = builtin.element ? t('Meeko tag · renders `<{0}>`', builtin.element) : builtin.component ? t('Meeko tag · component') : t('Meeko tag')
	return [
		['```ts', componentSignature(summary, builtin.name), '```'].join('\n'),
		location ? `${kind} · props: [\`${builtin.propsType}\`](${positionLink(location.uri, location.range.start.line, location.range.start.character)})` : kind,
		builtin.summary,
		...componentMemberDocs(summary),
		t('[Guide to `<{0}>`]({1})', builtin.name, builtin.guide),
	].join('\n\n')
}

/** "Go to definition" of a built-in tag: the interface of its props in `@meekojs/meeko/framework`. */
export function builtinTagDefinition(context: FeatureContext, tag: ComponentTag): Location[] | undefined {
	const declaration = builtinProps(context, tag)?.declaration
	if (!declaration) return undefined
	const node = declaration.name ?? declaration
	const file = node.getSourceFile()
	const location = locationOf(context, file.fileName, { start: node.getStart(file), length: node.getWidth(file) })
	return location ? [location] : undefined
}
