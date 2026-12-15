import assert from 'node:assert/strict'

import { renderGroup } from './group-render.mjs'

/** Compila los componentes reales `names`, con los que importan, y una página con `template`, y la pinta en SSR con los `ui.defaults` dados. */
export const render = (context, names, template, { defaults } = {}) => renderGroup(context, names, template, { defaults })

/** La etiqueta de apertura del primer elemento que coincide con `pattern`, con sus atributos y clases. */
export function element(html, pattern) {
	const tag = html.match(new RegExp(`<${pattern}(?:\\s[^>]*)?>`))?.[0]
	assert.ok(tag, `no <${pattern}> in ${html}`)
	const attributes = Object.fromEntries([...tag.matchAll(/\s([\w:-]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name, value ?? '']))
	return { tag, attributes, classes: (attributes.class ?? '').split(' ') }
}
