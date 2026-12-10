import type { Dirent } from 'node:fs'

import ts from '@typescript/typescript6'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

import type { TemplateAttribute, TemplateNode } from '../compiler/parser/template'

import { locate, MeekoCompileError, parseSfc } from '../compiler/parser/sfc'
import { attributeValueStart, parseTemplate } from '../compiler/parser/template'

/** Una modificación aplicada (o que se aplicaría con `--dry-run`) en una línea del archivo. */
export interface UiMigrationChange {
	readonly line: number
	readonly description: string
}

/** Algo que la migración no puede resolver sola: hay que revisarlo a mano. */
export interface UiMigrationIssue {
	readonly line: number
	readonly message: string
}

/** Resultado de migrar el texto de un archivo. `code` es el texto nuevo, igual al original si no hay cambios. */
export interface UiMigrationResult {
	readonly code: string
	readonly changes: readonly UiMigrationChange[]
	readonly manual: readonly UiMigrationIssue[]
}

/** Resultado de un archivo dentro de un directorio, con la ruta relativa y `/` como separador. */
export interface UiMigrationFileReport extends Omit<UiMigrationResult, 'code'> {
	readonly path: string
	/** El archivo no se pudo analizar; no se tocó. */
	readonly error?: string
}

/** Resumen de `meeko migrate ui-1.12` sobre un directorio. */
export interface UiMigrationReport {
	readonly root: string
	readonly dryRun: boolean
	/** Sólo los archivos con cambios, avisos o errores, por orden de ruta. */
	readonly files: readonly UiMigrationFileReport[]
}

/** Nombre de la migración en la CLI: `meeko migrate ui-1.12`. */
export const uiMigrationName = 'ui-1.12'

/** Prefijo por defecto de los componentes de `@meekojs/ui` (`ui.prefix` del módulo). */
const componentPrefix = 'UI'
const uiModule = /^@meekojs\/ui(?:\/|$)/
const skippedDirectories = new Set(['node_modules', 'dist'])
const scriptExtensions = ['.ts', '.mts'] as const

const buttonComponents = new Set(['Button', 'Link', 'IconButton', 'CopyButton'])
const cardComponents = new Set(['Card', 'LinkCard'])
/** Componentes cuyo `tone` pasa a `color`. */
const toneComponents = new Set([...buttonComponents, 'Badge', 'Alert', 'Toast', 'Sparkline'])
/** Componentes cuyo `appearance` se reparte en props sueltas. */
const appearanceComponents = new Set(['Button', 'Card', 'Input', 'Badge'])
/** Valores de `variant` que pasan a `layout`, por componente. */
const layoutVariants: Readonly<Record<string, ReadonlySet<string>>> = {
	Empty: new Set(['inline', 'panel']),
	NavigationTabs: new Set(['underline', 'segmented']),
	RadioGroup: new Set(['default', 'segmented']),
	TableOfContents: new Set(['aside', 'collapsible']),
}
/** `shape` de cada componente: el `radius` equivalente, o `undefined` si es el valor por defecto. */
const shapeRadius: Readonly<Record<string, Readonly<Record<string, string | undefined>>>> = {
	Avatar: { circle: 'full', rounded: 'md' },
	Button: { pill: 'full', rounded: undefined },
	CopyButton: { pill: 'full', rounded: undefined },
	IconButton: { pill: 'full', rounded: undefined },
	Link: { pill: 'full', rounded: undefined },
}
/** Exportaciones renombradas de `@meekojs/ui`. */
const renamedExports: Readonly<Record<string, string>> = {
	BadgeAppearance: 'BadgeThemeProps',
	badgeAppearance: 'badgeTheme',
	InputAppearance: 'InputThemeProps',
	inputAppearance: 'inputTheme',
	UISparklineTone: 'UISparklineColor',
	UITableOfContentsVariant: 'UITableOfContentsLayout',
	UITone: 'UIMessageColor',
}
/** Exportaciones retiradas sin un sustituto directo. */
const removedExports: Readonly<Record<string, string>> = {
	ButtonAppearance: 'usa las props variant, color, size y radius, o ButtonThemeProps',
	buttonAppearance: 'usa buttonTheme',
	CardAppearance: 'usa las props variant, color, radius y elevation, o CardThemeProps',
	cardAppearance: 'usa cardTheme',
	UIActionShape: 'usa UIButtonRadius',
	UIActionSize: 'usa UIButtonSize',
	UIActionVariant: 'usa UIButtonVariant',
}
/** Propiedades de objetos (ítems de menú, toasts, `confirm`) que pasan de `tone` a `color`. */
const toneProperties: Readonly<Record<string, string>> = { badgeTone: 'badgeColor', tone: 'color' }

/** `tone="accent"` es `color="primary"`; el resto de valores se conserva. */
function toneColor(value: string): string {
	return value === 'accent' ? 'primary' : value
}

interface Edit {
	readonly start: number
	readonly end: number
	readonly text: string
}

/** Recoge las ediciones y los avisos de un archivo y los aplica de una vez. */
class Migration {
	readonly #edits: Edit[] = []
	readonly #changes: UiMigrationChange[] = []
	readonly #manual: UiMigrationIssue[] = []

	constructor(readonly source: string) {}

	line(offset: number): number {
		return locate(this.source, offset).line
	}

	edit(start: number, end: number, text: string, description: string): void {
		this.#edits.push({ start, end, text })
		this.#changes.push({ line: this.line(start), description })
	}

	manual(offset: number, message: string): void {
		this.#manual.push({ line: this.line(offset), message })
	}

	result(): UiMigrationResult {
		// From the end, so each edit keeps the offsets of the ones before it.
		const edits = [...this.#edits].sort((a, b) => b.start - a.start || b.end - a.end)
		let code = this.source
		let limit = Number.POSITIVE_INFINITY
		for (const edit of edits) {
			if (edit.end > limit) throw new Error(`Ediciones solapadas en el desplazamiento ${edit.start}`)
			code = code.slice(0, edit.start) + edit.text + code.slice(edit.end)
			limit = edit.start
		}
		const byLine = <T extends { line: number }>(items: T[]) => items.sort((a, b) => a.line - b.line)
		return { code, changes: byLine(this.#changes), manual: byLine(this.#manual) }
	}
}

/** Un atributo con su nombre tal como está escrito (parse5 lo pasa a minúsculas) y los límites de su valor. */
interface Attribute {
	readonly name: string
	readonly start: number
	readonly end: number
	readonly value: string
	/** Valor fijo: ni `bind:` ni interpolaciones `{…}`. */
	readonly fixed: boolean
	readonly valueStart: number
	readonly valueEnd: number
	readonly quote: string
	/** Espacio entre el atributo y lo anterior, para escribir uno nuevo con el mismo formato. */
	readonly separator: string
	readonly separatorStart: number
}

function readAttribute(source: string, attribute: TemplateAttribute): Attribute {
	const raw = source.slice(attribute.start, attribute.end)
	const name = /^[^\s=]+/.exec(raw)?.[0] ?? attribute.name
	const valueStart = attributeValueStart(source, attribute) ?? attribute.end
	const opening = source[valueStart - 1]
	const quote = opening === '"' || opening === "'" ? opening : ''
	const valueEnd = quote && source[attribute.end - 1] === quote ? attribute.end - 1 : attribute.end
	let separatorStart = attribute.start
	while (separatorStart > 0 && /\s/.test(source[separatorStart - 1]!)) separatorStart--
	return {
		name,
		start: attribute.start,
		end: attribute.end,
		value: attribute.value,
		fixed: !name.includes(':') && !attribute.value.includes('{'),
		valueStart,
		valueEnd,
		quote,
		separator: source.slice(separatorStart, attribute.start) || ' ',
		separatorStart,
	}
}

/** Las ediciones de una etiqueta de componente de UI. */
class ElementMigration {
	readonly attributes: readonly Attribute[]

	constructor(
		readonly migration: Migration,
		readonly tag: string,
		readonly component: string,
		node: TemplateNode,
	) {
		this.attributes = (node.attrs ?? []).map((attribute) => readAttribute(migration.source, attribute))
	}

	/** El atributo `name`, fijo o con `bind:`. */
	find(name: string): Attribute | undefined {
		return this.attributes.find((attribute) => attribute.name === name || attribute.name === `bind:${name}`)
	}

	has(name: string): boolean {
		return this.find(name) !== undefined
	}

	text(attribute: Attribute): string {
		return this.migration.source.slice(attribute.start, attribute.end)
	}

	replace(attribute: Attribute, text: string): void {
		this.migration.edit(attribute.start, attribute.end, text, `${this.tag}: ${this.text(attribute)} → ${text}`)
	}

	/** Cambia el valor y conserva las comillas. */
	setValue(attribute: Attribute, value: string): void {
		const text = `${attribute.name}=${attribute.quote || '"'}${value}${attribute.quote || '"'}`
		this.migration.edit(attribute.valueStart, attribute.valueEnd, value, `${this.tag}: ${this.text(attribute)} → ${text}`)
	}

	rename(attribute: Attribute, name: string): void {
		const text = name + this.text(attribute).slice(attribute.name.length)
		this.migration.edit(attribute.start, attribute.start + attribute.name.length, name, `${this.tag}: ${this.text(attribute)} → ${text}`)
	}

	remove(attribute: Attribute): void {
		this.migration.edit(attribute.separatorStart, attribute.end, '', `${this.tag}: quita ${this.text(attribute)}`)
	}

	/** Añade un atributo tras `after`, separado como él de lo anterior. */
	insertAfter(after: Attribute, text: string): void {
		this.migration.edit(after.end, after.end, after.separator + text, `${this.tag}: añade ${text}`)
	}

	manual(attribute: Attribute, message: string): void {
		this.migration.manual(attribute.start, `${this.tag} ${attribute.name}: ${message}`)
	}
}

/** Parsea el texto de una expresión de plantilla con TypeScript; `undefined` si no es una expresión válida. */
function parseExpression(text: string): { file: ts.SourceFile; expression: ts.Expression } | undefined {
	const file = ts.createSourceFile('expression.ts', `(${text})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const statement = file.statements[0]
	if (file.statements.length !== 1 || !statement || !ts.isExpressionStatement(statement) || !ts.isParenthesizedExpression(statement.expression)) return undefined
	if ((file as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics?.length) return undefined
	return { file, expression: statement.expression.expression }
}

/** Recorre los nodos de una expresión o de un script. */
function visit(node: ts.Node, callback: (node: ts.Node) => void): void {
	callback(node)
	node.forEachChild((child) => visit(child, callback))
}

/** La clave y el valor de una propiedad `clave: valor` o `clave` de un objeto literal, si la clave es fija. */
function plainProperty(property: ts.ObjectLiteralElementLike): { key: string; value: ts.Expression } | undefined {
	if (ts.isShorthandPropertyAssignment(property)) return { key: property.name.text, value: property.name }
	if (ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) return { key: property.name.text, value: property.initializer }
	return undefined
}

/** Avisa de las propiedades `tone` y `badgeTone` de los objetos de una expresión o de un script. */
function reportToneProperties(migration: Migration, root: ts.Node, file: ts.SourceFile, offset: number, prefix = ''): void {
	visit(root, (node) => {
		if (!ts.isObjectLiteralExpression(node)) return
		for (const property of node.properties) {
			const key = plainProperty(property)?.key
			if (key === undefined || !Object.hasOwn(toneProperties, key)) continue
			migration.manual(offset + property.getStart(file), `${prefix}la propiedad ${key} pasa a ${toneProperties[key]} en los ítems de UIMenu y UINavigationTabs, useToast().add() y useModal().confirm() ('accent' es 'primary'); si el objeto no es de UI, ignóralo`)
		}
	})
}

/** `bind:appearance="{ variant, color: 'neutral' }"`: cada clave como prop suelta. */
function migrateAppearance(element: ElementMigration, attribute: Attribute): void {
	const source = element.migration.source
	const raw = source.slice(attribute.valueStart, attribute.valueEnd)
	const parsed = attribute.name === 'bind:appearance' && !raw.includes('&') ? parseExpression(raw) : undefined
	if (!parsed || !ts.isObjectLiteralExpression(parsed.expression)) {
		element.manual(attribute, 'appearance desaparece; pasa cada clave (variant, color, size, radius…) a su prop')
		return
	}
	const quote = attribute.quote || '"'
	const props: string[] = []
	for (const property of parsed.expression.properties) {
		const plain = plainProperty(property)
		if (!plain) {
			element.manual(attribute, 'appearance con claves calculadas o propagadas; pasa cada clave a su prop')
			return
		}
		const { key, value } = plain
		const problem = key === 'class' ? 'appearance lleva class; únela a la clase de la etiqueta y pasa el resto a sus props' : element.has(key) || (key === 'color' && element.has('tone')) ? `appearance repite ${key}, que ya está en la etiqueta; decide cuál se queda` : undefined
		if (problem !== undefined) {
			element.manual(attribute, problem)
			return
		}
		const fixed = ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value) ? value.text : undefined
		// The source text of the value, without the parenthesis parseExpression() wrapped it in.
		const expression = raw.slice(value.getStart(parsed.file) - 1, value.end - 1)
		props.push(fixed !== undefined && !/["'{&]/.test(fixed) ? `${key}=${quote}${fixed}${quote}` : `bind:${key}=${quote}${expression}${quote}`)
	}
	if (props.length === 0) element.remove(attribute)
	else element.replace(attribute, props.join(attribute.separator))
}

/** `bind:tone` pasa a `bind:color`, con `'accent'` como `'primary'` en sus literales. */
function migrateDynamicTone(element: ElementMigration, attribute: Attribute): void {
	const migration = element.migration
	const raw = migration.source.slice(attribute.valueStart, attribute.valueEnd)
	element.rename(attribute, 'bind:color')
	const parsed = raw.includes('&') ? undefined : parseExpression(raw)
	if (!parsed) {
		if (raw.includes('accent')) element.manual(attribute, "revisa el valor: 'accent' es ahora 'primary'")
		return
	}
	visit(parsed.expression, (node) => {
		if (!(ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) || node.text !== 'accent') return
		// parseExpression() wraps the text in a parenthesis, which offsets as much as the literal's opening quote.
		const start = attribute.valueStart + node.getStart(parsed.file)
		migration.edit(start, start + 'accent'.length, 'primary', `${element.tag}: 'accent' → 'primary' en bind:color`)
	})
}

function migrateTone(element: ElementMigration): void {
	const tone = element.find('tone')
	if (!tone) return
	if (element.attributes.some((attribute) => attribute.name === 'color' || attribute.name === 'bind:color')) {
		element.manual(tone, 'tone pasa a color, pero la etiqueta ya tiene color; decide cuál se queda')
		return
	}
	if (tone.name === 'bind:tone') {
		migrateDynamicTone(element, tone)
		return
	}
	if (!tone.fixed) {
		element.manual(tone, "tone pasa a color con el mismo valor ('accent' es 'primary')")
		return
	}
	const color = toneColor(tone.value)
	element.replace(tone, `color=${tone.quote || '"'}${color}${tone.quote || '"'}`)
}

function migrateShape(element: ElementMigration): void {
	const shape = element.find('shape')
	const radii = shapeRadius[element.component]
	if (!shape || !radii) return
	if (!shape.fixed || !Object.hasOwn(radii, shape.value) || element.has('radius')) {
		element.manual(
			shape,
			`shape pasa a radius (${Object.entries(radii)
				.map(([from, to]) => `${from} → ${to ?? 'sin radius'}`)
				.join(', ')})`,
		)
		return
	}
	const radius = radii[shape.value]
	if (radius === undefined) element.remove(shape)
	else element.replace(shape, `radius=${shape.quote || '"'}${radius}${shape.quote || '"'}`)
}

/** `UIButton` y sus parientes: `variant` es el tratamiento y el color por defecto pasa a `primary`. */
function migrateButtonVariant(element: ElementMigration): void {
	const variant = element.find('variant')
	if (!variant) return
	if (!variant.fixed) {
		element.manual(variant, "los valores cambian: 'primary' es 'solid', 'secondary' es 'surface' con color=\"neutral\", y 'outline' y 'ghost' necesitan color=\"neutral\" para verse como antes")
		return
	}
	// `tone` becomes `color` in migrateTone(): the color is already given.
	const colored = element.has('color') || element.has('tone')
	const quote = variant.quote || '"'
	if (variant.value === 'primary') element.setValue(variant, 'solid')
	else if (variant.value === 'secondary') element.setValue(variant, 'surface')
	else if (variant.value !== 'outline' && variant.value !== 'ghost') return
	if (variant.value !== 'primary' && !colored) element.insertAfter(variant, `color=${quote}neutral${quote}`)
}

/** `UICard` y `UILinkCard`: el aspecto por defecto es `surface`, y `elevated` pasa a `elevation`. */
function migrateCardVariant(element: ElementMigration): void {
	const variant = element.find('variant')
	if (!variant) return
	if (!variant.fixed) {
		element.manual(variant, "los valores cambian: 'outline' es ahora sin variant, 'elevated' es elevation=\"md\" y 'solid' necesita color=\"primary\"")
		return
	}
	const quote = variant.quote || '"'
	if (variant.value === 'outline') element.remove(variant)
	else if (variant.value === 'elevated') {
		if (element.has('elevation')) element.remove(variant)
		else element.replace(variant, `elevation=${quote}md${quote}`)
	} else if (variant.value === 'solid' && !element.has('color')) element.insertAfter(variant, `color=${quote}primary${quote}`)
}

/** `UIEmpty`, `UIRadioGroup`, `UINavigationTabs` y `UITableOfContents`: la disposición es `layout`. */
function migrateLayout(element: ElementMigration, values: ReadonlySet<string>): void {
	const variant = element.find('variant')
	if (!variant) return
	if (!variant.fixed) element.manual(variant, `la disposición (${[...values].join(', ')}) pasa de variant a layout`)
	else if (values.has(variant.value) && !element.has('layout')) element.rename(variant, 'layout')
}

function migrateElement(migration: Migration, node: TemplateNode): void {
	const tag = node.componentName
	const component = tag?.startsWith(componentPrefix) ? tag.slice(componentPrefix.length) : undefined
	if (!tag || !component) return
	const element = new ElementMigration(migration, tag, component, node)
	if (toneComponents.has(component)) migrateTone(element)
	migrateShape(element)
	if (buttonComponents.has(component)) migrateButtonVariant(element)
	if (cardComponents.has(component)) migrateCardVariant(element)
	const layouts = layoutVariants[component]
	if (layouts) migrateLayout(element, layouts)
	const appearance = element.find('appearance')
	if (appearance && appearanceComponents.has(component)) migrateAppearance(element, appearance)
	const size = element.find('size')
	if (component === 'Input' && size?.fixed && /^\d+$/.test(size.value)) element.manual(size, 'size es ahora el tamaño del control (xs…xl); da el ancho con una clase (class="max-w-[20ch]")')
}

/** Avisa de `tone` en los objetos de las expresiones de cualquier etiqueta (`bind:items`, `on:click`). */
function reportExpressionTones(migration: Migration, node: TemplateNode): void {
	for (const attribute of node.attrs ?? []) {
		const read = readAttribute(migration.source, attribute)
		if (!read.name.startsWith('bind:') && !read.name.startsWith('on:')) continue
		const raw = migration.source.slice(read.valueStart, read.valueEnd)
		if (!/tone/i.test(raw)) continue
		const parsed = parseExpression(raw)
		// The parenthesis of parseExpression() shifts one character.
		if (parsed) reportToneProperties(migration, parsed.expression, parsed.file, read.valueStart - 1, `${node.componentName ?? node.tagName} ${read.name}: `)
	}
}

function migrateTemplate(migration: Migration, root: TemplateNode): void {
	// A conditional chain keeps its branches in the tree and also links them: visit each tag once.
	const seen = new Set<TemplateNode>()
	const walk = (node: TemplateNode): void => {
		if (seen.has(node)) return
		seen.add(node)
		if (node.tagName !== undefined) {
			migrateElement(migration, node)
			reportExpressionTones(migration, node)
		}
		for (const child of node.childNodes ?? []) walk(child)
		for (const child of node.content?.childNodes ?? []) walk(child)
		if (node.conditionalElse) walk(node.conditionalElse)
	}
	walk(root)
}

/**
 * Renombra en un script las exportaciones de `@meekojs/ui` que cambiaron de nombre, con sus usos,
 * y avisa de las retiradas y de las propiedades `tone`. `offset` es el desplazamiento del script en el archivo.
 */
function migrateScript(migration: Migration, code: string, offset: number, reportTones: boolean): void {
	if (!code.trim()) return
	const file = ts.createSourceFile('script.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const renames = new Map<string, string>()
	let importsUi = false
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue
		if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier) || !uiModule.test(statement.moduleSpecifier.text)) continue
		importsUi = true
		const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : statement.exportClause
		if (!bindings || (!ts.isNamedImports(bindings) && !ts.isNamedExports(bindings))) continue
		const names = new Set(bindings.elements.map((element) => (element.propertyName ?? element.name).text))
		for (const element of bindings.elements) {
			const imported = element.propertyName ?? element.name
			const name = imported.text
			const start = offset + imported.getStart(file)
			if (Object.hasOwn(removedExports, name)) {
				migration.manual(start, `${name} ya no existe en @meekojs/ui: ${removedExports[name]}`)
				continue
			}
			const renamed = renamedExports[name]
			if (renamed === undefined) continue
			if (names.has(renamed)) {
				migration.manual(start, `${name} pasa a ${renamed}, que ya se importa; quita ${name} y usa ${renamed}`)
				continue
			}
			migration.edit(start, start + name.length, renamed, `import: ${name} → ${renamed}`)
			// Without an alias, the local name changes too.
			if (!element.propertyName && ts.isImportSpecifier(element)) renames.set(name, renamed)
		}
	}
	if (renames.size > 0) {
		visit(file, (node) => {
			if (!ts.isIdentifier(node) || !renames.has(node.text)) return
			const parent = node.parent
			const declaration = ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)
			const member = (ts.isPropertyAccessExpression(parent) && parent.name === node) || (ts.isQualifiedName(parent) && parent.right === node) || ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)) && parent.name === node)
			if (declaration || member) return
			const start = offset + node.getStart(file)
			migration.edit(start, start + node.text.length, renames.get(node.text)!, `${node.text} → ${renames.get(node.text)}`)
		})
	}
	if (reportTones || importsUi) reportToneProperties(migration, file, file, offset)
}

/**
 * Migra el texto de un `.meeko` o de un `.ts` al aspecto de UI de la 1.12: `tone` pasa a `color`
 * (`accent` a `primary`), los `variant` de botones y cards a sus tratamientos nuevos, `shape` a
 * `radius`, la disposición de `UIEmpty`, `UIRadioGroup`, `UINavigationTabs` y `UITableOfContents` a
 * `layout`, `bind:appearance` a sus props sueltas y los tipos renombrados de `@meekojs/ui`. Las
 * plantillas se recorren con el parser del compilador; sólo cambian los atributos afectados, y el
 * resto del texto se conserva byte a byte. Lo que depende de un valor en tiempo de ejecución (un
 * `bind:variant`, por ejemplo) queda en `manual` con su línea. Volver a ejecutarla no cambia nada:
 * sólo la primera vez, al subir a la 1.12, porque en código ya migrado `variant="outline"` sin
 * `color` en un botón o una card es intencionado.
 *
 * @throws MeekoCompileError si un `.meeko` no se puede analizar.
 */
export function migrateUiSource(source: string, filename: string): UiMigrationResult {
	const migration = new Migration(source)
	if (!filename.endsWith('.meeko')) {
		migrateScript(migration, source, 0, false)
		return migration.result()
	}
	const document = parseSfc(source, filename)
	for (const section of [document.script, document.server]) {
		if (section && !section.implicit) migrateScript(migration, section.content, section.contentStart, true)
	}
	migrateTemplate(migration, parseTemplate(source, document.template, filename))
	return migration.result()
}

function isMigratable(name: string): boolean {
	return name.endsWith('.meeko') || (scriptExtensions.some((extension) => name.endsWith(extension)) && !/\.d\.m?ts$/.test(name))
}

/** Los `.meeko` y `.ts` del proyecto, sin `node_modules`, `dist` ni carpetas ocultas (`.meeko/`, `.git/`). */
async function collectFiles(directory: string, files: string[] = []): Promise<string[]> {
	const entries: Dirent[] = await readdir(directory, { withFileTypes: true })
	for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
		const path = join(directory, entry.name)
		if (entry.isDirectory()) {
			if (!entry.name.startsWith('.') && !skippedDirectories.has(entry.name)) await collectFiles(path, files)
		} else if (entry.isFile() && isMigratable(entry.name)) files.push(path)
	}
	return files
}

/**
 * Ejecuta {@link migrateUiSource} sobre los `.meeko` y `.ts` de `root` y escribe los que cambian,
 * salvo con `dryRun`. Un archivo que no se puede analizar se informa y no se toca.
 */
export async function migrateUiProject(root: string, options: { readonly dryRun?: boolean } = {}): Promise<UiMigrationReport> {
	const dryRun = options.dryRun ?? false
	const files: UiMigrationFileReport[] = []
	for (const file of await collectFiles(root)) {
		const path = relative(root, file).split(sep).join('/')
		const source = await readFile(file, 'utf8')
		let result: UiMigrationResult
		try {
			result = migrateUiSource(source, file)
		} catch (error) {
			if (!(error instanceof MeekoCompileError)) throw error
			files.push({ path, changes: [], manual: [], error: error.message })
			continue
		}
		if (result.changes.length === 0 && result.manual.length === 0) continue
		if (!dryRun && result.code !== source) await writeFile(file, result.code, 'utf8')
		files.push({ path, changes: result.changes, manual: result.manual })
	}
	return { root, dryRun, files }
}

/** Texto del informe de la CLI: cambios por archivo, lo que hay que revisar a mano (`ruta:línea`) y un total. */
export function formatUiMigrationReport(report: UiMigrationReport): string {
	const lines: string[] = []
	let changed = 0
	let changes = 0
	for (const file of report.files) {
		if (file.changes.length === 0) continue
		changed++
		changes += file.changes.length
		lines.push(`${file.path}: ${file.changes.length} ${file.changes.length === 1 ? 'cambio' : 'cambios'}`)
		for (const change of file.changes) lines.push(`  ${change.line}: ${change.description}`)
	}
	const manual = report.files.flatMap((file) => file.manual.map((issue) => `${file.path}:${issue.line}: ${issue.message}`))
	const errors = report.files.filter((file) => file.error !== undefined).map((file) => `${file.path}: ${file.error}`)
	if (manual.length > 0) lines.push('', 'Revisar a mano:', ...manual.map((line) => `  ${line}`))
	if (errors.length > 0) lines.push('', 'No se pudieron analizar (sin cambios):', ...errors.map((line) => `  ${line}`))
	const files = changed === 1 ? `1 archivo ${report.dryRun ? 'se migraría' : 'migrado'}` : `${changed} archivos ${report.dryRun ? 'se migrarían' : 'migrados'}`
	lines.push('', `${files} (${changes} ${changes === 1 ? 'cambio' : 'cambios'}); ${manual.length} ${manual.length === 1 ? 'punto' : 'puntos'} para revisar a mano.${report.dryRun ? ' --dry-run: no se escribió nada.' : ''}`)
	return `${lines.join('\n').replace(/^\n/, '')}\n`
}
