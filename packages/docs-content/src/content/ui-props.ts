import type TS from '@typescript/typescript6'

import { readdirSync, readFileSync } from 'node:fs'

import { repositoryRoot } from './repository'

/*
 * The props of the components of `@meekojs/ui`, read from their sources with the TypeScript checker: the
 * type, the description and the version come from the JSDoc of `UI<Name>Props` (the same text the editor
 * shows), and the default from the destructuring of `defineProps` in the component. The site of UI shows
 * them with <DocsApi>; scripts/ui-props.ts writes them to apps/ui before its dev, build and check, so that no
 * table is written by hand.
 */

/** A row of the props table of a component, the shape <DocsApi> takes. */
export interface UIPropRow {
	readonly name: string
	readonly type: string
	readonly description: string
	readonly default?: string
	readonly since?: string
}

const uiFolder = 'packages/ui'

/**
 * The file of each component by its name, as the module of UI names them: `Page/Index.meeko` is `UIPage` and
 * `Layout/Default/Index.meeko` is `UILayoutDefault` (see packages/ui/src/component-names.ts).
 */
function componentFiles(root: string): Map<string, string> {
	const folder = `${root}/${uiFolder}/src/app/components`
	const files = new Map<string, string>()
	for (const entry of readdirSync(folder, { recursive: true }) as string[]) {
		const path = entry.replaceAll('\\', '/')
		if (!/(?:^|\/)Index\.meeko$/.test(path) || path.split('/').includes('internal')) continue
		files.set(`UI${path.split('/').slice(0, -1).join('')}`, `${folder}/${path}`)
	}
	return files
}

/** The defaults of `const { a = 'x', … } = defineProps<…>()` in the `<script>` of a component, as source text. */
function propDefaults(ts: typeof TS, file: string): Map<string, string> {
	const script = /<script\b[^>]*lang="ts"[^>]*>([\s\S]*?)<\/script>/.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
	const source = ts.createSourceFile(file, script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const defaults = new Map<string, string>()
	const visit = (node: TS.Node): void => {
		if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer && ts.isCallExpression(node.initializer) && node.initializer.expression.getText() === 'defineProps') {
			for (const element of node.name.elements) {
				if (!element.initializer) continue
				const name = (element.propertyName ?? element.name).getText()
				defaults.set(name, ts.isStringLiteral(element.initializer) ? element.initializer.text : element.initializer.getText())
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(source)
	return defaults
}

/** A type as the table writes it: a union of literals as `a | b`, without the `undefined` of an optional prop. */
function typeText(ts: typeof TS, checker: TS.TypeChecker, type: TS.Type): string {
	const members = (type.isUnion() ? type.types : [type]).filter((member) => !(member.flags & ts.TypeFlags.Undefined))
	if (members.length && members.every((member) => member.isStringLiteral())) return members.map((member) => (member as TS.StringLiteralType).value).join(' | ')
	if (members.length && members.every((member) => member.flags & ts.TypeFlags.BooleanLiteral)) return 'boolean'
	return members.map((member) => checker.typeToString(member, undefined, ts.TypeFormatFlags.NoTruncation)).join(' | ')
}

/**
 * The props table of each component: the props that `@meekojs/ui` declares, in the order of its type, then
 * `ui` with the names of its slots and one row for the attributes the root receives. A prop without JSDoc has
 * an empty description: ui-props.test.ts rejects it.
 */
export async function uiPropRows(components: readonly string[]): Promise<Record<string, UIPropRow[]>> {
	const ts = (await import('@typescript/typescript6')).default
	const root = repositoryRoot()
	const parsed = ts.getParsedCommandLineOfConfigFile(
		`${root}/${uiFolder}/tsconfig.json`,
		{},
		{
			...ts.sys,
			onUnRecoverableConfigFileDiagnostic(diagnostic) {
				throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
			},
		},
	)
	if (!parsed) throw new Error(`${uiFolder}/tsconfig.json could not be read`)
	const entry = `${root}/${uiFolder}/src/runtime.ts`
	const program = ts.createProgram([entry], { ...parsed.options, noEmit: true })
	const checker = program.getTypeChecker()
	const module = checker.getSymbolAtLocation(program.getSourceFile(entry)!)
	if (!module) throw new Error(`${entry} has no exports`)
	const exports = new Map(checker.getExportsOfModule(module).map((symbol) => [symbol.name, symbol]))
	const own = (declaration: TS.Declaration): boolean => declaration.getSourceFile().fileName.replaceAll('\\', '/').startsWith(`${root}/${uiFolder}/src/`)
	const files = componentFiles(root)
	const tables: Record<string, UIPropRow[]> = {}
	for (const component of components) {
		const symbol = exports.get(`${component}Props`)
		if (!symbol) throw new Error(`@meekojs/ui/runtime does not export ${component}Props`)
		const type = checker.getDeclaredTypeOfSymbol(symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol)
		const file = files.get(component)
		if (!file) throw new Error(`${component}: no Index.meeko in ${uiFolder}/src/app/components`)
		const defaults = propDefaults(ts, file)
		const rows: UIPropRow[] = []
		let attributes = false
		for (const property of checker.getPropertiesOfType(type)) {
			const declarations = property.getDeclarations() ?? []
			if (!declarations.some(own)) {
				attributes = true
				continue
			}
			const propertyType = checker.getTypeOfSymbol(property)
			if (property.name === 'ui') {
				const slots = checker.getPropertiesOfType(checker.getNonNullableType(propertyType)).map((slot) => slot.name)
				rows.push({ name: 'ui', type: `{ ${slots.map((slot) => `${slot}?`).join(', ')} }`, description: `Clases adicionales de cada slot: ${slots.map((slot) => `\`${slot}\``).join(', ')}.` })
				continue
			}
			const since = property
				.getJsDocTags(checker)
				.find((tag) => tag.name === 'since')
				?.text?.map((part) => part.text)
				.join('')
				.trim()
			const value = defaults.get(property.name)
			rows.push({
				name: property.name,
				type: typeText(ts, checker, propertyType),
				description: ts.displayPartsToString(property.getDocumentationComment(checker)).replace(/\s+/g, ' ').trim(),
				...(value === undefined ? {} : { default: value }),
				...(since ? { since } : {}),
			})
		}
		if (attributes) rows.push({ name: 'atributos', type: 'HTML', description: 'Los demás atributos, como `lang` o `dir`, llegan a la raíz.' })
		tables[component] = rows
	}
	return tables
}

/** The components whose props table the site of UI generates; the others still write theirs by hand. */
export const documentedComponents: readonly string[] = ['UILayoutDefault', 'UIPage']

/** Where scripts/ui-props.ts writes the tables, from the repository root; ignored by git, like every `*.generated.ts`. */
export const uiPropsModulePath = 'apps/ui/app/utils/ui-props.generated.ts'

/** A string as a single-quoted TypeScript literal. */
const quote = (text: string): string => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`

/** The module with the tables, formatted as Prettier and Perfectionist leave it: keys in order, one row per line. */
export function uiPropsModule(tables: Readonly<Record<string, readonly UIPropRow[]>>): string {
	const rows = (list: readonly UIPropRow[]): string =>
		list
			.map((row) => {
				const fields = Object.entries(row)
					.filter(([, value]) => value !== undefined)
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([key, value]) => `${key}: ${quote(String(value))}`)
				return `\t\t{ ${fields.join(', ')} },\n`
			})
			.join('')
	const components = Object.keys(tables)
		.sort((a, b) => a.localeCompare(b))
		.map((name) => `\t${name}: [\n${rows(tables[name]!)}\t],\n`)
		.join('')
	return [
		'// Generado a partir del JSDoc de @meekojs/ui por `pnpm -F meeko-docs-content ui-props`, que ejecutan dev, build y',
		'// check de apps/ui; git lo ignora. Para cambiar una tabla, cambia el JSDoc de las props del componente (su types.ts).',
		`export const uiComponentProps = {\n${components}} as const\n`,
	].join('\n')
}
