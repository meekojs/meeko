import type { TextDocument } from 'vscode-languageserver-textdocument'
import type { CodeAction, Diagnostic, TextEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { CodeActionKind } from 'vscode-languageserver/node'

import type { SfcSection } from '../compiler/parser/sfc'
import type { EditCapabilities } from './actions'
import type { FeatureContext } from './features'

import { doubleBraces } from '../compiler/double-braces'
import { interpolationClose, scanInterpolations } from '../compiler/parser/interpolation'
import { parseSfc } from '../compiler/parser/sfc'
import { parseTemplate } from '../compiler/parser/template'
import { prepareConditionals } from '../compiler/transforms/conditionals'
import { cleanupFixes } from './cleanup'
import { tagAt, templateRegion } from './embedded'
import { usageEdits } from './features'
import { t } from './l10n'
import { analyzeNativeForms, nativeFormFixes } from './native-forms'
import { nodeAt } from './reactivity'

/** The top-level statement of the script that contains `node`. */
function topStatement(node: ts.Node): ts.Statement | undefined {
	let current: ts.Node = node
	while (current.parent && !ts.isSourceFile(current.parent)) current = current.parent
	return current.parent && ts.isSourceFile(current.parent) ? (current as ts.Statement) : undefined
}

/**
 * Quick fixes of MEEK101, a prop read once by the setup: turn the copy into a `computed`, so it
 * follows the prop (its uses gain `.value`, also in the template), or state that only the first
 * value matters with `untrack(() => props.x)`.
 */
export function propsReadActions(context: FeatureContext, diagnostics: readonly Diagnostic[]): CodeAction[] {
	const { document } = context
	const source = document.getText()
	let script: SfcSection
	try {
		script = parseSfc(source, context.component.filename).script
	} catch {
		return []
	}
	const file = ts.createSourceFile(context.component.filename, script.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const at = (local: number) => document.positionAt(script.contentStart + local)
	const actions: CodeAction[] = []
	const handled = new Set<number>()
	for (const diagnostic of diagnostics) {
		if (diagnostic.code !== 'MEEK101') continue
		const offset = document.offsetAt(diagnostic.range.start)
		if (handled.has(offset)) continue
		handled.add(offset)
		const node = nodeAt(file, offset - script.contentStart)
		if (!node || !ts.isIdentifier(node)) continue
		const statement = topStatement(node)
		const declaration = statement && ts.isVariableStatement(statement) && (statement.declarationList.flags & ts.NodeFlags.Const) !== 0 && statement.declarationList.declarations.length === 1 ? statement.declarationList.declarations[0]! : undefined
		const initializer = declaration?.initializer
		// Not `await useApi(...)`, which a component with `keep-mounted` may have: a computed cannot wait.
		if (declaration && initializer && !ts.isAwaitExpression(initializer) && ts.isIdentifier(declaration.name) && node.getStart(file) >= initializer.getStart(file) && node.end <= initializer.end) {
			const name = declaration.name.text
			const uses = usageEdits(context, at(declaration.name.getStart(file)), (used) => `${used}.value`)
			if (uses) {
				actions.push({
					title: t('Convert {0} to computed so it follows the prop', name),
					kind: CodeActionKind.QuickFix,
					diagnostics: [diagnostic],
					isPreferred: true,
					edit: {
						changes: {
							[document.uri]: [
								{ range: { start: at(initializer.getStart(file)), end: at(initializer.end) }, newText: `computed(() => ${initializer.getText(file)})` },
								...uses,
							],
						},
					},
				})
			}
		}
		// `const { label, title: heading } = props`: one computed per name.
		const pattern = declaration && ts.isObjectBindingPattern(declaration.name) && initializer === node ? declaration.name : undefined
		if (statement && pattern && pattern.elements.every((element) => !element.dotDotDotToken && !element.initializer && ts.isIdentifier(element.name) && (!element.propertyName || ts.isIdentifier(element.propertyName)))) {
			const indent = /[ \t]*$/.exec(source.slice(0, script.contentStart + statement.getStart(file)))![0]
			const newline = source.includes('\r\n') ? '\r\n' : '\n'
			const lines = pattern.elements.map((element) => {
				const local = (element.name as ts.Identifier).text
				const property = element.propertyName ? (element.propertyName as ts.Identifier).text : local
				return `const ${local} = computed(() => ${node.text}.${property});`
			})
			const uses = pattern.elements.flatMap((element) => usageEdits(context, at(element.name.getStart(file)), (used) => `${used}.value`) ?? [])
			actions.push({
				title: t('Convert the destructuring of {0} to computed', node.text),
				kind: CodeActionKind.QuickFix,
				diagnostics: [diagnostic],
				isPreferred: true,
				edit: {
					changes: {
						[document.uri]: [
							{ range: { start: at(statement.getStart(file)), end: at(statement.end) }, newText: lines.join(`${newline}${indent}`) },
							...uses,
						],
					},
				},
			})
		}
		// A read in the setup (not in onMounted, not a destructuring): only the first value matters.
		const parent = node.parent
		const access = parent && (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node ? parent : undefined
		// The two MEEK101 cases tell apart by their message, which the compiler writes in Spanish (see l10n.ts).
		if (access && /el setup se ejecuta/.test(String(diagnostic.message))) {
			const text = access.getText(file)
			actions.push({
				title: t('Read {0} only once with untrack', text),
				kind: CodeActionKind.QuickFix,
				diagnostics: [diagnostic],
				edit: { changes: { [document.uri]: [{ range: { start: at(access.getStart(file)), end: at(access.end) }, newText: `untrack(() => ${text})` }] } },
			})
		}
	}
	return actions
}

/** The item name of a list: `variant` for `variants.value`, `entry` for `entries`, else `item`. */
export function itemName(list: string): string {
	const name = /([A-Za-z_$][\w$]*)(?:\.value)?\s*$/.exec(list)?.[1]
	if (!name) return 'item'
	const singular = name.endsWith('ies') ? `${name.slice(0, -3)}y` : name.endsWith('s') && !name.endsWith('ss') ? name.slice(0, -1) : ''
	return singular && /^[A-Za-z_$][\w$]*$/.test(singular) ? singular : 'item'
}

/**
 * MEEK022 on a list without `each:as`: names its item. Works on the text, because a component with
 * that error does not compile.
 */
export function listItemActions(document: TextDocument, diagnostics: readonly Diagnostic[]): CodeAction[] {
	const source = document.getText()
	const actions: CodeAction[] = []
	for (const diagnostic of diagnostics) {
		if (diagnostic.code !== 'MEEK022') continue
		// The diagnostic starts at the `<` of the tag; tagAt reads the tag from after its name.
		const start = document.offsetAt(diagnostic.range.start)
		const context = tagAt(source, start + (/^<[A-Za-z][\w$.-]*/.exec(source.slice(start))?.[0].length ?? 1))
		if (!context) continue
		const tag = source.slice(context.tagStart, context.tagEnd)
		if (/\seach:as\s*=/.test(tag)) continue
		const list = /\seach:of\s*=\s*("([^"]*)"|'([^']*)')/.exec(tag)
		if (!list) continue
		const item = itemName(list[2] ?? list[3] ?? '')
		const at = document.positionAt(context.tagStart + list.index + list[0].length)
		actions.push({
			title: t('Add each:as="{0}"', item),
			kind: CodeActionKind.QuickFix,
			diagnostics: [diagnostic],
			isPreferred: true,
			edit: { changes: { [document.uri]: [{ range: { start: at, end: at }, newText: ` each:as="${item}"` }] } },
		})
	}
	return actions
}

/** A `{{ expr }}` of the template's text: its span and its fixes. */
interface DoubleBraceSpan {
	readonly start: number
	readonly end: number
	readonly fix: NonNullable<ReturnType<typeof doubleBraces>>
}

/**
 * The double-brace interpolations (`{{ expr }}`, `{ {expr} }`) of the template's text, outside
 * tags and comments: the same ones that the compiler reports, one at a time, as MEEK020.
 */
export function doubleBraceSpans(source: string): DoubleBraceSpan[] {
	const template = templateRegion(source)
	if (!template) return []
	const spans: DoubleBraceSpan[] = []
	let index = template.contentStart
	while (index < template.contentEnd) {
		if (source.startsWith('<!--', index)) {
			const close = source.indexOf('-->', index + 4)
			index = close < 0 ? template.contentEnd : close + 3
		} else if (source[index] === '<') {
			// A tag: up to its `>`, skipping quoted values.
			let quote: string | undefined
			for (index++; index < template.contentEnd; index++) {
				const char = source[index]
				if (quote) {
					if (char === quote) quote = undefined
				} else if (char === '"' || char === "'") quote = char
				else if (char === '>') break
			}
			index++
		} else if (source[index] === '{') {
			const close = interpolationClose(source, index)
			if (close === undefined || close >= template.contentEnd) break
			const segment = scanInterpolations(source.slice(index, close + 1)).segments[0]
			const fix = segment && doubleBraces(segment.expression)
			if (fix) spans.push({ start: index, end: close + 1, fix })
			index = close + 1
		} else index++
	}
	return spans
}

/**
 * MEEK020 on `{{ expr }}`: converts it to Meeko's `{expr}` when the inside is an expression, shows
 * the braces as text (`{"{hola}"}`), or fixes every double-brace interpolation of the file.
 */
export function doubleBraceActions(document: TextDocument, diagnostics: readonly Diagnostic[]): CodeAction[] {
	const source = document.getText()
	const actions: CodeAction[] = []
	let spans: DoubleBraceSpan[] | undefined
	const edit = (span: DoubleBraceSpan, newText: string) => ({ range: { start: document.positionAt(span.start), end: document.positionAt(span.end) }, newText })
	for (const diagnostic of diagnostics) {
		if (diagnostic.code !== 'MEEK020' || typeof diagnostic.message !== 'string' || !diagnostic.message.includes('{{expr}}')) continue
		spans ??= doubleBraceSpans(source)
		const start = document.offsetAt(diagnostic.range.start)
		const span = spans.find((candidate) => candidate.start === start)
		if (!span) continue
		if (span.fix.interpolation) {
			actions.push({ title: t('Convert to {0}', span.fix.interpolation), kind: CodeActionKind.QuickFix, diagnostics: [diagnostic], isPreferred: true, edit: { changes: { [document.uri]: [edit(span, span.fix.interpolation)] } } })
		}
		actions.push({ title: t('Show the braces as text'), kind: CodeActionKind.QuickFix, diagnostics: [diagnostic], edit: { changes: { [document.uri]: [edit(span, span.fix.text)] } } })
		if (spans.length > 1) {
			actions.push({
				title: t('Fix all in the file'),
				kind: CodeActionKind.QuickFix,
				diagnostics: [diagnostic],
				edit: { changes: { [document.uri]: spans.map((each) => edit(each, each.fix.interpolation ?? each.fix.text)) } },
			})
		}
	}
	return actions
}

/**
 * MEEK128, an `onCleanup` that also runs during SSR and uses browser APIs: «Mover a `onMounted`»
 * wraps it in `onMounted(() => { … })`, or moves it into the existing `onMounted`, when the move is
 * safe (see {@link cleanupFixes}). Otherwise the warning only explains.
 */
export function cleanupActions(document: TextDocument, diagnostics: readonly Diagnostic[]): CodeAction[] {
	const relevant = diagnostics.filter((diagnostic) => diagnostic.code === 'MEEK128')
	if (!relevant.length) return []
	let filename: string
	try {
		filename = fileURLToPath(document.uri)
	} catch {
		filename = document.uri
	}
	const source = document.getText()
	const actions: CodeAction[] = []
	for (const diagnostic of relevant) {
		for (const [index, fix] of cleanupFixes(source, filename, document.offsetAt(diagnostic.range.start)).entries()) {
			actions.push({
				title: fix.title,
				kind: CodeActionKind.QuickFix,
				diagnostics: [diagnostic],
				...(index === 0 ? { isPreferred: true } : {}),
				edit: { changes: { [document.uri]: fix.edits.map((edit) => ({ range: { start: document.positionAt(edit.start), end: document.positionAt(edit.end) }, newText: edit.text })) } },
			})
		}
	}
	return actions
}

/** MEEK159, the deprecated `if:when`: replaces it with `if`, or every one of the file at once. */
export function conditionalAliasActions(document: TextDocument, diagnostics: readonly Diagnostic[]): CodeAction[] {
	const relevant = diagnostics.filter((diagnostic) => diagnostic.code === 'MEEK159')
	if (!relevant.length) return []
	const source = document.getText()
	const rename = (offset: number): TextEdit => ({ range: { start: document.positionAt(offset), end: document.positionAt(offset + 'if:when'.length) }, newText: 'if' })
	const actions = relevant.map((diagnostic): CodeAction => ({
		title: t('Replace {0} with {1}', 'if:when', 'if'),
		kind: CodeActionKind.QuickFix,
		diagnostics: [diagnostic],
		isPreferred: true,
		edit: { changes: { [document.uri]: [rename(document.offsetAt(diagnostic.range.start))] } },
	}))
	let aliases: readonly number[]
	try {
		aliases = prepareConditionals(parseTemplate(source, parseSfc(source, document.uri).template, document.uri), source, document.uri, true)
	} catch {
		return actions
	}
	if (aliases.length > 1) actions.push({ title: t('Fix all in the file'), kind: CodeActionKind.QuickFix, diagnostics: relevant, edit: { changes: { [document.uri]: aliases.map(rename) } } })
	return actions
}

const nativeFormCodes = new Set(['MEEK146', 'MEEK147', 'MEEK148', 'MEEK149', 'MEEK150'])

/**
 * MEEK146–MEEK150, a `<form>` of `useForm` that does not work without JavaScript: the fixes of
 * {@link nativeFormFixes}. Each diagnostic is found again in the text by its code, position and
 * message, so the `MEEK149` of a route (which has no fix) is not taken for the one of `enctype`.
 */
export function nativeFormActions(document: TextDocument, diagnostics: readonly Diagnostic[]): CodeAction[] {
	const relevant = diagnostics.filter((diagnostic) => typeof diagnostic.code === 'string' && nativeFormCodes.has(diagnostic.code))
	if (!relevant.length) return []
	let filename: string
	try {
		filename = fileURLToPath(document.uri)
	} catch {
		filename = document.uri
	}
	const source = document.getText()
	const analysis = analyzeNativeForms(source, filename)
	const actions: CodeAction[] = []
	for (const diagnostic of relevant) {
		const offset = document.offsetAt(diagnostic.range.start)
		const finding = analysis.findings.find((candidate) => candidate.code === diagnostic.code && candidate.offset === offset && candidate.message === diagnostic.message)
		if (!finding) continue
		for (const [index, fix] of nativeFormFixes(source, finding).entries()) {
			actions.push({
				title: fix.title,
				kind: CodeActionKind.QuickFix,
				diagnostics: [diagnostic],
				...(index === 0 ? { isPreferred: true } : {}),
				edit: { changes: { [document.uri]: fix.edits.map((edit) => ({ range: { start: document.positionAt(edit.start), end: document.positionAt(edit.end) }, newText: edit.text })) } },
			})
		}
	}
	return actions
}

/**
 * `<AppNuevo />` without a component: creates `app/components/App/Nuevo.meeko` (inside the longest
 * folder of `app/components` that the name starts with, as autoimports name components) with one
 * prop per `bind:` of the tag, typed like the value the tag passes.
 */
export function createComponentActions(context: FeatureContext, diagnostics: readonly Diagnostic[], capabilities: EditCapabilities): CodeAction[] {
	if (!capabilities.createFiles) return []
	const { document, component } = context
	const source = document.getText()
	const actions: CodeAction[] = []
	const created = new Set<string>()
	for (const diagnostic of diagnostics) {
		const name = diagnostic.code === 'TS2304' ? /Cannot find name '([A-Z][A-Za-z0-9]*)'/.exec(String(diagnostic.message))?.[1] : undefined
		const offset = document.offsetAt(diagnostic.range.start)
		if (!name || source[offset - 1] !== '<' || created.has(name)) continue
		const root = context.project
			.sourceRoots()
			.filter((entry) => component.filename.startsWith(entry))
			.sort((a, b) => b.length - a.length)[0]
		if (!root) continue
		const words = name.match(/[A-Z][a-z0-9]*/g) ?? [name]
		let directory = join(root, 'app', 'components')
		let used = 0
		while (used < words.length - 1 && existsSync(join(directory, words[used]!))) directory = join(directory, words[used++]!)
		const target = join(directory, `${words.slice(used).join('')}.meeko`)
		if (existsSync(target)) continue
		created.add(name)
		const tag = tagAt(source, offset + name.length)
		const props = tag
			? [...source.slice(tag.tagStart, tag.tagEnd).matchAll(/\sbind:([A-Za-z_$][\w$]*)\s*=\s*"/g)].map((match) => ({
					name: match[1]!,
					type: boundType(context, tag.tagStart + match.index + match[0].length) ?? 'unknown',
				}))
			: []
		const indent = /^\t/m.test(source) ? '\t' : '  '
		const script = props.length ? `<script lang="ts">\nexport interface Props {\n${props.map((prop) => `${indent}${prop.name}: ${prop.type};`).join('\n')}\n}\n\nconst props = defineProps<Props>();\n</script>\n\n` : ''
		const content = `${script}<template>\n${indent}<div></div>\n</template>\n`
		const uri = pathToFileURL(target).href
		actions.push({
			title: t('Create component {0} in {1}', name, relative(root, target).replaceAll('\\', '/')),
			kind: CodeActionKind.QuickFix,
			diagnostics: [diagnostic],
			edit: {
				documentChanges: [
					{ kind: 'create', uri, options: { ignoreIfExists: true } },
					{ textDocument: { uri, version: null }, edits: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: content }] },
				],
			},
		})
	}
	return actions
}

/** The type of the expression in a `bind:` value that starts at `valueStart`, widened (`"x"` → `string`). */
function boundType(context: FeatureContext, valueStart: number): string | undefined {
	const program = context.project.service.getProgram()
	const file = program?.getSourceFile(context.component.virtualFilename)
	const generated = context.component.toGenerated(valueStart)
	if (!program || !file || generated === undefined) return undefined
	let node = nodeAt(file, generated)
	// The whole expression: climb while the parent starts at the same place.
	while (node?.parent && ts.isExpression(node.parent) && node.parent.getStart(file) === node.getStart(file)) node = node.parent
	if (!node) return undefined
	const checker = program.getTypeChecker()
	const type = checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(node))
	if (type.flags & ts.TypeFlags.Any) return undefined
	return checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation)
}
