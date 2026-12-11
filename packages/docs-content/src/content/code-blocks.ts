// The fenced code blocks of a translation: code is not translated, so each one must be the same
// text as in its original. The gate of the documentation agent and the health report apply this
// rule, so no tokens go into finding strings and comments translated inside the code.
import markdownIt from 'markdown-it'

import type { SourceOverlay } from '../sources/overlay'

import { originalFile, translationsFolder } from './i18n'

const parser = markdownIt({ html: false, linkify: false, typographer: false })

/** A fenced code block of a Markdown text. */
export interface CodeBlock {
	/** The text after the opening fence: the language, usually. */
	readonly info: string
	/** The text between the fences. */
	readonly content: string
	/** The line of the opening fence, from 1. */
	readonly line: number
}

/** The longest piece of a line quoted in a problem. */
const maxQuote = 60

/** The fenced code blocks of `markdown`, in order, those inside lists and quotes included. Indented code is not one. */
export function codeBlocks(markdown: string): CodeBlock[] {
	return parser
		.parse(markdown.replace(/\r\n?/g, '\n'), {})
		.filter((token) => token.type === 'fence')
		.map((token) => ({ info: token.info.trim(), content: token.content, line: (token.map?.[0] ?? 0) + 1 }))
}

const quote = (line: string | undefined): string => {
	const text = (line ?? '').trim()
	return JSON.stringify(text.length <= maxQuote ? text : `${text.slice(0, maxQuote - 1)}…`)
}

/** The first line where two blocks differ, as «line N: "original" and "translation"»; `null` when they are the same. */
function firstDifference(original: CodeBlock, translation: CodeBlock): string | null {
	if (original.info !== translation.info) return `the language is ${JSON.stringify(translation.info)} and the original's is ${JSON.stringify(original.info)}`
	if (original.content === translation.content) return null
	const left = original.content.split('\n')
	const right = translation.content.split('\n')
	const index = left.findIndex((line, position) => line !== right[position])
	const at = index < 0 ? left.length : index
	return `line ${at + 1} of the block is ${quote(right[at])} and the original's is ${quote(left[at])}`
}

/**
 * What a translation changes in the code blocks of its original, as short sentences (empty when it
 * keeps them): the same number of fenced blocks, each with the same language and exactly the same
 * text. The comparison is strict: a comment or a string translated inside the code is a difference
 * too, because the example would no longer be the one of the original.
 *
 * @example
 * codeBlockProblems('```ts\nconst a = 1 // one\n```', '```ts\nconst a = 1 // uno\n```')
 * // ['Code block 1 (line 1) differs from the original: line 1 of the block is "const a = 1 // uno" and the original\'s is "const a = 1 // one"']
 */
export function codeBlockProblems(original: string, translation: string): string[] {
	const from = codeBlocks(original)
	const to = codeBlocks(translation)
	if (from.length !== to.length) return [`The translation has ${to.length} code blocks and the original ${from.length}; code is not translated, so each block must be the same as in the original`]
	const problems: string[] = []
	for (const [index, block] of to.entries()) {
		const difference = firstDifference(from[index]!, block)
		if (difference !== null) problems.push(`Code block ${index + 1} (line ${block.line}) differs from the original: ${difference}`)
	}
	return problems
}

/** A translation whose code blocks differ from its original's. */
export interface TranslationCodeProblem {
	/** The translation, from the repository root. */
	readonly file: string
	readonly message: string
}

/**
 * The problems of every translation in `documents` (the text of each document by file) against
 * its Spanish original: a translation whose original is not there is not checked here. Sorted by file.
 */
export function translationCodeProblems(documents: SourceOverlay): TranslationCodeProblem[] {
	const problems: TranslationCodeProblem[] = []
	for (const [file, markdown] of [...documents].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
		if (!file.startsWith(`${translationsFolder}/`)) continue
		const original = originalFile(file)
		const text = original === null ? undefined : documents.get(original)
		if (text !== undefined) for (const message of codeBlockProblems(text, markdown)) problems.push({ file, message })
	}
	return problems
}
