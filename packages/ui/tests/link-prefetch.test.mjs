import assert from 'node:assert/strict'
import test from 'node:test'

import { renderComponent } from './helpers/render-ssr.mjs'

const sidebar = (prefetch) => ({ name: 'Sidebar', template: '<Component bind:groups="groups" />', script: `const groups = [{ items: [{ label: 'Docs', href: '/docs'${prefetch ? ", prefetch: 'data'" : ''} }] }]` })

/** The components whose link takes `prefetch`, each with the template of one link with and without it. */
const cases = [
	{ name: 'Link', with: { name: 'Link', template: '<Component href="/docs" prefetch="data">Docs</Component>' }, without: { name: 'Link', template: '<Component href="/docs">Docs</Component>' } },
	{ name: 'Item', with: { name: 'Item', template: '<Component href="/docs" title="Docs" prefetch="data" />' }, without: { name: 'Item', template: '<Component href="/docs" title="Docs" />' } },
	{ name: 'Sidebar', with: sidebar(true), without: sidebar(false) },
]

for (const { name, with: on, without: off } of cases) {
	test(`UI${name} forwards prefetch="data" to its link as data-meeko-prefetch, and sets nothing without it`, { timeout: 30_000 }, async (context) => {
		const render = ({ name: component, template, script }) => renderComponent(context, component, template, { script, also: component === 'Sidebar' ? ['SidebarItem'] : [] })
		assert.match(await render(on), /<a\b[^>]*\sdata-meeko-prefetch="data"/)
		assert.doesNotMatch(await render(off), /data-meeko-prefetch/)
	})
}
