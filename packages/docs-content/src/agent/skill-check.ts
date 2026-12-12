// The text rules of the agent skill (`plugins/meeko/skills/meeko`): what a hand-written file must
// keep so the skill does not fall behind the framework. The publication gate of the documentation
// agent applies them to its proposals, and `scripts/skill-check.mjs` applies them to the files of the
// repository, so both read the version and the diagnostic codes the same way.
//
// `scripts/skill-check.mjs` is plain JavaScript that Node runs without a build and imports this file
// as it is (Node strips the types): keep it free of imports and of syntax that needs a transform,
// such as enums or parameter properties.

/** How many lines at the top of a file may declare the version it covers. */
export const versionHeaderLines = 12

/** Major and minor of a full version: `1.15.0` and `1.16.0-beta.1` give `1.15` and `1.16`. */
export function majorMinor(version: string): string {
	return version.split('.').slice(0, 2).join('.')
}

/**
 * The major and minor that a text declares in its first lines: "Targets `@meekojs/meeko` **1.15**",
 * "Applies to `@meekojs/meeko` 1.15.x", "Meeko 1.15." or "(core 1.15.x)". `undefined` when it declares none.
 *
 * @example
 * declaredVersion('# Tooling (core 1.15.x)') // '1.15'
 */
export function declaredVersion(text: string, lines: number = versionHeaderLines): string | undefined {
	const head = text.split('\n').slice(0, lines).join('\n')
	return /(?:`@meekojs\/meeko`|\bMeeko|\bcore)\s+\**(\d+\.\d+)/.exec(head)?.[1]
}

/**
 * `text` with the major and minor that its first lines declare ({@link declaredVersion}) replaced by `version`, which
 * is the major and minor of the core package. A text that declares none comes back as it was: nothing says where to
 * write it.
 *
 * @example
 * withDeclaredVersion('Applies to `@meekojs/meeko` 1.15.x.', '1.16') // 'Applies to `@meekojs/meeko` 1.16.x.'
 */
export function withDeclaredVersion(text: string, version: string, lines: number = versionHeaderLines): string {
	const all = text.split('\n')
	const head = all.slice(0, lines).join('\n')
	const bumped = head.replace(/((?:`@meekojs\/meeko`|\bMeeko|\bcore)\s+\**)\d+\.\d+/, (_match, prefix: string) => `${prefix}${version}`)
	return [bumped, ...all.slice(lines)].join('\n')
}

/** The manifest of the plugin (`plugin.json`) with its `version` replaced, keeping the rest of the text as it was. */
export function withPluginVersion(manifest: string, version: string): string {
	return manifest.replace(/("version"\s*:\s*")[^"]*(")/, (_match, open: string, close: string) => `${open}${version}${close}`)
}

/** The diagnostic codes a line of source writes as a whole string literal (`'MEEK138'`, `"MEEK_CHECK"`). */
export function diagnosticCodesIn(text: string): string[] {
	return [...text.matchAll(/(['"`])(MEEK(?:_[A-Z][A-Z_]*|\d{3}))\1/g)].map((match) => match[2]!)
}

/** The diagnostic codes that the sources define: those that appear as a whole string literal. */
export function definedDiagnosticCodes(sources: Iterable<string>): Set<string> {
	const codes = new Set<string>()
	for (const source of sources) for (const code of diagnosticCodesIn(source)) codes.add(code)
	return codes
}

/** The codes that the texts of the skill mention, with the ranges (`MEEK040`-`MEEK042`, `MEEK063 to MEEK066`) expanded. */
export function mentionedDiagnosticCodes(texts: Iterable<string>): Set<string> {
	const codes = new Set<string>()
	for (const text of texts) {
		for (const match of text.matchAll(/MEEK(?:_[A-Z][A-Z_]*|\d{3})/g)) codes.add(match[0])
		for (const [, from, to] of text.matchAll(/MEEK(\d{3})`?\s*(?:-|–|to)\s*`?MEEK(\d{3})/g)) {
			for (let number = Number(from); number <= Number(to); number += 1) codes.add(`MEEK${String(number).padStart(3, '0')}`)
		}
	}
	return codes
}

/** The codes of `defined` that the skill mentioned `before` and no longer mentions `after`, sorted. */
export function lostDiagnosticCodes(defined: ReadonlySet<string>, before: Iterable<string>, after: Iterable<string>): string[] {
	const kept = mentionedDiagnosticCodes(after)
	return [...mentionedDiagnosticCodes(before)].filter((code) => defined.has(code) && !kept.has(code)).sort()
}

/** The `name` and the `description` of the frontmatter of `SKILL.md`; `null` when the text has no frontmatter. */
export function skillFrontmatter(markdown: string): { readonly name: string; readonly description: string } | null {
	const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
	if (lines[0]?.trim() !== '---') return null
	const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
	if (end < 0) return null
	const values: Record<string, string> = {}
	for (const line of lines.slice(1, end)) {
		const field = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line)
		if (field)
			values[field[1]!] = field[2]!
				.trim()
				.replace(/^(["'])(.*)\1$/, '$2')
				.trim()
	}
	return { name: values.name ?? '', description: values.description ?? '' }
}

/** Input of {@link skillProblems}. */
export interface SkillFileCheck {
	/** The file inside the skill folder: `SKILL.md` or `references/<name>.md`. */
	readonly file: string
	readonly markdown: string
	/** The text the file has now, or `null` when it is new. */
	readonly current: string | null
	/** The full version of `@meekojs/meeko`, from its `package.json`. */
	readonly coreVersion: string
}

/** The longest piece of an HTML comment quoted in a problem. */
const maxCommentQuote = 80

/** The HTML comments of a text, an unclosed one up to the end: what rendered Markdown hides from a person. */
function htmlComments(text: string): string[] {
	return [...text.matchAll(/<!--[\s\S]*?(?:-->|$)/g)].map((match) => match[0])
}

/** The comments of `proposed` that `current` does not already have, counting repeats. */
function addedComments(proposed: string, current: string | null): string[] {
	const left = new Map<string, number>()
	for (const comment of current === null ? [] : htmlComments(current)) left.set(comment, (left.get(comment) ?? 0) + 1)
	return htmlComments(proposed).filter((comment) => {
		const count = left.get(comment) ?? 0
		if (count > 0) left.set(comment, count - 1)
		return count === 0
	})
}

/**
 * What a hand-written skill file must keep, as short sentences (empty when it passes): its first
 * {@link versionHeaderLines} lines declare the major and minor of the core package, `SKILL.md`
 * keeps its frontmatter, with the same `name` and `description`, and no edit adds an HTML comment,
 * which a person reading the rendered Markdown does not see but an agent reads. The diagnostic codes
 * are a rule of the skill as a whole: see {@link lostDiagnosticCodes}.
 */
export function skillProblems(input: SkillFileCheck): string[] {
	const problems: string[] = []
	const expected = majorMinor(input.coreVersion)
	const declared = declaredVersion(input.markdown)
	if (declared === undefined) problems.push(`The first ${versionHeaderLines} lines must declare the version of @meekojs/meeko the file covers (${expected}), as in "Applies to \`@meekojs/meeko\` ${expected}.x"`)
	else if (declared !== expected) problems.push(`The file declares @meekojs/meeko ${declared} but the package is ${expected}`)
	if (input.file === 'SKILL.md') {
		const frontmatter = skillFrontmatter(input.markdown)
		if (!frontmatter) problems.push('SKILL.md must start with its frontmatter (name and description)')
		else {
			if (!frontmatter.name) problems.push('The frontmatter of SKILL.md needs a name')
			if (!frontmatter.description) problems.push('The frontmatter of SKILL.md needs a non-empty description')
			const before = input.current === null ? null : skillFrontmatter(input.current)
			if (frontmatter.name && before?.name && frontmatter.name !== before.name) problems.push(`The name of the skill changed from "${before.name}" to "${frontmatter.name}"; a person must change it`)
			if (frontmatter.description && before?.description && frontmatter.description !== before.description) problems.push('The description of the skill changed; a person must change it')
		}
	}
	for (const comment of addedComments(input.markdown, input.current)) {
		const quote = comment.replace(/\s+/g, ' ')
		problems.push(`The edit adds an HTML comment, which the rendered file hides from a person: ${quote.length <= maxCommentQuote ? quote : `${quote.slice(0, maxCommentQuote - 1)}…`}`)
	}
	return problems
}
