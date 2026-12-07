// The reading of a unified diff for <UIDiff>, apart from the component so that it can be tested without rendering.

import type { UIDiffLineKind } from '../components/Diff/types'

/** The header of a hunk, with the lines it announces of each side: `@@ -1,2 +1,3 @@`; a count left out is 1. */
const hunkHeader = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/

/** The note of git for a file without a final line feed: it is no line of either side. */
const noNewlineNote = '\\'

/**
 * The kind of each line of a unified diff. Inside a hunk the first character decides, so a removed `-- comment`
 * (`--- comment`) or an added `++i` (`+++i`) is no file header: a hunk lasts the lines its header announces, and
 * `---` and `+++` only name a file outside of one.
 */
export function diffLineKinds(lines: readonly string[]): readonly UIDiffLineKind[] {
	let oldLeft = 0
	let newLeft = 0
	return lines.map((line) => {
		const header = hunkHeader.exec(line)
		if (header) {
			oldLeft = Number(header[1] ?? 1)
			newLeft = Number(header[2] ?? 1)
			return 'hunk'
		}
		const inHunk = oldLeft > 0 || newLeft > 0
		if (line.startsWith('@@')) return 'hunk'
		if (!inHunk && (line.startsWith('+++') || line.startsWith('---'))) return 'file'
		if (line.startsWith('+')) {
			newLeft--
			return 'add'
		}
		if (line.startsWith('-')) {
			oldLeft--
			return 'remove'
		}
		if (inHunk && !line.startsWith(noNewlineNote)) {
			oldLeft--
			newLeft--
		}
		return 'context'
	})
}
