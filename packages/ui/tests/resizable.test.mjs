import assert from 'node:assert/strict'
import test from 'node:test'

import { resizableTheme } from '../dist/app/components/Resizable/theme.js'
import { resizableAct, resizableCollapsed, resizableDefaults, resizableKeyAction, resizableLimits, resizableNormalize, resizablePair, resizableParse, resizableRemember, resizableTemplate, resizableValues } from '../dist/app/utils/resizable.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const panels = [
	{ id: 'files', defaultSize: 25, minSize: 15, maxSize: 40, collapsible: true },
	{ id: 'editor', defaultSize: 50, minSize: 20 },
	{ id: 'preview', defaultSize: 25, collapsible: true, minSize: 10 },
]
const list = `[{ id: 'files', defaultSize: 25, minSize: 15, maxSize: 40, collapsible: true, label: 'Archivos' }, { id: 'editor', defaultSize: 50, minSize: 20 }, { id: 'preview', defaultSize: 25 }]`
const content = `<snippet name="panel-files" params="panel, size"><p data-own="files">Files {size}</p></snippet><snippet name="panel" params="panel, size"><p bind:data-panel-body="panel.id">Body of {panel.id}</p></snippet>`

test('the default sizes are the defaultSize of each panel, scaled to add up to 100', () => {
	assert.deepEqual(resizableDefaults(panels), [25, 50, 25])
	assert.deepEqual(
		resizableDefaults([
			{ id: 'a', defaultSize: 1 },
			{ id: 'b', defaultSize: 3 },
		]),
		[25, 75],
	)
	assert.deepEqual(
		resizableDefaults([
			{ id: 'a', defaultSize: 0 },
			{ id: 'b', defaultSize: 0 },
		]),
		[50, 50],
		'nothing to scale: the same for all',
	)
	const thirds = resizableDefaults([
		{ id: 'a', defaultSize: 1 },
		{ id: 'b', defaultSize: 1 },
		{ id: 'c', defaultSize: 1 },
	])
	assert.equal(
		thirds.reduce((sum, size) => sum + size, 0),
		100,
		'the rounding goes to the last panel',
	)
})

test('a model that does not fit the panels falls back to the defaults, and a valid one is kept', () => {
	assert.deepEqual(resizableNormalize([30, 40, 30], panels), [30, 40, 30])
	assert.deepEqual(resizableNormalize([60, 40], panels), [25, 50, 25], 'wrong count')
	assert.deepEqual(resizableNormalize(undefined, panels), [25, 50, 25])
	assert.deepEqual(resizableNormalize([Number.NaN, 1, 1], panels), [25, 50, 25])
	assert.deepEqual(resizableNormalize([1, 1, 2], panels), [25, 25, 50], 'scaled to 100')
})

test('a handle moves only the pair of panels it touches, and keeps the total of the pair', () => {
	assert.deepEqual(resizablePair([25, 50, 25], panels, 0, 30), [30, 45, 25])
	assert.deepEqual(resizablePair([25, 50, 25], panels, 1, 40), [25, 40, 35], 'the second handle moves the second and third panels')
	const next = resizablePair([25, 50, 25], panels, 0, 33.333333)
	assert.equal(
		next.reduce((sum, size) => sum + size, 0),
		100,
	)
})

test('the limits of both panels bound the pair, and a collapsible panel under half of its minimum collapses', () => {
	assert.deepEqual(resizablePair([25, 50, 25], panels, 0, 90), [40, 35, 25], 'files cannot pass its maxSize')
	assert.deepEqual(resizablePair([25, 50, 25], panels, 0, 14), [15, 60, 25], 'files stops at its minSize')
	assert.deepEqual(resizablePair([25, 50, 25], panels, 0, 8), [15, 60, 25], '8 is not under half of 15')
	assert.deepEqual(resizablePair([25, 50, 25], panels, 0, 7.4), [0, 75, 25], 'under half of the minimum it collapses: the next panel takes it')
	assert.deepEqual(resizablePair([25, 50, 25], panels, 1, 68), [25, 65, 10], 'preview keeps its minimum of 10 ...')
	assert.deepEqual(resizablePair([25, 50, 25], panels, 1, 72), [25, 75, 0], '... unless it is under half of it: then it collapses')
	assert.deepEqual(resizablePair([25, 50, 25], panels, 1, 85), [25, 75, 0])
})

test('the limits of a pair tell what it can do, and a pair whose limits cannot be met is left alone', () => {
	const tight = [
		{ id: 'a', defaultSize: 50, minSize: 70 },
		{ id: 'b', defaultSize: 50, minSize: 70 },
	]
	assert.deepEqual(resizablePair([50, 50], tight, 0, 60), [50, 50])
	const limits = resizableLimits([25, 50, 25], panels, 0)
	assert.deepEqual([limits.min, limits.max, limits.total, limits.collapses, limits.expands], [15, 40, 75, true, false])
	const second = resizableLimits([25, 50, 25], panels, 1)
	assert.deepEqual([second.min, second.max, second.collapses, second.expands], [20, 65, false, true])
})

test('the keys of the window splitter follow its axis, and the arrows go the other way in a right-to-left document', () => {
	assert.equal(resizableKeyAction('ArrowRight', 'horizontal'), 'increase')
	assert.equal(resizableKeyAction('ArrowLeft', 'horizontal'), 'decrease')
	assert.equal(resizableKeyAction('ArrowRight', 'horizontal', true), 'decrease')
	assert.equal(resizableKeyAction('ArrowLeft', 'horizontal', true), 'increase')
	assert.equal(resizableKeyAction('ArrowDown', 'vertical'), 'increase')
	assert.equal(resizableKeyAction('ArrowUp', 'vertical'), 'decrease')
	assert.equal(resizableKeyAction('ArrowDown', 'horizontal'), undefined, 'the other axis does nothing')
	assert.equal(resizableKeyAction('Home', 'horizontal'), 'min')
	assert.equal(resizableKeyAction('End', 'vertical'), 'max')
	assert.equal(resizableKeyAction('Enter', 'horizontal'), 'toggle')
	assert.equal(resizableKeyAction('a', 'horizontal'), undefined)
})

test('arrows move by the step, Home and End go to the limits, and Enter folds and unfolds a collapsible panel', () => {
	const none = () => undefined
	assert.deepEqual(resizableAct([25, 50, 25], panels, 0, 'increase', 5, none), [30, 45, 25])
	assert.deepEqual(resizableAct([25, 50, 25], panels, 0, 'decrease', 2, none), [23, 52, 25])
	assert.deepEqual(resizableAct([25, 50, 25], panels, 0, 'min', 5, none), [15, 60, 25], 'Home does not collapse')
	assert.deepEqual(resizableAct([25, 50, 25], panels, 0, 'max', 5, none), [40, 35, 25])
	assert.deepEqual(resizableAct([25, 50, 25], panels, 0, 'toggle', 5, none), [0, 75, 25], 'Enter collapses it')
	const remembered = new Map()
	resizableRemember([25, 50, 25], [0, 75, 25], remembered)
	assert.equal(remembered.get(0), 25)
	assert.deepEqual(
		resizableAct([0, 75, 25], panels, 0, 'toggle', 5, (panel) => remembered.get(panel)),
		[25, 50, 25],
		'and again opens it to what it had',
	)
	assert.deepEqual(resizableAct([0, 75, 25], panels, 0, 'toggle', 5, none), [25, 50, 25], 'or to its default')
	assert.deepEqual(resizableAct([0, 75, 25], panels, 0, 'increase', 5, none), [15, 60, 25], 'an arrow that grows a collapsed panel opens it to its minimum')
	assert.deepEqual(resizableAct([0, 75, 25], panels, 0, 'decrease', 5, none), [0, 75, 25], 'and the other one does nothing')
	assert.deepEqual(resizableAct([25, 50, 25], panels, 1, 'toggle', 5, none), [25, 75, 0], 'with a non collapsible first panel the handle folds the next one')
	assert.deepEqual(resizableAct([25, 75, 0], panels, 1, 'decrease', 5, none), [25, 65, 10], 'and an arrow opens it back to its minimum')
	const fixed = [
		{ id: 'a', defaultSize: 50 },
		{ id: 'b', defaultSize: 50 },
	]
	assert.deepEqual(resizableAct([50, 50], fixed, 0, 'toggle', 5, none), [50, 50], 'nothing to fold')
})

test('the handle reports the size of the first panel and the smallest and largest it can take', () => {
	assert.deepEqual(resizableValues([25, 50, 25], panels, 0), { now: 25, min: 0, max: 40 }, 'a collapsible panel can go to nothing')
	assert.deepEqual(resizableValues([25, 50, 25], panels, 1), { now: 50, min: 20, max: 75 }, 'and the next one can be folded, so the panel takes the whole pair')
	assert.ok(resizableCollapsed(0) && resizableCollapsed(0.001) && !resizableCollapsed(1))
})

test('the grid template has a track of `fr` units per panel and a line between them', () => {
	assert.equal(resizableTemplate([25, 50, 25]), 'minmax(0, 25fr) var(--ui-resizable-handle-size) minmax(0, 50fr) var(--ui-resizable-handle-size) minmax(0, 25fr)')
	assert.equal(resizableTemplate([100]), 'minmax(0, 100fr)')
})

test('the stored sizes are only used if they are a valid layout for these panels', () => {
	assert.deepEqual(resizableParse('[30,45,25]', panels), [30, 45, 25])
	assert.deepEqual(resizableParse('[0,75,25]', panels), [0, 75, 25], 'a collapsed panel that may collapse')
	assert.equal(
		resizableParse('[0,40,60]', [
			{ id: 'a', defaultSize: 50 },
			{ id: 'b', defaultSize: 50 },
			{ id: 'c', defaultSize: 0 },
		]),
		undefined,
		'a collapsed panel that may not',
	)
	assert.equal(resizableParse('[10,65,25]', panels), undefined, 'under the minimum')
	assert.equal(resizableParse('[45,30,25]', panels), undefined, 'over the maximum')
	assert.equal(resizableParse('[30,45]', panels), undefined, 'wrong count')
	assert.equal(resizableParse('[30,45,30]', panels), undefined, 'does not add up')
	assert.equal(resizableParse('nope', panels), undefined)
	assert.equal(resizableParse('{"a":1}', panels), undefined)
	assert.equal(resizableParse(null, panels), undefined)
})

test('the panels are a grid of the panels and their handles, with the sizes in a template variable', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Resizable', `<Component bind:panels="${list}" class="mine" aria-label="Editor">${content}</Component>`)
	const root = html.match(/^<div[^>]*>/)[0]
	assert.match(root, /style="--ui-resizable-template: minmax\(0, 25fr\) var\(--ui-resizable-handle-size\) minmax\(0, 50fr\) var\(--ui-resizable-handle-size\) minmax\(0, 25fr\)"/)
	assert.match(root, /data-orientation="horizontal"/)
	assert.match(root, /aria-label="Editor"/, 'the attributes reach the root')
	for (const name of ['grid', 'grid-cols-(--ui-resizable-template)', 'mine']) assert.ok(root.includes(name), name)
	assert.equal([...html.matchAll(/data-panel="/g)].length, 3, 'a div per panel')
	assert.equal([...html.matchAll(/role="separator"/g)].length, 2, 'a handle between each pair')
	assert.match(html, /data-own="files"[^>]*>Files 25</, 'the snippet of a panel gets the panel and its size')
	assert.match(html, /data-panel-body="editor"[^>]*>Body of editor/, 'the others use the generic snippet')
	assert.match(html, /data-panel-body="preview"[^>]*>Body of preview/)
	assert.doesNotMatch(html, /data-collapsed/)
})

test('a handle is a window splitter: orientation, values, controls and a name; and it waits for the script to be focusable', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Resizable', `<Component bind:panels="${list}">${content}</Component>`)
	const handles = [...html.matchAll(/<div[^>]*role="separator"[^>]*>/g)].map((match) => match[0])
	assert.equal(handles.length, 2)
	const [first, second] = handles
	assert.match(first, /aria-orientation="vertical"/, 'panels side by side: the handle is a vertical line')
	assert.match(first, /aria-valuenow="25"/)
	assert.match(first, /aria-valuemin="0"/)
	assert.match(first, /aria-valuemax="40"/)
	assert.match(first, /aria-label="Redimensionar Archivos"/, 'the label of the panel, or its id')
	assert.match(second, /aria-label="Redimensionar editor"/)
	assert.match(second, /aria-valuenow="50"/)
	const ids = [...html.matchAll(/<div[^>]*\sid="([^"]+)"[^>]*data-panel="/g)].map((match) => match[1])
	assert.equal(ids.length, 3)
	assert.match(first, new RegExp(`aria-controls="${ids[0]} ${ids[1]}"`), 'it controls the two panels it separates')
	assert.match(second, new RegExp(`aria-controls="${ids[1]} ${ids[2]}"`))
	assert.doesNotMatch(first, /tabindex/, 'without the script it cannot be operated, so it is not a stop of Tab')
	assert.match(first, /cursor-col-resize/)
})

test('the model sets the sizes the server renders, a collapsed panel is inert, and vertical turns the axes', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Resizable', `<Component orientation="vertical" model:sizes="signal([0, 80, 20])" bind:panels="${list}" bind:grip="true" bind:step="10">${content}</Component>`)
	const root = html.match(/^<div[^>]*>/)[0]
	assert.match(root, /--ui-resizable-template: minmax\(0, 0fr\) var\(--ui-resizable-handle-size\) minmax\(0, 80fr\)/)
	assert.match(root, /data-orientation="vertical"/)
	assert.ok(root.includes('grid-rows-(--ui-resizable-template)'))
	assert.match(html, /<div(?=[^>]*data-collapsed="true")(?=[^>]*\sinert)[^>]*>/, 'a collapsed panel is inert: out of the tab order and of the accessibility tree')
	assert.equal([...html.matchAll(/\sinert/g)].length, 1, 'only the collapsed one')
	assert.match(html, /aria-orientation="horizontal"/, 'panels one above the other: the handle is a horizontal line')
	assert.match(html, /cursor-row-resize/)
	assert.match(html, /<span[^>]*aria-hidden="true"[^>]*class="[^"]*rounded-full/, 'the grip is decoration')
	const none = await renderComponent(context, 'Resizable', `<Component bind:panels="${list}" disabled>${content}</Component>`)
	assert.equal([...none.matchAll(/aria-disabled="true"/g)].length, 2)
	const single = await renderComponent(context, 'Resizable', `<Component bind:panels="[{ id: 'only', defaultSize: 100 }]">${content}</Component>`)
	assert.doesNotMatch(single, /role="separator"/, 'one panel has no handle')
})

test('the recipe is a grid with the line of the border, a grab area wider than the line, and the accent for the focus and the drag', () => {
	const horizontal = resizableTheme()
	assert.ok(horizontal.handle().includes('after:-inset-x-(--ui-resizable-hit-area)'))
	assert.ok(horizontal.handle().includes('bg-ui-border'))
	assert.ok(horizontal.handle().includes('touch-none'), 'a touch drag does not scroll the page')
	assert.ok(horizontal.handle().includes('data-[dragging=true]:bg-ui-accent'))
	assert.ok(horizontal.handle().includes('focus-visible:bg-ui-accent'))
	assert.ok(horizontal.panel().includes('min-w-0'))
	const vertical = resizableTheme({ orientation: 'vertical' })
	assert.ok(vertical.base().includes('grid-rows-(--ui-resizable-template)'))
	assert.ok(vertical.handle().includes('cursor-row-resize'))
})

test('ui.defaults.resizable accepts class, ui and orientation, and is validated', () => {
	validateDefaults({ resizable: { class: 'app-resizable', orientation: 'vertical', ui: { handle: 'app-handle' } } })
	assert.throws(() => validateDefaults({ resizable: { orientation: 'diagonal' } }), /orientation/)
	assert.throws(() => validateDefaults({ resizable: { ui: { nope: 'x' } } }), /nope/)
})
