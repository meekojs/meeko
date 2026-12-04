import type { TemplateAttribute } from '@meekojs/meeko/parse'
import type { TSESTree } from '@typescript-eslint/utils'

import { parseForESLint } from '@typescript-eslint/parser'
import { ESLintUtils } from '@typescript-eslint/utils'

import { template, visit } from '../template'

export type UiColorCheck = 'literal' | 'palette' | 'removed'

export interface UiColorTokensOptions {
	/** Clases (o utilidades sin variantes ni opacidad) que no se avisan. */
	allow?: string[]
	/** Expresiones regulares, escritas como texto, que se prueban contra la clase completa. */
	allowPatterns?: string[]
	/** Qué comprobaciones se aplican; por defecto, las tres. */
	checks?: UiColorCheck[]
}

type MessageId = 'literal' | 'palette' | 'removed'

interface Removed {
	/** Nombre en el sistema contextual; las notas explican la elección cuando no hay una sola. */
	to: string
	fix: boolean
	note?: string
}

/** Nombres de color de `theme.css` que el sistema contextual sustituyó, y su equivalente. */
const removed: Readonly<Record<string, Removed>> = {
	bg: { to: 'ui-surface', fix: false, note: 'una clase de superficie (`ui-surface-neutral`…) más `bg-ui-surface`' },
	'bg-subtle': { to: 'ui-panel', fix: false, note: '`ui-panel` o una clase de superficie' },
	border: { to: 'ui-border', fix: true },
	'border-strong': { to: 'ui-border-strong', fix: true },
	control: { to: 'ui-control', fix: true },
	'control-active': { to: 'ui-control-active', fix: false, note: '`ui-control-active` en campos y controles, `ui-active` en filas y opciones' },
	'control-border': { to: 'ui-border-strong', fix: true },
	'control-hover': { to: 'ui-control-hover', fix: false, note: '`ui-control-hover` en campos y controles, `ui-hover` en filas y opciones' },
	'primary-border': { to: 'ui-accent-border', fix: true },
	'primary-soft': { to: 'ui-accent-soft', fix: true },
	'primary-soft-hover': { to: 'ui-accent-soft-hover', fix: true },
	'primary-text': { to: 'ui-accent-text', fix: true },
	ring: { to: 'ui-focus', fix: false, note: '`focusRing`/`focusRingInset` de `theme/base/focus.ts` o `border-ui-focus`' },
	selection: { to: 'ui-selected', fix: false, note: '`ui-selected` para filas; el resaltado de texto usa `::selection`' },
	surface: { to: 'ui-surface', fix: false, note: 'una clase de superficie (`ui-surface-neutral`…) más `bg-ui-surface`' },
	'surface-raised': { to: 'ui-surface', fix: false, note: '`ui-surface-raised` más `bg-ui-surface`' },
	text: { to: 'ui-foreground', fix: true },
	'text-soft': { to: 'ui-muted', fix: false, note: '`ui-muted` en texto, `ui-subtle` en iconos y decoración, `ui-placeholder` en placeholders' },
}

// `ring` and `border` are also colors of their own utilities; the longest prefixes go first.
const colorUtility = /^(border-[xytrblse]|ring-offset|inset-shadow|inset-ring|placeholder|decoration|outline|divide|border|stroke|shadow|accent|caret|fill|from|ring|text|via|bg|to)-(.+)$/u

const semanticColors = ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger', 'surface']
const radixHues = ['amber', 'blue', 'bronze', 'brown', 'crimson', 'cyan', 'gold', 'grass', 'gray', 'green', 'indigo', 'iris', 'jade', 'lime', 'mauve', 'mint', 'olive', 'orange', 'pink', 'plum', 'purple', 'red', 'ruby', 'sage', 'sand', 'sky', 'slate', 'teal', 'tomato', 'violet', 'yellow']
const tailwindHues = ['amber', 'blue', 'cyan', 'emerald', 'fuchsia', 'gray', 'green', 'indigo', 'lime', 'mauve', 'mist', 'neutral', 'olive', 'orange', 'pink', 'purple', 'red', 'rose', 'sky', 'slate', 'stone', 'taupe', 'teal', 'violet', 'yellow', 'zinc']

const paletteStep = new RegExp(`^(${[...semanticColors, ...radixHues].join('|')})-(1[0-2]|[1-9])$`, 'u')
const tailwindStep = new RegExp(`^(${tailwindHues.join('|')})-(50|100|200|300|400|500|600|700|800|900|950)$`, 'u')
const literalColor = /^(?:white|black)$/u
const literalFunction = /^\[(?:color:)?(?:#[\da-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\()/iu

/** Split at `separator` outside of brackets and parentheses, like Tailwind does for variants and opacity. */
function splitTop(value: string, separator: string): string[] {
	const parts: string[] = []
	let depth = 0
	let start = 0
	for (let index = 0; index < value.length; index++) {
		const char = value[index]
		if (char === '[' || char === '(') depth++
		else if (char === ']' || char === ')') depth = Math.max(0, depth - 1)
		else if (char === separator && depth === 0) {
			parts.push(value.slice(start, index))
			start = index + 1
		}
	}
	parts.push(value.slice(start))
	return parts
}

interface Finding {
	messageId: MessageId
	data: Record<string, string>
	/** Replacement of `core` when the mapping is 1:1. */
	fix?: string
	/** The utility without `!`, `-` or opacity: `bg-primary-9`. */
	core: string
	/** The utility without variants. */
	utility: string
}

function analyze(token: string, checks: ReadonlySet<UiColorCheck>): Finding | undefined {
	const utility = splitTop(token, ':').at(-1) ?? ''
	const core = splitTop(utility.replace(/^!/u, '').replace(/!$/u, '').replace(/^-/u, ''), '/')[0] ?? ''
	const match = colorUtility.exec(core)
	if (!match) return undefined
	const [, prefix = '', name = ''] = match
	const base = { core, utility }
	if (checks.has('removed') && Object.hasOwn(removed, name)) {
		const target = removed[name]!
		const replacement = `${prefix}-${target.to}`
		return { ...base, messageId: 'removed', data: { token, replacement: target.note ? `${replacement} (${target.note})` : `\`${replacement}\`` }, fix: target.fix ? replacement : undefined }
	}
	if (checks.has('palette')) {
		const step = paletteStep.exec(name)
		if (step) return { ...base, messageId: 'palette', data: { token, color: step[1]!, replacement: `\`${prefix}-tone-${step[2]}\`` } }
	}
	if (checks.has('literal') && (literalColor.test(name) || literalFunction.test(name) || tailwindStep.test(name))) return { ...base, messageId: 'literal', data: { token } }
	return undefined
}

export default ESLintUtils.RuleCreator((name) => `https://github.com/meekojs/meeko/tree/main/packages/eslint-plugin/docs/rules/${name}.md`)<[UiColorTokensOptions], MessageId>({
	name: 'ui-color-tokens',
	meta: {
		type: 'suggestion',
		docs: { description: 'Protege el sistema de color contextual de @meekojs/ui en las clases de recetas y plantillas.' },
		fixable: 'code',
		schema: [
			{
				type: 'object',
				properties: {
					allow: { type: 'array', items: { type: 'string' }, uniqueItems: true },
					allowPatterns: { type: 'array', items: { type: 'string' }, uniqueItems: true },
					checks: { type: 'array', items: { type: 'string', enum: ['removed', 'palette', 'literal'] }, uniqueItems: true },
				},
				additionalProperties: false,
			},
		],
		messages: {
			removed: '`{{token}}` ya no existe en el sistema de color: usa {{replacement}}.',
			palette: '`{{token}}` pinta con un paso de la paleta: añade `tone-{{color}}` al elemento y usa {{replacement}}, o los colores `ui-accent-*` del contexto.',
			literal: '`{{token}}` es un color literal: usa un token del contexto (`ui-*`), un tono (`tone-*`) o una variable `--ui-*`.',
		},
	},
	defaultOptions: [{}],
	create(context, [{ allow = [], allowPatterns = [], checks = ['removed', 'palette', 'literal'] as UiColorCheck[] }]) {
		const enabled = new Set<UiColorCheck>(checks)
		const expressions = allowPatterns.map((pattern) => new RegExp(pattern, 'u'))
		const source = context.sourceCode.text
		const seen = new Set<number>()
		const isAllowed = (token: string, finding: Finding) => allow.includes(token) || allow.includes(finding.utility) || allow.includes(finding.core) || expressions.some((expression) => expression.test(token))

		/** Check the class tokens of `text`; `raw` is how it was written and sits at `offset` in the file. */
		function check(text: string, raw: string, offset: number, fallback: TSESTree.SourceLocation | { start: TSESTree.Position; end: TSESTree.Position } | undefined, partial: { start: boolean; end: boolean }) {
			const tokens = [...text.matchAll(/\S+/gu)]
			// Where each token is written: at its own offset when the source is the text as it is; otherwise the token in
			// the same position of `raw`, when an escape elsewhere leaves it the same. Searching for the text could land
			// inside an earlier class (`peer-text-text text-text`).
			const written = raw === text ? tokens : [...raw.matchAll(/\S+/gu)]
			tokens.forEach((entry, position) => {
				const token = entry[0]
				// A token that touches an interpolation is only a fragment of the class.
				if ((position === 0 && partial.start && entry.index === 0) || (position === tokens.length - 1 && partial.end && entry.index + token.length === text.length)) return
				const finding = analyze(token, enabled)
				if (!finding || isAllowed(token, finding)) return
				const same = written.length === tokens.length && written[position]?.[0] === token ? written[position] : undefined
				const start = same ? offset + same.index : undefined
				if (start !== undefined) {
					if (seen.has(start)) return
					seen.add(start)
				}
				const loc = start === undefined ? fallback! : { start: context.sourceCode.getLocFromIndex(start), end: context.sourceCode.getLocFromIndex(start + token.length) }
				const coreStart = start === undefined ? undefined : start + token.lastIndexOf(finding.core)
				const replacement = finding.fix
				context.report({
					loc,
					messageId: finding.messageId,
					data: finding.data,
					fix: replacement !== undefined && coreStart !== undefined ? (fixer) => fixer.replaceTextRange([coreStart, coreStart + finding.core.length], replacement) : null,
				})
			})
		}

		function checkString(node: TSESTree.Literal | TSESTree.TemplateElement) {
			const parent = node.parent
			if (parent?.type === 'ImportDeclaration' || parent?.type === 'ExportAllDeclaration' || parent?.type === 'ExportNamedDeclaration') return
			if (node.type === 'Literal') {
				if (typeof node.value !== 'string') return
				check(node.value, source.slice(node.range[0] + 1, node.range[1] - 1), node.range[0] + 1, node.loc, { start: false, end: false })
				return
			}
			const quasis = (parent as TSESTree.TemplateLiteral | undefined)?.quasis ?? []
			const index = quasis.indexOf(node)
			check(node.value.cooked ?? node.value.raw, node.value.raw, node.range[0] + 1, node.loc, { start: index > 0, end: index < quasis.length - 1 })
		}

		/** Strings of a `bind:class` expression parsed on its own: `base` is where the expression starts in the file. */
		function walk(node: unknown, base: number, fallback: TSESTree.SourceLocation | { start: TSESTree.Position; end: TSESTree.Position }) {
			if (!node || typeof node !== 'object') return
			if (Array.isArray(node)) {
				for (const child of node) walk(child, base, fallback)
				return
			}
			const value = node as { type?: string; range?: [number, number]; value?: unknown; quasis?: Array<{ range: [number, number]; value: { cooked?: string | null; raw: string } }> }
			if (value.type === 'Literal' && typeof value.value === 'string' && value.range) {
				const [start, end] = value.range
				check(value.value, source.slice(base + start + 1, base + end - 1), base + start + 1, fallback, { start: false, end: false })
			} else if (value.type === 'TemplateLiteral' && value.quasis) {
				const quasis = value.quasis
				quasis.forEach((quasi, index) => check(quasi.value.cooked ?? quasi.value.raw, quasi.value.raw, base + quasi.range[0] + 1, fallback, { start: index > 0, end: index < quasis.length - 1 }))
			}
			for (const [key, child] of Object.entries(node)) if (key !== 'parent' && key !== 'loc') walk(child, base, fallback)
		}

		function checkAttribute(attribute: TemplateAttribute) {
			// `class`, `inputClass`… and `ui`, the classes of the slots of a component (`bind:ui="{ base: '…' }"`).
			if (!/^(?:bind:)?(?:[\w-]*[cC]lass|ui)$/u.test(attribute.name) || !attribute.value) return
			const attributeText = source.slice(attribute.start, attribute.end)
			const equals = attributeText.indexOf('=')
			if (equals < 0) return
			const quoted = /^["']/u.test(attributeText.slice(equals + 1))
			const valueStart = attribute.start + equals + 1 + (quoted ? 1 : 0)
			const fallback = { start: context.sourceCode.getLocFromIndex(attribute.start), end: context.sourceCode.getLocFromIndex(attribute.end) }
			// An entity or a line ending changes the length of the value: then it cannot be located, and the report goes on the attribute.
			const located = source.slice(valueStart, valueStart + attribute.value.length) === attribute.value
			if (!attribute.name.startsWith('bind:')) {
				check(attribute.value, located ? attribute.value : '', located ? valueStart : 0, fallback, { start: false, end: false })
				return
			}
			if (!located) return
			let parsed: ReturnType<typeof parseForESLint>
			try {
				parsed = parseForESLint(`(${attribute.value})`, { range: true })
			} catch {
				return
			}
			walk(parsed.ast.body, valueStart - 1, fallback)
		}

		return {
			Literal: checkString,
			TemplateElement: checkString,
			'Program:exit'() {
				const body = template(context)
				if (!body) return
				visit(body, (node) => {
					for (const attribute of node.attrs ?? []) checkAttribute(attribute)
				})
			},
		}
	},
})
