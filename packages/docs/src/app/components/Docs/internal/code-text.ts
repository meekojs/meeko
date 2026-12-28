const entities: Readonly<Record<string, string>> = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' }

/**
 * What a block highlighted by Shiki says, to copy it: at build time its HTML takes the place of the text, so a page
 * does not carry both.
 *
 * @param html The `<pre>` that Shiki writes.
 * @returns Its text.
 * @example
 * ```ts
 * codeText('<pre><code><span class="line"><span>a &#x3C; b</span></span></code></pre>') // 'a < b'
 * ```
 */
export function codeText(html: string): string {
	return html.replace(/<[^>]*>/g, '').replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (entity, hex?: string, decimal?: string, name?: string) => {
		if (hex) return String.fromCodePoint(Number.parseInt(hex, 16))
		if (decimal) return String.fromCodePoint(Number(decimal))
		return entities[name!] ?? entity
	})
}
