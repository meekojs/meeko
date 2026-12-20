/** A row of a Markdown table and the separator row under its header, `| --- | :-: |`. */
const tableRow = /^\s*\|/
const tableSeparator = /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/

/**
 * `markdown` without the spaces and dashes that align its tables, outside code blocks: the render does not change. A
 * table aligned around one long cell pads every row to that cell, which may take a document past `maxDocumentChars` of `tools.ts`.
 */
export function compactTables(markdown: string): string {
	let fence: string | undefined
	return markdown
		.split('\n')
		.map((line) => {
			const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
			if (marker && (fence === undefined || (marker[0] === fence[0] && marker.length >= fence.length))) fence = fence === undefined ? marker : undefined
			if (fence !== undefined || marker || !tableRow.test(line)) return line
			if (tableSeparator.test(line)) return line.replace(/:?-+:?/g, (cell) => `${cell.startsWith(':') ? ':' : ''}---${cell.endsWith(':') && cell.length > 1 ? ':' : ''}`)
			return line.replace(/ {2,}\|/g, ' |').replace(/(?<!\\)\| {2,}/g, '| ')
		})
		.join('\n')
}
