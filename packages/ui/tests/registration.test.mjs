import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { discoverAutoImports, discoverComponents } from '../../meeko/dist/autoimports/registry.js'
import ui from '../dist/index.js'
import * as runtime from '../dist/runtime.js'

test('UI registers public components and composables without leaking private globals', async () => {
	const root = fileURLToPath(new URL('../../../apps/ui', import.meta.url))
	const components = await discoverComponents(root)
	assert.ok(components.some(({ name }) => name === 'UIApp'))
	assert.ok(components.some(({ name }) => name === 'UIModal'))
	assert.ok(components.some(({ name }) => name === 'UITable'))
	assert.ok(components.some(({ name }) => name === 'UICard'))
	assert.ok(components.some(({ name }) => name === 'UIContainer'))
	// A component in a subfolder takes its folder in the name: Layout/Default/Index.meeko is UILayoutDefault.
	assert.ok(components.some(({ name }) => name === 'UILayoutDefault'))
	assert.ok(components.some(({ name }) => name === 'UILayoutDashboard'))
	assert.ok(components.some(({ name }) => name === 'UILayoutAuth'))
	assert.ok(components.some(({ name }) => name === 'UILayoutBlog'))
	assert.ok(components.some(({ name }) => name === 'UILayoutChat'))
	assert.ok(components.some(({ name }) => name === 'UILayoutDocs'))
	assert.ok(components.some(({ name }) => name === 'UILayoutLanding'))
	assert.ok(components.some(({ name }) => name === 'UISection'))
	assert.ok(components.some(({ name }) => name === 'UIComposer'))
	// Each X/Index.meeko keeps only the name of its folder: no deprecated alias UIButtonIndex.
	assert.deepEqual(
		components.filter(({ name }) => name.startsWith('UI') && name.endsWith('Index')).map(({ name }) => name),
		[],
	)
	assert.ok(components.some(({ name }) => name === 'UILink'))
	assert.ok(components.some(({ name }) => name === 'UILinkCard'))
	assert.ok(components.some(({ name }) => name === 'UIBadge'))
	assert.ok(components.some(({ name }) => name === 'UIPopover'))
	assert.ok(components.some(({ name }) => name === 'UISelect'))
	assert.ok(components.some(({ name }) => name === 'UIThemeToggle'))
	assert.ok(components.some(({ name }) => name === 'UICombobox'))
	assert.ok(components.some(({ name }) => name === 'UITabs'))
	assert.ok(components.some(({ name }) => name === 'UITooltip'))
	assert.ok(components.some(({ name }) => name === 'UICommandPalette'))
	assert.ok(components.some(({ name }) => name === 'UIIconButton'))
	assert.ok(components.some(({ name }) => name === 'UIHint'))
	assert.ok(components.some(({ name }) => name === 'UISparkline'))
	assert.ok(components.some(({ name }) => name === 'UIAvatar'))
	assert.ok(!components.some(({ name }) => name === 'UIInternalModalInstance' || name === 'UIModalInstance'))
	// Nothing of an `internal/` folder, whatever its depth, is registered: neither the shared ones nor those of a component.
	assert.ok(!components.some(({ name }) => name.includes('Internal')))
	const entries = await discoverAutoImports(root)
	const fromUi = entries.filter((entry) => entry.file === '@meekojs/ui/runtime')
	assert.deepEqual(fromUi.map(({ name }) => name).sort(), ['useModal', 'useModalInstance', 'useModalParam', 'useScrollLock', 'useScrolled', 'useToast'])
	assert.ok(!entries.some(({ name }) => name.startsWith('UIInternalModalInstance') || name.startsWith('UIModalInstance')))
	assert.deepEqual(Object.keys(runtime).sort(), ['copyText', 'useModal', 'useModalInstance', 'useModalParam', 'useScrollLock', 'useScrolled', 'useToast', 'withViewTransition'])
	await access(new URL('../dist/app/components/App/internal/ModalInstance.meeko', import.meta.url))
	await access(new URL('../dist/app/components/App/internal/ModalInstance.d.meeko.ts', import.meta.url))
})

test('UI registers a static app plugin and only aliases the consumer component registry', async () => {
	const root = fileURLToPath(new URL(`../.meeko/static-plugin-${randomUUID()}/`, import.meta.url))
	const plugins = []
	const vitePlugins = []
	ui.setup(
		{},
		{
			rootDir: root,
			addComponentsDir() {},
			addStylesheet() {},
			addAutoImports() {},
			addPlugin(plugin) {
				plugins.push(plugin)
			},
			addVitePlugin(plugin) {
				vitePlugins.push(plugin)
			},
			addPublicFile() {},
			addHead() {},
		},
	)
	assert.equal(plugins.length, 4)
	assert.match(fileURLToPath(plugins[0]).replaceAll('\\', '/'), /\/dist\/app\/plugins\/modal\.js$/)
	await access(plugins[0])
	assert.match(fileURLToPath(plugins[1]).replaceAll('\\', '/'), /\/dist\/app\/plugins\/toast\.js$/)
	await access(plugins[1])
	// Always on: it measures the gutter of the scrollbar for the locks of the page and for the app.
	assert.match(fileURLToPath(plugins[2]).replaceAll('\\', '/'), /\/dist\/app\/plugins\/scrollbar-gutter\.js$/)
	await access(plugins[2])
	assert.match(fileURLToPath(plugins[3]).replaceAll('\\', '/'), /\/dist\/app\/plugins\/navigation-progress\.js$/)
	await access(plugins[3])
	const components = vitePlugins.find((plugin) => plugin.name === 'meeko-ui:components')
	assert.equal(components.resolveId('virtual:meeko-ui-components'), join(root, '.meeko', 'generated', 'components.ts'))
	assert.equal(components.resolveId('unrelated-module'), undefined)
	await assert.rejects(access(join(root, '.meeko')), { code: 'ENOENT' })
	await assert.rejects(import('@meekojs/ui/internal'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
})
