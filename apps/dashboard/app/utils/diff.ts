export interface DiffLine {
	kind: 'add' | 'del' | 'hunk' | 'meta' | 'same'
	text: string
}

/** The lines of a unified diff, each one with what it is. */
export function diffLines(diff: string): DiffLine[] {
	const lines = diff.split('\n')
	if (lines.at(-1) === '') lines.pop()
	// Before the first hunk are the names of the files; after it, a line that starts with `---` is a removed one.
	let inHunk = false
	return lines.map((text) => {
		if (text.startsWith('@@')) {
			inHunk = true
			return { kind: 'hunk', text }
		}
		if (!inHunk && /^(diff |index |\+\+\+|---|===)/.test(text)) return { kind: 'meta', text }
		return { kind: text.startsWith('+') ? 'add' : text.startsWith('-') ? 'del' : 'same', text }
	})
}
