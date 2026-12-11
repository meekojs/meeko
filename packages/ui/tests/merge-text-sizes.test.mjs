import assert from 'node:assert/strict'
import test from 'node:test'

import mergePlugin from '../dist/app/plugins/merge.js'
import { defineTheme, mergeClasses, registerTextSizes } from '../dist/app/theme/index.js'
import ui from '../dist/index.js'
import { validateOptions } from '../dist/options.js'

// Tailwind Merge learns a size by name, so the sizes of this file are registered before its first merge.
// Any other name stays a color: `text-brand` plays the part of a color token of the project's `@theme`.
registerTextSizes(['body', 'lead', '2xs'])

test('a registered text size conflicts with other sizes and not with colors', () => {
	const cases = [
		['text-ui-muted', 'text-body', 'text-ui-muted text-body'],
		['text-body text-ui-muted', 'text-lead', 'text-ui-muted text-lead'],
		['text-sm text-red-500', 'text-body', 'text-red-500 text-body'],
		['text-ui-muted', 'text-2xs', 'text-ui-muted text-2xs'],
		['text-ui-muted text-sm', 'text-body/6', 'text-ui-muted text-body/6'],
		['text-body', 'text-sm', 'text-sm'],
		['text-body', 'text-(length:--lead)', 'text-(length:--lead)'],
	]
	for (const [base, own, expected] of cases) assert.equal(mergeClasses(base, own), expected, `${base} + ${own}`)
})

test('colors keep merging as before, whatever sizes are registered', () => {
	const cases = [
		['text-ui-muted', 'text-red-500', 'text-red-500'],
		['text-ui-muted', 'text-brand', 'text-brand'],
		['text-ui-muted', 'text-[#123456]', 'text-[#123456]'],
		['text-red-500', 'text-ui-muted', 'text-ui-muted'],
		['text-ui-muted text-body', 'text-brand', 'text-body text-brand'],
	]
	for (const [base, own, expected] of cases) assert.equal(mergeClasses(base, own), expected, `${base} + ${own}`)
})

test('the recipes of defineTheme read the registered sizes too', () => {
	const label = defineTheme({ base: 'text-ui-muted text-sm' })
	assert.equal(label({ class: 'text-body' }), 'text-ui-muted text-body')
})

test('the merge plugin registers the sizes of ui.merge.textSizes on the server and in the browser', () => {
	mergePlugin.setup({}, { textSizes: ['hero'] })
	assert.equal(mergeClasses('text-ui-muted', 'text-hero'), 'text-ui-muted text-hero')
})

test('the module installs the merge plugin only when ui.merge.textSizes names a size', () => {
	const load = (options) => {
		const plugins = []
		ui.setup(options, { rootDir: '/consumer', addComponentsDir() {}, addStylesheet() {}, addAutoImports() {}, addPlugin: (plugin) => plugins.push(plugin), addVitePlugin() {}, addPublicFile() {}, addHead() {} })
		return plugins.filter((plugin) => /plugins\/merge\.js$/.test(String(plugin.src)))
	}
	assert.deepEqual(load({}), [])
	assert.deepEqual(load({ merge: { textSizes: [] } }), [])
	const [plugin] = load({ merge: { textSizes: ['body', 'lead'] } })
	assert.deepEqual(plugin.options, { textSizes: ['body', 'lead'] })
})

test('ui.merge accepts only plain size names, with clear errors', () => {
	assert.doesNotThrow(() => validateOptions({ merge: { textSizes: ['body', 'lead', '2xs', 'body-lg', 'x2.5'] } }))
	const errors = [
		[{ merge: 'body' }, /ui: merge must be an object/],
		[{ merge: { sizes: ['body'] } }, /ui: unknown option merge\.sizes; use textSizes/],
		[{ merge: { textSizes: 'body' } }, /ui: merge\.textSizes must be an array of size names/],
		[{ merge: { textSizes: [''] } }, /ui: invalid size name "" in merge\.textSizes/],
		[{ merge: { textSizes: ['text-body'] } }, /ui: invalid size name "text-body" in merge\.textSizes; write the name of the token, "body" for --text-body/],
		[{ merge: { textSizes: ['body--line-height'] } }, /invalid size name "body--line-height"/],
		[{ merge: { textSizes: ['a b'] } }, /invalid size name "a b"/],
		[{ merge: { textSizes: [3] } }, /invalid size name "3"/],
	]
	for (const [options, message] of errors) assert.throws(() => validateOptions(options), message)
})
