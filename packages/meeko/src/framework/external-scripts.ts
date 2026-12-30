import { createHash } from 'node:crypto'

import type { DocumentConfig, HeadScript } from '../shared/head'

import { governedByScriptSrc, inlineSources } from '../server/runtime/inline-sources'
import { type ResolvedThemeConfig, resolveThemeConfig, themeScript } from '../shared/theme'

/** Script types that only work inside the document. */
const inlineOnlyTypes = new Set(['importmap', 'speculationrules'])

/** A document without inline scripts and the files that hold them, by their path in the client build. */
export interface ScriptlessDocument {
	readonly document: DocumentConfig | undefined
	readonly files: ReadonlyMap<string, string>
}

/**
 * `document` with its inline scripts, the one of `theme` and those of `head.script`, as files with a
 * hash in their name, for `server: { adapter: "static", inlineScripts: false }`. The server and the
 * browser must get the same result: hydration compares the tags of `<head>` with its own
 * configuration and would add again an inline script that it does not find.
 */
export function externalizeDocumentScripts(document: DocumentConfig | undefined): ScriptlessDocument {
	const files = new Map<string, string>()
	if (!document) return { document, files }
	const write = (name: string, code: string): string => {
		const file = `assets/${name}-${createHash('sha256').update(code).digest('hex').slice(0, 8)}.js`
		files.set(file, code)
		return `/${file}`
	}
	const external = (script: HeadScript): HeadScript => {
		const type = script.type ?? (script.module ? 'module' : undefined)
		if (script.children === undefined || !governedByScriptSrc(type) || inlineOnlyTypes.has(type?.trim().toLowerCase() ?? '')) return script
		// Inline, `defer` does nothing, nor `async` in a classic script: they would delay the file.
		const { children, async: asynchronous, defer: _defer, ...rest } = script
		return { ...rest, src: write('inline', children), ...(asynchronous && type === 'module' ? { async: true } : {}) }
	}
	const resolved = resolveThemeConfig(document.theme, 'document.theme')
	const theme: ResolvedThemeConfig | undefined = resolved && { ...resolved, script: write('theme', themeScript(resolved)) }
	const scripts = document.head?.script
	return {
		document: {
			...document,
			...(theme ? { theme } : {}),
			...(scripts ? { head: { ...document.head, script: scripts.map(external) } } : {}),
		},
		files,
	}
}

/** What `script-src 'self'` would block in a page: its inline scripts, `on*` attributes and `javascript:` URLs. */
export function inlineScriptProblems(html: string): string[] {
	const { scripts, unhashable } = inlineSources(html)
	return [...scripts.map((code) => `<script>${code.trim().replace(/\s+/g, ' ').slice(0, 60)}`), ...unhashable]
}
