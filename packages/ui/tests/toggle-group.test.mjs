import assert from 'node:assert/strict'
import test from 'node:test'

import { toggleGroupTheme } from '../dist/app/theme/index.js'
import { nextToggleGroupModel, toggleGroupKeyTarget, toggleGroupStop, toggleGroupValues } from '../dist/app/utils/toggle-group.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

const items = [
	{ value: 'a', label: 'A' },
	{ value: 'b', label: 'B' },
	{ value: 'c', label: 'C' },
]

test('toggleGroupValues reads the model of either type', () => {
	assert.deepEqual(toggleGroupValues(undefined), [])
	assert.deepEqual(toggleGroupValues('a'), ['a'])
	assert.deepEqual(toggleGroupValues(['a', 'b']), ['a', 'b'])
})

test('nextToggleGroupModel chooses, releases and keeps the order of the items', () => {
	// single: chooses, releases the chosen one, and `required` keeps one on.
	assert.equal(nextToggleGroupModel('single', items, undefined, 'b', false), 'b')
	assert.equal(nextToggleGroupModel('single', items, 'a', 'b', false), 'b')
	assert.equal(nextToggleGroupModel('single', items, 'b', 'b', false), undefined)
	assert.equal(nextToggleGroupModel('single', items, 'b', 'b', true), 'b')
	// multiple: adds and removes, always in the order of the items.
	assert.deepEqual(nextToggleGroupModel('multiple', items, ['c'], 'a', false), ['a', 'c'])
	assert.deepEqual(nextToggleGroupModel('multiple', items, ['a', 'c'], 'a', false), ['c'])
	assert.deepEqual(nextToggleGroupModel('multiple', items, undefined, 'b', false), ['b'])
})

test('toggleGroupKeyTarget moves with the arrows of the orientation, wraps, skips disabled items and reverses in rtl', () => {
	const disabled = [false, true, false, false]
	assert.equal(toggleGroupKeyTarget('ArrowRight', 0, disabled), 2)
	assert.equal(toggleGroupKeyTarget('ArrowRight', 3, disabled), 0)
	assert.equal(toggleGroupKeyTarget('ArrowLeft', 0, disabled), 3)
	assert.equal(toggleGroupKeyTarget('Home', 3, disabled), 0)
	assert.equal(toggleGroupKeyTarget('End', 0, disabled), 3)
	// The arrows of the other axis do nothing.
	assert.equal(toggleGroupKeyTarget('ArrowDown', 0, disabled), undefined)
	assert.equal(toggleGroupKeyTarget('ArrowDown', 0, disabled, 'vertical'), 2)
	assert.equal(toggleGroupKeyTarget('ArrowRight', 0, disabled, 'vertical'), undefined)
	assert.equal(toggleGroupKeyTarget('ArrowRight', 0, disabled, 'horizontal', true), 3)
	assert.equal(toggleGroupKeyTarget('a', 0, disabled), undefined)
})

test('toggleGroupStop picks the item that Tab reaches', () => {
	const disabled = [true, false, false]
	assert.equal(toggleGroupStop(disabled, [false, false, true], undefined), 2)
	assert.equal(toggleGroupStop(disabled, [false, false, false], undefined), 1)
	assert.equal(toggleGroupStop(disabled, [false, false, true], 1), 1)
	// A focused item that became disabled is not a stop.
	assert.equal(toggleGroupStop(disabled, [false, false, false], 0), 1)
	assert.equal(toggleGroupStop([true, true], [false, false], undefined), -1)
})

test('UIToggleGroup renders a labelled group of aria-pressed buttons, with the model on and no roving tabindex before hydrating', async (context) => {
	const script = `const items = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B', disabled: true }, { value: 'c', label: 'C' }]; const single = signal('a'); const multiple = signal(['a', 'c'])`
	const html = await renderGroup(context, ['Toggle', 'ToggleGroup'], '<UIToggleGroup label="Alineación" model:value="single" bind:items="items" /><UIToggleGroup label="Formato" type="multiple" orientation="vertical" model:value="multiple" bind:items="items" />', { script })
	const groups = tags(html, /^<div role="group"/)
	assert.equal(groups.length, 2)
	assert.equal(attribute(groups[0], 'aria-label'), 'Alineación')
	assert.ok(classes(groups[0]).includes('flex-row'))
	assert.ok(classes(groups[1]).includes('flex-col'))
	const buttons = tags(html, /^<button/)
	assert.equal(buttons.length, 6)
	assert.deepEqual(
		buttons.map((button) => attribute(button, 'aria-pressed')),
		['true', 'false', 'false', 'true', 'false', 'true'],
	)
	assert.ok(buttons.every((button) => attribute(button, 'type') === 'button'))
	assert.match(buttons[1], /\sdisabled/)
	// Before hydrating every item enters the Tab order: the roving tabindex needs the script.
	assert.ok(buttons.every((button) => attribute(button, 'tabindex') === undefined))
	// An item has the look of a UIToggle: the recipe of UIButton, outline by default.
	assert.ok(
		classes(buttons[0]).some((entry) => entry.startsWith('border')),
		buttons[0],
	)
})

test('UIToggleGroup names an iconOnly item with its label', async (context) => {
	const script = `const items = [{ value: 'l', label: 'Izquierda', icon: 'M2 2h4' }]; const value = signal('l')`
	const html = await renderGroup(context, ['Toggle', 'ToggleGroup'], '<UIToggleGroup label="Alineación" iconOnly model:value="value" bind:items="items" />', { script })
	const button = tag(html, /^<button/)
	assert.equal(attribute(button, 'aria-label'), 'Izquierda')
	assert.match(html, /<svg[^>]*aria-hidden="true"/)
})

test('UIToggleGroup draws the count of an item apart and says it in the name of the button', async (context) => {
	const script = `const items = [{ value: 'w', label: 'Tienda web', count: 4 }, { value: 'p', label: 'Tienda física' }]; const value = signal('w')`
	const html = await renderGroup(context, ['Toggle', 'ToggleGroup'], '<UIToggleGroup label="Canal" model:value="value" bind:items="items" />', { script })
	const [web, physical] = tags(html, /^<button/)
	assert.equal(attribute(web, 'aria-label'), 'Tienda web, 4')
	assert.match(html, /<span class="[^"]*tabular-nums[^"]*">4<\/span>/)
	assert.equal(attribute(physical, 'aria-label'), undefined)
})

test('ui.defaults.toggleGroup chooses the look of the items, and its variants are validated', async (context) => {
	assert.doesNotThrow(() => validateDefaults({ toggleGroup: { variant: 'soft', color: 'primary', class: 'mine' } }))
	assert.throws(() => validateDefaults({ toggleGroup: { size: 'nope' } }))
	const script = `const items = [{ value: 'a', label: 'A' }]; const value = signal('a')`
	const html = await renderGroup(context, ['Toggle', 'ToggleGroup'], '<UIToggleGroup label="X" model:value="value" bind:items="items" />', { script, defaults: { toggleGroup: { variant: 'solid', color: 'primary', class: 'mine' } } })
	assert.ok(classes(tag(html, /^<div role="group"/)).includes('mine'))
	const solid = renderGroup(context, ['Toggle', 'ToggleGroup'], '<UIToggleGroup label="X" model:value="value" bind:items="items" />', { script })
	assert.notDeepEqual(classes(tag(html, /^<button/)), classes(tag(await solid, /^<button/)))
})

test('the recipe of UIToggleGroup joins the items by orientation without painting them', () => {
	assert.match(toggleGroupTheme({ orientation: 'horizontal' }).base(), /flex-row/)
	assert.match(toggleGroupTheme({ orientation: 'vertical' }).base(), /flex-col/)
	assert.equal(typeof toggleGroupTheme().item(), 'string')
})

test('the underline variant of UIToggleGroup marks the chosen item with a line and paints no background on any state', async (context) => {
	const base = toggleGroupTheme({ variant: 'underline' }).base()
	// A row of tabs, not one piece: no shared border, no flattened radius.
	assert.match(base, /flex-row/)
	// A narrow screen wraps the tabs instead of cutting the last one.
	assert.match(base, /flex-wrap/)
	assert.doesNotMatch(base, /-ms-px|rounded-s-none/)
	assert.match(toggleGroupTheme({ variant: 'outline' }).base(), /-ms-px/)
	const script = `const items = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]; const value = signal('a')`
	const html = await renderGroup(context, ['Toggle', 'ToggleGroup'], '<UIToggleGroup label="Categoría" variant="underline" required model:value="value" bind:items="items" />', { script })
	const item = classes(tag(html, /^<button/))
	// The hover, the press and the pressed state replace the ones of the button: the last class of each state wins.
	for (const state of ['not-disabled:hover:bg-transparent', 'not-disabled:active:bg-transparent', 'aria-pressed:bg-transparent', 'aria-pressed:not-disabled:hover:bg-transparent', 'aria-pressed:border-b-ui-accent']) {
		assert.ok(item.includes(state), `${state} in ${item.join(' ')}`)
	}
	for (const leaked of ['not-disabled:hover:bg-tone-3', 'not-disabled:active:bg-tone-4', 'aria-pressed:bg-ui-accent-soft', 'aria-pressed:not-disabled:hover:bg-ui-accent-soft-hover', 'aria-pressed:not-disabled:hover:bg-tone-4']) {
		assert.ok(!item.includes(leaked), `${leaked} leaked in ${item.join(' ')}`)
	}
})
