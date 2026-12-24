import ts from '@typescript/typescript6'

import type { ProgramFile } from './component-uses'
import type { MeekoProject } from './project'

import { emitPropName } from '../app/runtime/emits'
import { modelEventName, modelPropName } from '../shared/model-names'
import { programFiles } from './component-uses'
import { t } from './l10n'
import { pathIn, sourceRange } from './locations'

// Los nombres que el script y la plantilla comparten y TypeScript no relaciona del todo: `ref:`, los
// snippets, los eventos y los modelos. Un padre los escribe en la etiqueta y el hijo, en sus macros.

/** Una posición del programa de TypeScript. */
interface ProgramPoint {
	readonly fileName: string
	readonly offset: number
}

/** Un nombre que comparten el script y la plantilla, en todo el proyecto. */
export interface TemplateName {
	readonly kind: 'ref' | 'snippet' | 'event' | 'model'
	readonly name: string
	/** Las propiedades de TypeScript que lo declaran: sus usos los encuentra el servicio de lenguaje. */
	readonly starts: readonly ProgramPoint[]
	/** Lo identifica en cualquier proyecto que lo comparta. */
	readonly keys: ReadonlySet<string>
	/** Los componentes que lo declaran, también con un tipo que toman de otro. */
	readonly owners: readonly string[]
	/** Por qué no se puede renombrar, si se sabe ya. */
	readonly problem?: string
}

/** Un sitio que TypeScript no da: la clave de una etiqueta o un texto. */
export interface NamePlace {
	readonly filename: string
	readonly start: number
	readonly end: number
	/** `Save` de `bind:onSave`: el nombre va con mayúscula. */
	readonly capital: boolean
	/** Si es donde se declara: el texto de `defineModel("open")`. */
	readonly declaration: boolean
}

/** Los tipos de los canales de un componente, los de su módulo virtual. */
interface Channels {
	readonly filename: string
	/** Llamada a `defineModel` de cada modelo; el que no tiene nombre es `default`. */
	readonly models: ReadonlySet<string>
	readonly types: Readonly<Record<'events' | 'snippets' | 'signals' | 'props' | 'ownProps', ts.Type | undefined>>
}

const macroCopies = { defineProps: '__MeekoDeclaredProps', defineEmits: '__MeekoEmits', defineSnippets: 'ComponentSnippets' } as const
const channelAliases = { events: '__MeekoEmits', snippets: 'ComponentSnippets', signals: 'ComponentModels', props: '__MeekoComponentProps', ownProps: '__MeekoPropsOnly' } as const
const channelMacro = /\bdefine(?:Emits|Snippets|Model)\b/

function find<T>(node: ts.Node, match: (node: ts.Node) => T | undefined): T | undefined {
	return match(node) ?? ts.forEachChild(node, (child) => find(child, match))
}

const typeAlias = (file: ts.SourceFile, name: string): ts.TypeAliasDeclaration | undefined => file.statements.find((statement): statement is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(statement) && statement.name.text === name)

const isCallTo = (node: ts.Node, name: string): node is ts.CallExpression => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name

/** El tipo de cada macro donde se escribe y su copia, con el mismo texto. */
const copiedTypes = new WeakMap<ts.SourceFile, readonly (readonly [ts.TypeNode, ts.TypeNode])[]>()

function copiesIn(file: ts.SourceFile): readonly (readonly [ts.TypeNode, ts.TypeNode])[] {
	let copies = copiedTypes.get(file)
	if (!copies) {
		copies = Object.entries(macroCopies).flatMap(([macro, alias]) => {
			const written = find(file, (node) => (isCallTo(node, macro) ? node.typeArguments?.[0] : undefined))
			const target = written && typeAlias(file, alias)
			const copy = target && find(target.type, (node) => (ts.isTypeNode(node) && node.kind === written.kind && node.getText(file) === written.getText(file) ? node : undefined))
			return copy ? [[written, copy] as const] : []
		})
		copiedTypes.set(file, copies)
	}
	return copies
}

/**
 * El otro lado de un nombre cuyo tipo se escribe dentro de una macro, como `defineProps<{ … }>()`: el
 * módulo virtual lleva una copia de ese tipo, que es la que leen las etiquetas de otros componentes, y
 * TypeScript no relaciona las dos.
 */
export function copiedOffset(file: ts.SourceFile, start: number): number | undefined {
	for (const copies of copiesIn(file)) {
		const side = copies.findIndex((type) => start >= type.getStart(file) && start < type.getEnd())
		if (side >= 0) return start - copies[side]!.getStart(file) + copies[1 - side]!.getStart(file)
	}
	return undefined
}

/** El nombre de una declaración que no depende de cuál de sus copias es. */
function declarationKey(project: MeekoProject, declaration: ts.Declaration): string {
	const name = ts.getNameOfDeclaration(declaration) ?? declaration
	const file = name.getSourceFile()
	const virtual = project.virtualEntry(file.fileName)
	const start = name.getStart(file)
	if (!virtual) return `${file.fileName}:${start - project.autoImportOffset(file.fileName)}`
	const written = (offset: number | undefined): number | undefined => (offset === undefined ? undefined : sourceRange(virtual, offset, name.getEnd() - start)?.[0])
	const source = written(start) ?? written(copiedOffset(file, start))
	return `${virtual.filename}${source === undefined ? `#${memberText(name) ?? ''}` : `:${source}`}`
}

function memberText(node: ts.Node): string | undefined {
	return ts.isIdentifier(node) || ts.isStringLiteralLike(node) ? node.text : undefined
}

/** Los canales de los componentes de un programa, leídos una vez por petición. */
class ChannelReader {
	readonly checker: ts.TypeChecker | undefined
	private readonly program: ts.Program | undefined
	private readonly found = new Map<string, Channels | undefined>()

	constructor(readonly project: MeekoProject) {
		this.program = project.service.getProgram()
		this.checker = this.program?.getTypeChecker()
	}

	/** Los de un componente, por su módulo virtual. */
	of(virtualFilename: string): Channels | undefined {
		if (!this.found.has(virtualFilename)) this.found.set(virtualFilename, this.read(virtualFilename))
		return this.found.get(virtualFilename)
	}

	/** Los de los componentes que declaran alguno. */
	declared(): Channels[] {
		return this.project.componentSources().flatMap(({ filename, source }) => {
			const virtual = channelMacro.test(source) ? this.project.component(filename) : undefined
			return (virtual && this.of(virtual.virtualFilename)) ?? []
		})
	}

	keys(symbol: ts.Symbol | undefined): string[] {
		return (symbol?.declarations ?? []).map((declaration) => declarationKey(this.project, declaration))
	}

	private read(virtualFilename: string): Channels | undefined {
		const virtual = this.project.virtualEntry(virtualFilename)
		const file = this.program?.getSourceFile(virtualFilename)
		if (!virtual || !file) return undefined
		const models = new Set<string>()
		if (virtual.source.includes('defineModel')) {
			for (const statement of file.statements) {
				if (!ts.isVariableStatement(statement)) continue
				for (const { initializer } of statement.declarationList.declarations) {
					if (initializer && isCallTo(initializer, 'defineModel')) models.add((initializer.arguments[0] && memberText(initializer.arguments[0])) ?? 'default')
				}
			}
		}
		const type = (name: string): ts.Type | undefined => {
			const alias = typeAlias(file, name)
			return alias && this.checker?.getTypeAtLocation(alias.name)
		}
		return { filename: virtual.filename, models, types: { events: type(channelAliases.events), snippets: type(channelAliases.snippets), signals: type(channelAliases.signals), props: type(channelAliases.props), ownProps: type(channelAliases.ownProps) } }
	}
}

/** Una clave de la comprobación de una etiqueta: `onSave`, de `on:save`, en `__meeko_tag(Card)({ onSave: … }, …)`. */
interface TagKey {
	readonly call: ts.CallExpression
	/** Argumento: 0, props; 1, eventos; 2, modelos; 3, snippets. */
	readonly channel: number
	readonly text: string
	/** Inicio del nombre, sin comillas. */
	readonly start: number
}

function tagKeyOf(node: ts.Node): TagKey | undefined {
	const property = node.parent
	if (!property || !ts.isPropertyAssignment(property) || property.name !== node) return undefined
	const text = memberText(node)
	const call = property.parent.parent
	if (text === undefined || !ts.isCallExpression(call) || !isCallTo(call.expression, '__meeko_tag')) return undefined
	return { call, channel: call.arguments.indexOf(property.parent), text, start: node.getStart() + (ts.isIdentifier(node) ? 0 : 1) }
}

/** Los componentes del proyecto que puede ser una etiqueta. */
interface TagChildren {
	readonly children: readonly Channels[]
	/** Si alguno es de un paquete. */
	readonly external: boolean
	/** Si alguno sólo se conoce al ejecutar la página: `<component is>` con un valor `Component`. */
	readonly unknown: boolean
}

function tagChildren(reader: ChannelReader, { call }: TagKey): TagChildren {
	const { checker, project } = reader
	let value = (call.expression as ts.CallExpression).arguments[0]!
	while (ts.isParenthesizedExpression(value) || isCallTo(value, '__meeko_component_part')) value = ts.isParenthesizedExpression(value) ? value.expression : value.arguments[0]!
	const type = checker!.getTypeAtLocation(value)
	const children: Channels[] = []
	let external = false
	let unknown = false
	for (const item of type.isUnion() ? type.types : [type]) {
		if (item.flags & ts.TypeFlags.StringLike) continue
		const file = item.getProperty('__meekoTag')?.declarations?.[0]?.getSourceFile().fileName
		const child = file === undefined ? undefined : reader.of(file)
		if (child) children.push(child)
		else if (file !== undefined || writtenTagFile(project, value) !== undefined) external = true
		else unknown = true
	}
	return { children, external, unknown }
}

/** El `.meeko` de una etiqueta cuyo módulo no tiene tipos: el de un paquete sin declaraciones. */
function writtenTagFile(project: MeekoProject, value: ts.Node): string | undefined {
	const component = project.virtualEntry(value.getSourceFile().fileName)
	const start = component?.toSource(value.getStart())
	return component?.componentTags?.find((tag) => tag.start === start)?.file
}

/** Lo que nombra una clave de una etiqueta en uno de sus componentes. */
function tagMember({ types }: Channels, { channel, text }: Pick<TagKey, 'channel' | 'text'>): ts.Symbol | undefined {
	if (channel === 2) return types.signals?.getProperty(text)
	if (channel === 3) return types.snippets?.getProperty(text)
	return types.events?.getProperties().find((event) => emitPropName(event.name) === text) ?? types.props?.getProperty(text)
}

/** Los eventos de un `emit`, por el tipo que le da `defineEmits`. */
function emittedEvents(checker: ts.TypeChecker, emit: ts.Expression): ts.Type | undefined {
	const type = checker.getTypeAtLocation(emit)
	return type.aliasSymbol?.name === '__MeekoEmit' ? type.aliasTypeArguments?.[0] : undefined
}

/** Los eventos de la llamada que recibe un nombre: `emit("save")` o `emit.hasListener("save")`. */
function calledEvents(checker: ts.TypeChecker, { expression }: ts.CallExpression): ts.Type | undefined {
	return emittedEvents(checker, ts.isPropertyAccessExpression(expression) && expression.name.text === 'hasListener' ? expression.expression : expression)
}

/** Los valores que puede dar una expresión: las dos ramas de `ok ? "save" : "close"`. */
function results(node: ts.Expression): ts.Expression[] {
	if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return results(node.expression)
	if (ts.isConditionalExpression(node)) return [...results(node.whenTrue), ...results(node.whenFalse)]
	return [node]
}

/** La propiedad que nombra `"foot"` en `Omit<CardSnippets, "foot">`. */
function pickedMember(checker: ts.TypeChecker, node: ts.StringLiteralLike): ts.Symbol | undefined {
	let type: ts.Node = node.parent
	if (!ts.isLiteralTypeNode(type)) return undefined
	if (ts.isUnionTypeNode(type.parent)) type = type.parent
	const reference = type.parent
	if (!ts.isTypeReferenceNode(reference) || !/^(?:Omit|Pick)$/.test(reference.typeName.getText()) || reference.typeArguments?.[1] !== type) return undefined
	return checker.getTypeFromTypeNode(reference.typeArguments[0]!).getProperty(node.text)
}

/** La llamada a `emit` cuyo nombre de evento puede ser este texto. */
function emitCallOf(node: ts.Expression): ts.CallExpression | undefined {
	let value: ts.Node = node
	while (ts.isParenthesizedExpression(value.parent) || ts.isAsExpression(value.parent) || ts.isSatisfiesExpression(value.parent) || (ts.isConditionalExpression(value.parent) && value.parent.condition !== value)) value = value.parent
	return ts.isCallExpression(value.parent) && value.parent.arguments[0] === value ? value.parent : undefined
}

function nameNodeAt(project: MeekoProject, { fileName, offset }: ProgramPoint): ts.Identifier | ts.StringLiteralLike | undefined {
	const file = project.service.getProgram()?.getSourceFile(fileName)
	const innermost = (node: ts.Node, at: number): ts.Node => ts.forEachChild(node, (child) => (child.getStart(file) <= at && at < child.getEnd() ? innermost(child, at) : undefined)) ?? node
	for (const at of file ? [offset, offset - 1] : []) {
		const node = innermost(file!, at)
		if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node
	}
	return undefined
}

/** El nombre de `ref:` de una posición: el texto de `useElementRef` o su entrada en el tipo de las refs. */
function refAt(node: ts.Node): string | undefined {
	const { parent } = node
	const read = ts.isStringLiteralLike(node) && isCallTo(parent, 'useElementRef') && parent.arguments[0] === node
	return read || (ts.isPropertySignature(parent) && parent.name === node && ts.isTypeAliasDeclaration(parent.parent.parent) && parent.parent.parent.name.text === '__MeekoRefs') ? memberText(node) : undefined
}

/** Lo que nombra una posición, antes de saber quién más lo declara. */
type Candidate = { readonly name: string; readonly keys: readonly string[] } | { readonly problem: string }

function candidateAt(reader: ChannelReader, node: ts.Identifier | ts.StringLiteralLike): Candidate | undefined {
	const { checker, project } = reader
	const { parent } = node
	const filename = project.virtualEntry(node.getSourceFile().fileName)?.filename
	if (filename !== undefined && isCallTo(parent, 'defineModel') && parent.arguments[0] === node) return { name: node.text, keys: [`${filename}#${modelPropName(node.text)}`] }
	const member = (symbol: ts.Symbol): Candidate => (symbol.declarations?.length ? { name: symbol.name, keys: reader.keys(symbol) } : { problem: t('Cannot rename {0}: its name comes from a type that computes it.', symbol.name) })
	if (ts.isStringLiteralLike(node)) {
		const call = emitCallOf(node)
		const event = (call && calledEvents(checker!, call)?.getProperty(node.text)) ?? pickedMember(checker!, node)
		if (event) return member(event)
	}
	const key = tagKeyOf(node)
	if (!key) {
		const symbol = checker!.getSymbolAtLocation(node)
		return symbol && symbol.flags & ts.SymbolFlags.Property && symbol.declarations?.length ? member(symbol) : undefined
	}
	const written = tagName(reader, key)
	const { children, external, unknown } = tagChildren(reader, key)
	const symbol = children.map((child) => tagMember(child, key)).find((item) => item !== undefined)
	if (symbol) return symbol.declarations?.length || key.channel === 3 || key.text.startsWith('on') ? member(symbol) : undefined
	// A static prop or `bind:name` is not of a channel: TypeScript renames it.
	if (key.channel < 2 && !key.text.startsWith('on')) return undefined
	if (external) return { problem: t('Cannot rename {0}: it is declared outside this project, in a package or in generated code.', written) }
	return { problem: unknown ? t('Cannot rename {0}: its component is only known at run time.', written) : t('Cannot rename {0}: its component does not declare it.', written) }
}

/** Una clave de una etiqueta como se escribe: `save` de `on:save`. */
function tagName({ project }: ChannelReader, { call, start, text }: TagKey): string {
	const component = project.virtualEntry(call.getSourceFile().fileName)
	const source = component?.toSource(start)
	return source !== undefined && component!.source.startsWith('on:', source) ? component!.source.slice(source + 3, source + 1 + text.length) : text
}

/** El nombre que comparten el script y la plantilla en una posición del programa, si lo hay. */
export function templateNameAt(project: MeekoProject, point: ProgramPoint): TemplateName | undefined {
	const node = nameNodeAt(project, point)
	if (!node) return undefined
	const component = project.virtualEntry(point.fileName)
	const ref = component && refAt(node)
	if (ref !== undefined) return { kind: 'ref', name: ref, starts: [], keys: new Set([`${component!.filename}#ref:${ref}`]), owners: [component!.filename] }
	const reader = new ChannelReader(project)
	const candidate = reader.checker && candidateAt(reader, node)
	if (!candidate) return undefined
	if ('problem' in candidate) return problemName(node.text, candidate.problem)
	const declared = declaredName(reader, candidate.keys)
	// `on:save` of a component that declares the prop `onSave` and not the event.
	const key = declared ? undefined : tagKeyOf(node)
	const event = key && tagName(reader, key)
	return event === undefined || event === key!.text ? declared : problemName(event, t('Cannot rename {0}: it is the prop {1} of its component. Rename it there.', event, key!.text))
}

/** Un nombre que no se puede renombrar, con su motivo. */
const problemName = (name: string, problem: string): TemplateName => ({ kind: 'event', name, starts: [], keys: new Set(), owners: [], problem })

/** El canal de unas declaraciones, con todos los componentes que las comparten. */
function declaredName(reader: ChannelReader, first: readonly string[]): TemplateName | undefined {
	const keys = new Set(first)
	const starts: ProgramPoint[] = []
	const owners = new Set<string>()
	let kind: TemplateName['kind'] | undefined
	let name = ''
	let outside = false
	const add = (channels: Channels, symbol: ts.Symbol | undefined): void => {
		owners.add(channels.filename)
		for (const key of reader.keys(symbol)) keys.add(key)
		for (const declaration of symbol?.declarations ?? []) {
			const node = ts.getNameOfDeclaration(declaration) ?? declaration
			const file = node.getSourceFile()
			const offset = node.getStart(file)
			if (starts.some((start) => start.fileName === file.fileName && start.offset === offset)) continue
			outside ||= !reader.project.virtualEntry(file.fileName) && !reader.project.owns(file.fileName)
			const copy = copiedOffset(file, offset)
			for (const at of copy === undefined ? [offset] : [offset, copy]) starts.push({ fileName: file.fileName, offset: at })
		}
	}
	const all = reader.declared()
	for (const channels of all) {
		const model = [...channels.models].find((item) => keys.has(`${channels.filename}#${modelPropName(item)}`) || keys.has(`${channels.filename}#${modelEventName(item)}`))
		if (model === undefined) continue
		kind = 'model'
		name = model
		// The event is not a start: its name is not the one of the model.
		for (const type of ['signals', 'props', 'ownProps'] as const) add(channels, channels.types[type]?.getProperty(type === 'signals' ? model : modelPropName(model)))
		keys.add(`${channels.filename}#${modelEventName(model)}`)
	}
	// A type may give the same member to several components, and each one may add declarations.
	for (let size = 0; size !== keys.size && kind !== 'model';) {
		size = keys.size
		for (const channels of all) {
			for (const [channel, of] of [
				['events', 'event'],
				['snippets', 'snippet'],
			] as const) {
				const symbol = channels.types[channel]?.getProperties().find((item) => reader.keys(item).some((key) => keys.has(key)))
				if (!symbol) continue
				kind = of
				name = symbol.name
				add(channels, symbol)
			}
		}
	}
	if (!kind) return undefined
	const problem = outside ? t('Cannot rename {0}: it is declared outside this project, in a package or in generated code.', name) : name !== 'default' || kind === 'event' ? undefined : kind === 'model' ? t('Cannot rename the model of `model`: it has no name. Write one, as in defineModel<T>("name").') : t('Cannot rename the snippet default: it is the content of the tag outside <snippet>.')
	return { kind, name, starts, keys, owners: [...owners], ...(problem === undefined ? {} : { problem }) }
}

/** Cada forma en que se escribe el nombre: el texto que lo contiene y dónde empieza en él. */
function writtenForms({ kind, name }: TemplateName): readonly { readonly text: string; readonly skip: number }[] {
	const event = modelEventName(name)
	return [{ text: name, skip: 0 }, ...(kind === 'model' ? [{ text: event, skip: event.length - name.length }] : [])]
}

/** Los textos que tiene un archivo que usa el nombre. */
export function writtenWords(target: TemplateName): string[] {
	const { kind, name } = target
	if (kind === 'ref' || kind === 'snippet') return [name]
	// `on:save` also listens to `Save`: both are the callback `onSave`.
	return [name, `${name.charAt(0).toLowerCase()}${name.slice(1)}`, emitPropName(writtenForms(target).at(-1)!.text)]
}

/**
 * Los sitios de un nombre que TypeScript no relaciona, y por qué no se conocen todos si es así: las
 * claves de las etiquetas, los textos de `emit`, `useElementRef` y `defineModel`, y los de `Omit` y `Pick`.
 *
 * @param only Sólo los de un archivo.
 */
export function templateNamePlaces(project: MeekoProject, target: TemplateName, only?: string): { readonly places: readonly NamePlace[]; readonly problem?: string } {
	const { kind, name, owners } = target
	const words = writtenWords(target)
	const files = programFiles(
		project,
		(source, filename) => (only === undefined || filename === only) && (kind === 'ref' ? filename === owners[0] : owners.includes(filename) || words.some((word) => source.includes(word))),
		(source) => kind !== 'ref' && words.some((word) => source.includes(word)),
	)
	const reader = new ChannelReader(project)
	const places = new Map<string, NamePlace>()
	let problem: string | undefined
	for (const entry of files) {
		if (!entry.inProgram) continue
		const reject = (message: string): void => void (problem ??= message)
		const add = (start: number, length: number, extra: Partial<NamePlace> = {}): void => {
			const range = entry.toSource(start, start + length)
			if (range) places.set(`${entry.filename}:${range[0]}`, { filename: entry.filename, start: range[0], end: range[1], capital: false, declaration: false, ...extra })
		}
		const relative = pathIn(reader, entry.filename)
		if (kind === 'ref') {
			for (const { name: ref, sourceStart, sourceEnd } of project.component(entry.filename)?.refNames ?? []) if (ref === name) places.set(`${entry.filename}:${sourceStart}`, { filename: entry.filename, start: sourceStart, end: sourceEnd, capital: false, declaration: true })
			eachNode(entry.file, (node) => {
				if (!isCallTo(node, 'useElementRef') || !entry.toSource(node.getStart(), node.getEnd())) return
				const [argument] = node.arguments
				if (argument && ts.isStringLiteralLike(argument)) {
					if (argument.text === name) add(argument.getStart() + 1, name.length)
				} else reject(t('Cannot rename {0}: {1} reads a ref whose name is not a literal text.', name, relative))
			})
			continue
		}
		scan(reader, entry, target, add, reject, relative)
	}
	return { places: [...places.values()], ...(problem === undefined ? {} : { problem }) }
}

function eachNode(root: ts.Node, action: (node: ts.Node) => void): void {
	const visit = (node: ts.Node): void => {
		action(node)
		ts.forEachChild(node, visit)
	}
	visit(root)
}

/** Los sitios de un archivo que nombran un snippet, un evento o un modelo. */
function scan(reader: ChannelReader, entry: ProgramFile, target: TemplateName, add: (start: number, length: number, extra?: Partial<NamePlace>) => void, reject: (message: string) => void, relative: string): void {
	const checker = reader.checker!
	const { kind, name, keys, owners } = target
	const forms = writtenForms(target)
	const event = kind === 'snippet' ? undefined : forms.at(-1)!
	const callback = event && emitPropName(event.text)
	const emits = new Set<string>()
	const names = (symbol: ts.Symbol | undefined): boolean => reader.keys(symbol).some((key) => keys.has(key))
	const written = (node: ts.Node): boolean => entry.toSource(node.getStart(entry.file), node.getEnd()) !== undefined

	const tagKey = (key: TagKey): void => {
		const { channel, text, start } = key
		if (!(channel < 2 && text === callback) && !(text === name && (kind === 'snippet' ? channel === 3 : kind === 'model' && (channel === 0 || channel === 2)))) return
		const source = entry.toSource(start, start + 2) ?? entry.toSource(start, start + text.length)
		if (!source) return
		const { children, unknown } = tagChildren(reader, key)
		const same = children.filter((child) => names(tagMember(child, key)))
		if (!same.length && !unknown) return
		if (unknown) return reject(t('Cannot rename {0}: {1} writes it on a component that is only known at run time.', name, relative))
		if (same.length < children.length) return reject(t('Cannot rename {0}: {1} writes it on a tag that may also be another component with that name.', name, relative))
		if (text !== callback) return add(start, name.length)
		// `on:save` maps `on` and `Save` apart; `bind:onSave`, the whole name.
		const directive = entry.source.startsWith('on:', source[0])
		add(start + 2 + event!.skip, name.length, { capital: !directive && event!.skip === 0 })
	}

	const emitCall = (call: ts.CallExpression): void => {
		const events = written(call) ? calledEvents(checker, call) : undefined
		const form = events && forms.find(({ text }) => names(events.getProperty(text)))
		if (!form || !call.arguments[0]) return
		for (const result of results(call.arguments[0])) {
			if (ts.isStringLiteralLike(result)) {
				if (result.text === form.text) add(result.getStart() + 1 + form.skip, name.length)
			} else {
				const type = checker.getTypeAtLocation(result)
				if ((type.isUnion() ? type.types : [type]).some((item) => !item.isStringLiteral() || item.value === form.text)) reject(t('Cannot rename {0}: {1} emits an event whose name is not a literal text.', name, relative))
			}
		}
	}

	eachNode(entry.file, (node) => {
		if (kind !== 'snippet' && ts.isVariableDeclaration(node) && node.initializer && isCallTo(node.initializer, 'defineEmits') && ts.isIdentifier(node.name)) emits.add(node.name.text)
		if (ts.isCallExpression(node)) {
			if (kind === 'model' && isCallTo(node, 'defineModel')) {
				const [literal] = node.arguments
				if (literal && ts.isStringLiteralLike(literal) && literal.text === name && owners.includes(entry.filename)) add(literal.getStart() + 1, name.length, { declaration: true })
			} else if (kind !== 'snippet') emitCall(node)
			return
		}
		if (!ts.isIdentifier(node) && !ts.isStringLiteralLike(node)) return
		if (ts.isStringLiteralLike(node)) {
			const form = forms.find(({ text }) => text === node.text)
			if (form && names(pickedMember(checker, node))) return add(node.getStart() + 1 + form.skip, name.length)
		}
		const key = tagKeyOf(node)
		if (key) return tagKey(key)
		if (node.text === callback && written(node) && computedMember(checker, node)) return reject(t('Cannot rename {0}: {1} writes its event as the property {2}. Change it there first.', name, relative, callback))
		if (emits.has(node.text) && ts.isIdentifier(node) && written(node) && escapes(node) && forms.some(({ text }) => names(emittedEvents(checker, node)?.getProperty(text)))) reject(t('Cannot rename {0}: {1} passes {2} as a value, and its calls elsewhere are not known.', name, relative, node.text))
	})
}

/** Si un `emit` sale de su componente: no es una llamada, `emit.hasListener()`, un tipo ni el nombre de otra cosa. */
function escapes(node: ts.Identifier): boolean {
	const { parent } = node
	if (ts.isCallExpression(parent)) return parent.expression !== node
	if (ts.isPropertyAccessExpression(parent)) return parent.expression === node && parent.name.text !== 'hasListener'
	return !ts.isTypeQueryNode(parent) && !((ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) && parent.name === node)
}

/** Si un nombre es el de una propiedad que da un tipo que la calcula, como `onSave` de los eventos de un componente. */
function computedMember(checker: ts.TypeChecker, node: ts.Identifier | ts.StringLiteralLike): boolean {
	const { parent } = node
	const property = (ts.isPropertyAssignment(parent) || ts.isShorthandPropertyAssignment(parent)) && parent.name === node ? checker.getContextualType(parent.parent)?.getProperty(node.text) : ts.isStringLiteralLike(node) ? (pickedMember(checker, node) ?? checker.getSymbolAtLocation(node)) : checker.getSymbolAtLocation(node)
	return property !== undefined && !property.declarations?.length
}

/** Por qué un nombre nuevo no vale: su forma o porque un componente que lo declara ya lo tiene. */
export function newNameProblem(project: MeekoProject, { kind, name, owners }: TemplateName, newName: string): string | undefined {
	const identifier = /^[A-Za-z_$][\w$]*$/
	// A name written without quotes stays so.
	const pattern = identifier.test(name) ? identifier : kind === 'event' ? /^(?:update:)?[A-Za-z_$][\w$]*$/ : /^[A-Za-z_$][\w$]*(?:-[\w$]+)*$/
	if (!pattern.test(newName) || (kind === 'model' && /^(?:default|modelValue)$/.test(newName))) return t('Cannot rename: {0} is not a valid name.', newName)
	if (newName === name) return undefined
	const taken = (filename: string): boolean => {
		const component = project.component(filename)
		if (!component) return false
		if (kind === 'ref') return component.refNames?.some((ref) => ref.name === newName) ?? false
		const types = new ChannelReader(project).of(component.virtualFilename)?.types
		if (kind === 'snippet') return types?.snippets?.getProperty(newName) !== undefined
		const props = kind === 'event' ? [emitPropName(newName)] : [newName, emitPropName(modelEventName(newName))]
		// `save` and `Save` are the same callback.
		return props.some((prop) => prop !== emitPropName(name) && types?.props?.getProperty(prop) !== undefined)
	}
	const owner = owners.find(taken)
	return owner === undefined ? undefined : t('Cannot rename: {0} already uses the name {1} for something else.', pathIn({ project }, owner), newName)
}
