// The front matter of a Markdown file: a small, strict subset of YAML (one level of keys with text,
// numbers, booleans, null and lists of them). What it does not read is an error, never a wrong value.

/** A value of the front matter. */
type Scalar = string | number | boolean | null

/** The data and the text of a Markdown file. */
export interface MarkdownDocument {
	readonly data: Readonly<Record<string, Scalar | readonly Scalar[]>>
	readonly body: string
}

const keyLine = /^([A-Za-z_][\w-]*):(?:[ \t]+(.*))?$/
const listLine = /^[ \t]*-(?:[ \t]+(.*))?$/
const quoted = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')[ \t]*(?:#.*)?$/

function scalar(text: string): Scalar {
	const string = quoted.exec(text)?.[1]
	if (string?.startsWith('"')) {
		try {
			return JSON.parse(string) as string
		} catch {
			throw new Error(`${string} has an invalid escape`)
		}
	}
	if (string) return string.slice(1, -1).replaceAll("''", "'")
	const plain = text.replace(/(?:^|[ \t]+)#.*$/, '').trim()
	if (plain === '' || plain === '~' || plain === 'null') return null
	if (plain === 'true' || plain === 'false') return plain === 'true'
	if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(plain)) return Number(plain)
	if (/^["'{}[\]&*!|>%@`]/.test(plain) || /:(?:[ \t]|$)/.test(plain)) throw new Error(`cannot read ${plain}: put the text in quotes; nested objects and multiline text are not supported`)
	return plain
}

/** `[a, "b, c", 3]`, without nested lists. */
function inlineList(text: string): Scalar[] {
	const list = /^\[(.*)\][ \t]*(?:#.*)?$/.exec(text)?.[1]
	if (list === undefined) throw new Error('the list is not closed with ]')
	if (!list.trim()) return []
	const items = list.match(/(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,"'])+|,/g) ?? []
	if (items.join('') !== list) throw new Error('cannot read the list: put its texts in quotes')
	return items.filter((item) => item !== ',').map((item) => scalar(item.trim()))
}

/**
 * Splits a Markdown file into its front matter, between two `---` lines at its start, and its text.
 * Throws with the line of the file for a front matter it cannot read.
 */
export function parseMarkdown(source: string): MarkdownDocument {
	const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
	const lines = text.split('\n')
	if (lines[0]?.trimEnd() !== '---') return { data: {}, body: text }
	const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
	if (end < 0) throw new Error('line 1: the front matter is not closed with ---')
	const data = new Map<string, Scalar | Scalar[]>()
	/** The key whose value is empty so far: the `- item` lines below it are its list. */
	let open: string | undefined
	for (const [index, line] of lines.slice(1, end).entries()) {
		try {
			if (/^[ \t]*(?:#|$)/.test(line)) continue
			const item = listLine.exec(line)
			if (item && open !== undefined) {
				const list = data.get(open)
				const value = scalar(item[1] ?? '')
				if (Array.isArray(list)) list.push(value)
				else data.set(open, [value])
				continue
			}
			const [, key, value = ''] = keyLine.exec(line) ?? []
			if (key === undefined) throw new Error('expected "key: value"')
			if (data.has(key)) throw new Error(`${key} is repeated`)
			const parsed = value.startsWith('[') ? inlineList(value) : scalar(value)
			data.set(key, parsed)
			open = parsed === null ? key : undefined
		} catch (error) {
			throw new Error(`line ${index + 2}: ${(error as Error).message}`, { cause: error })
		}
	}
	// Own properties, whatever their name: `Object.fromEntries` never sets a prototype.
	return {
		data: Object.fromEntries(data),
		body: lines
			.slice(end + 1)
			.join('\n')
			.replace(/^\n+/, ''),
	}
}
