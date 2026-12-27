// When an edit of the agent skill may reach the agents without a person's review: only when it adds
// a little and leaves every line that a person approved. What it adds is still text that agents of
// other projects follow, so it carries nothing they would run, open or not see.
import { skillFrontmatter } from './skill-check'
import { compactTables } from './tables'

/** How much an edit of the skill may add unattended: more is a new section, which a person reviews. */
export const maxSkillAddition = { lines: 20, characters: 3000 } as const

/** Claude Code runs these when it loads a skill: `!` before a command in backticks, or a fence opened with `!`. */
const command = /!`|^\s*(?:`{3,}|~{3,})\s*!/m
/** A fence that opens or closes a code block: an odd number of them turns the rest of the file into code, or out of it. */
const fence = /^\s*(?:`{3,}|~{3,})/
/** Format and private characters, which a person does not see. */
const invisible = /[\p{Cf}\p{Co}]/u

/** The hosts of the web addresses of a text, code included: `curl https://…` in an example leads there as much as a link. */
const hostsOf = (text: string): Set<string> => new Set([...text.matchAll(/\bhttps?:\/\/([^\s/?#"'`<>)\]]+)/gi)].map((match) => match[1]!.toLowerCase()))

/** The lines of `proposed` that are not in `current`, or `null` when a line of `current` is missing, changed or in another order. */
function addedLines(current: string, proposed: string): string[] | null {
	const kept = current.trimEnd().split('\n')
	let next = 0
	const added = proposed
		.trimEnd()
		.split('\n')
		.filter((line) => {
			if (next >= kept.length || line !== kept[next]) return true
			next++
			return false
		})
	return next === kept.length ? added : null
}

/**
 * Why the edit of a skill file from `current` to `proposed` needs a person's review, or `null` when it
 * only adds a few harmless lines. The alignment of the tables does not count. It does not repeat the
 * rules of `skillProblems`, which every edit answers to first.
 */
export function skillReviewNeed(current: string, proposed: string): string | null {
	const before = compactTables(current)
	const after = compactTables(proposed)
	const added = addedLines(before, after)
	if (added === null) return 'it changes, moves or removes text'
	const header = (text: string): string => (skillFrontmatter(text) === null ? '' : text.slice(0, text.indexOf('\n---', 3)))
	if (header(before) !== header(after)) return 'it changes the frontmatter'
	const text = added.join('\n')
	if (added.filter((line) => line.trim()).length > maxSkillAddition.lines || text.length > maxSkillAddition.characters) return `it adds more than ${maxSkillAddition.lines} lines or ${maxSkillAddition.characters} characters`
	if (added.filter((line) => fence.test(line)).length % 2) return 'it leaves a code block open'
	if (command.test(text)) return 'it adds a command that runs when the skill is loaded'
	if (invisible.test(text)) return 'it adds invisible characters'
	const known = hostsOf(before)
	const host = [...hostsOf(text)].find((candidate) => !known.has(candidate))
	return host === undefined ? null : `it adds an address of a new site: ${host}`
}
