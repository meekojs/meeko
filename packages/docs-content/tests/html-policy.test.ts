// The raw HTML of a document is untrusted input: only the allowlist of the HTML policy reaches the page.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { rawHtmlChanges, renderMarkdown } from '../src/content/markdown'
import { createSourceContext, withSourceContext } from '../src/content/repository'
import { fixtureDocuments } from './support/database'

/** Elements the payloads below may produce: the allowlist and the markup of plain Markdown. */
const safeElements = new Set(['a', 'abbr', 'b', 'blockquote', 'br', 'code', 'del', 'details', 'em', 'h1', 'h2', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 's', 'samp', 'small', 'strong', 'sub', 'summary', 'sup', 'ul', 'var', 'wbr'])
const voidElements = new Set(['br', 'hr', 'img', 'wbr'])

/** The value an attribute has for the browser: its character references decoded. */
const decode = (value: string): string => value.replace(/&(?:#x([\da-f]+)|#(\d+)|(quot|lt|gt|amp|colon|tab|newline));?/gi, (_, hex: string, decimal: string, name: string) => (hex || decimal ? String.fromCodePoint(parseInt(hex ?? decimal, hex ? 16 : 10)) : ({ quot: '"', lt: '<', gt: '>', amp: '&', colon: ':', tab: '\t', newline: '\n' } as Record<string, string>)[name.toLowerCase()]!))

/** A tag with its attributes, whatever their quotes. */
const tag = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*\/?>/g

/** Fails unless every real tag of `html` is safe, every URL has an allowed scheme and no element closes what it did not open. */
function assertSafe(html: string, payload: string): void {
	const tags = [...html.matchAll(tag)]
	assert.equal(tags.length, html.match(/<\/?[a-zA-Z]/g)?.length ?? 0, `${payload}: a tag that is not well formed reached the page`)
	const depth = new Map<string, number>()
	for (const [, slash, name, attributes] of tags) {
		const element = name!.toLowerCase()
		assert.ok(safeElements.has(element), `${payload}: <${element}> reached the page`)
		if (!voidElements.has(element)) depth.set(element, (depth.get(element) ?? 0) + (slash ? -1 : 1))
		assert.ok((depth.get(element) ?? 0) >= 0, `${payload}: </${element}> closes an element it did not open`)
		for (const [, attribute, double, single, unquoted] of attributes!.matchAll(/\s+([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
			const value = double ?? single ?? unquoted ?? ''
			assert.doesNotMatch(attribute!, /^(?:on|style$|srcdoc$|formaction$|action$|target$)/i, `${payload}: the attribute ${attribute} reached the page`)
			// A URL that starts with two slashes, or a slash and a backslash, leaves the site: the browser reads `//host`.
			if (/^(?:href|src)$/i.test(attribute!)) assert.doesNotMatch(decode(value).replace(/[\x00-\x20\x7f]/g, ''), /^(?:(?!https?:|mailto:)[a-z][a-z\d+.-]*:|[\\/]{2})/i, `${payload}: ${attribute}="${value}"`)
		}
	}
	for (const [element, count] of depth) assert.equal(count, 0, `${payload}: <${element}> is left open`)
}

const maliciousPayloads: readonly string[] = [
	'<img src=x onerror=alert(1)>',
	'<a href="javascript:alert(1)">x</a>',
	'<a href="jav&#x09;ascript:alert(1)">x</a>',
	'<a href="jav&#10;ascript:alert(1)">x</a>',
	'<a href="JaVaScRiPt:alert(1)">x</a>',
	'<a href=" javascript:alert(1)">x</a>',
	'<a href="javascript&colon;alert(1)">x</a>',
	"<a href='javascript:alert(1)' id=x>x</a>",
	'<a href=javascript:alert(1)>x</a>',
	'<a title="<img src=x onerror=alert(1)>" href="data:text/html,<script>alert(1)</script>">x</a>',
	'<a target="_blank" href="https://example.com">x</a>',
	'<b onclick="alert(1)">x</b>',
	'<kbd style="background:url(https://example.com/x)">x</kbd>',
	'<details open ontoggle=alert(1)><summary>x</summary></details>',
	'<svg onload=alert(1)>',
	'<svg><style><img src=x onerror=alert(1)></style></svg>',
	'<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
	'<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
	'<template><img src=x onerror=alert(1)></template>',
	'<title><img src=x onerror=alert(1)></title>',
	'<xmp><img src=x onerror=alert(1)></xmp>',
	'<textarea><img src=x onerror=alert(1)></textarea>',
	'<form action="https://example.com"><button formaction="javascript:alert(1)">x</button></form>',
	'<base href="https://example.com/">',
	'<meta http-equiv="refresh" content="0;url=https://example.com">',
	'<object data="https://example.com/x"></object>',
	'<iframe srcdoc="<script>alert(1)</script>"></iframe>',
	'<!--><img src=x onerror=alert(1)>-->',
	'<!-- --!><img src=x onerror=alert(1)>-->',
	'<!--meeko:type--><img src=x onerror=alert(1)>',
	'<div>\n\n</div></div></div><img src=x onerror=alert(1)>',
	'> </div></div>x',
	'<a href="https://example.com">\n\nlater</a>',
	'Text <a href="https://example.com">open\n\nnext paragraph</a>',
	'<b>**x</b>**',
	'<a href="https://example.com"><a href="https://example.org">x</a></a>',
	'<a href="https://example.com">\n\n[y](https://example.org)\n\n</a>',
	'[x](javascript:alert(1))',
	'[x](jav&#x09;ascript:alert(1))',
	'[x](vbscript:msgbox)',
	'[x][r]\n\n[r]: javascript:alert(1)',
	'<javascript:alert(1)>',
	'![x](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+)',
	'![x](data:image/png;base64,AAAA)',
	'[x](https://example.com "a\\" onmouseover=\\"alert(1)")',
	'# Title" onmouseover="alert(1)',
	'<a href="//evil.example/x">x</a>',
	'<a href="/\\evil.example/x">x</a>',
	'<a href="\\\\evil.example/x">x</a>',
	'<a href="&#47;&#47;evil.example/x">x</a>',
	'<a href=" //evil.example/x">x</a>',
	'<a href="/&#x09;/evil.example/x">x</a>',
	'[x](//evil.example/x)',
	'[x](<//evil.example/x>)',
	'[x][r]\n\n[r]: //evil.example/x',
	'![x](//evil.example/x.png)',
	'<//evil.example/x>',
]

test('no raw HTML or link of a document reaches the page outside the allowlist', async () => {
	for (const payload of maliciousPayloads) assertSafe((await renderMarkdown(`# Page\n\n${payload}\n\nAfter.\n`, 'docs/doctor.md')).html, payload)
})

const legitimateHtml: ReadonlyArray<readonly [string, string]> = [
	['an anchor before a link, as the guides write it', '- <a id="componentes-meeko"></a>[Componentes](#uso)'],
	['an anchor with accents', '<a id="desestructuración-en-el-script"></a>Texto.'],
	['a details block', '<details><summary>Nota</summary>Texto</details>'],
	['an open details block over several lines', '<details open>\n<summary>Más</summary>\n<b>Detalle</b>\n</details>'],
	['keys', 'Pulsa <kbd>Ctrl</kbd> + <kbd>K</kbd>.'],
	['an external link with a title', '<a href="https://meekojs.com/docs?a=1" title="Meeko">sitio</a>'],
	['a mail link', '<a href="mailto:hola@example.com">correo</a>'],
	['a line break', 'Línea<br>siguiente'],
	['subscripts and superscripts', 'H<sub>2</sub>O y x<sup>2</sup>'],
	['a marker of the reference alone in its block', '<!--meeko:type-->'],
]

for (const [name, html] of legitimateHtml) {
	test(`allowed HTML is kept as written: ${name}`, async () => {
		const doc = await renderMarkdown(`# Page\n\n${html}\n`, 'docs/doctor.md')
		for (const tag of html.match(/<[^>]+>/g)!) assert.ok(doc.html.includes(tag), `${tag} in ${doc.html}`)
		assert.deepEqual(await rawHtmlChanges(html), [])
	})
}

test('what the policy escapes or removes is reported with its line', async () => {
	const text = ['# Page', '', 'Texto <img src=x onerror=alert(1)> y <kbd>K</kbd>.', '', '<!-- nota -->', '', '<script>alert(1)</script>', '', 'Primera línea', 'segunda <b>sin cerrar.', ''].join('\n')
	const changes = await rawHtmlChanges(text)
	assert.deepEqual(
		changes.map((change) => [change.action, change.html, change.line]),
		[
			['escaped', '<img src=x onerror=alert(1)>', 3],
			['removed', '<!-- nota -->', 5],
			['escaped', '<script>', 7],
			['escaped', '</script>', 7],
			['escaped', '<b>', 10],
		],
	)
	assert.ok(changes.every((change) => change.reason))
	const html = (await renderMarkdown(text, 'docs/doctor.md')).html
	assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
	assert.match(html, /<kbd>K<\/kbd>/)
	assert.doesNotMatch(html, /nota/)
})

for (const locale of ['es', 'en'] as const) {
	test(`a link with malformed percent escapes renders instead of failing (${locale})`, async () => {
		const doc = await withSourceContext(createSourceContext(fixtureDocuments(), locale), () => renderMarkdown('[a](a%E0%A4%A.md) [b](/docs/framework#%E0%A4)', 'docs/doctor.md'))
		assert.match(doc.html, /<a href="[^"]*">a<\/a>/)
		assert.match(doc.html, /<a href="[^"]*">b<\/a>/)
	})
}
