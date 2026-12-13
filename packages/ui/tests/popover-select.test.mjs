import { createRoot, signal } from '@meekojs/meeko'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { popoverTheme as popover } from '../dist/app/components/Popover/theme.js'
import { createCombobox, defaultComboboxFilter, toggleSelection } from '../dist/app/utils/combobox.js'
import { createPopover, interestDelay, interestSource, listKeyTarget, normalizeText, popoverPlacement, typeaheadIndex, watchTriggerId } from '../dist/app/utils/popover.js'
import { groupOptions, sameOption, selectDisabled, selectLabel, selectValue } from '../dist/app/utils/select-options.js'
import { themeToggleItems, themeToggleKeyTarget, themeToggleMode, themeToggleStatus } from '../dist/app/utils/theme-toggle.js'

test('an unknown placement falls back to bottom-start, and the variants of popover place each one', () => {
	assert.equal(popoverPlacement('top-end'), 'top-end')
	assert.equal(popoverPlacement('sideways'), 'bottom-start')
	assert.equal(popoverPlacement(undefined), 'bottom-start')
	for (const [placement, area] of Object.entries({ top: 'top', 'top-start': 'top span-right', 'top-end': 'top span-left', bottom: 'bottom', 'bottom-start': 'bottom span-right', 'bottom-end': 'bottom span-left', left: 'left', 'left-start': 'left span-bottom', 'left-end': 'left span-top', right: 'right', 'right-start': 'right span-bottom', 'right-end': 'right span-top' })) {
		assert.ok(
			popover({ placement })
				.split(' ')
				.includes(`[position-area:${area.replace(' ', '_')}]`),
			placement,
		)
	}
})

test('only a hint carries interestfor, on the attributes of its trigger', () => {
	const trigger = (mode) => createRoot(() => createPopover({ mode }, signal(false), 'tip', () => {})).trigger.value
	assert.equal(trigger('hint').interestfor, 'tip-content')
	assert.equal(trigger('hint')['aria-describedby'], 'tip-content')
	assert.equal(trigger('auto').interestfor, undefined)
	assert.equal(trigger('manual').interestfor, undefined)
})

test('a trigger is a source of interest only if the browser would act on it', () => {
	const content = {}
	const element = (interestForElement, matches = true) => ({ interestForElement, matches: () => matches })
	assert.equal(interestSource(element(content), content), true)
	assert.equal(interestSource(element(content, false), content), false, 'a disabled button, a link without href or an SVG link report their target too')
	assert.equal(interestSource(element(null), content), false, 'a component that does not forward the attribute')
	assert.equal(interestSource(element({}), content), false, 'another target')
	assert.equal(interestSource(element(undefined), content), false, 'a <span>, or a browser without Interest Invokers')
})

test('a delay becomes a valid CSS time, with the value that setTimeout would wait', () => {
	assert.equal(interestDelay(undefined, 300), '300ms')
	assert.equal(interestDelay(0, 300), '0ms')
	assert.equal(interestDelay(120, 300), '120ms')
	assert.equal(interestDelay(-5, 300), '0ms', 'CSS rejects a negative time')
	assert.equal(interestDelay(Number.NaN, 300), '0ms')
	assert.equal(interestDelay(Number.POSITIVE_INFINITY, 300), '0ms')
})

/** A document that only knows its listeners, as many as `listen` would have added. */
function listeningDocument() {
	const listeners = new Map()
	return {
		addEventListener: (type, listener, capture) => {
			assert.equal(capture, true, 'in the capture phase, before the listeners of the element')
			listeners.set(type, [...(listeners.get(type) ?? []), listener])
		},
		removeEventListener: (type, listener) =>
			listeners.set(
				type,
				(listeners.get(type) ?? []).filter((known) => known !== listener),
			),
		count: (type) => (listeners.get(type) ?? []).length,
		fire: (type, target) => {
			for (const listener of listeners.get(type) ?? []) listener({ target })
		},
	}
}

test('a thousand tooltips share one pair of document listeners, gone with the last of them', () => {
	const document = listeningDocument()
	const releases = Array.from({ length: 1000 }, (_, index) => watchTriggerId(document, `tip-${index}`, () => {}))
	assert.equal(document.count('pointerover'), 1)
	assert.equal(document.count('focusin'), 1)
	for (const release of releases.slice(1)) release()
	assert.equal(document.count('pointerover'), 1, 'while one remains')
	releases[0]()
	assert.equal(document.count('pointerover'), 0)
	assert.equal(document.count('focusin'), 0)
	releases[0]()
	assert.equal(document.count('pointerover'), 0, 'releasing twice changes nothing')
	const again = watchTriggerId(document, 'tip-0', () => {})
	assert.equal(document.count('pointerover'), 1, 'and the next one starts over')
	const stale = watchTriggerId(document, 'tip-1', () => {})
	stale()
	stale()
	assert.equal(document.count('pointerover'), 1, 'a second release does not take the listeners of the others')
	again()
	assert.equal(document.count('pointerover'), 0)
})

test('the shared listener finds a trigger by the id of the target or of an ancestor, per document', () => {
	const first = listeningDocument()
	const second = listeningDocument()
	const calls = []
	const releases = [watchTriggerId(first, 'a', () => calls.push('a')), watchTriggerId(first, 'a', () => calls.push('a too')), watchTriggerId(first, 'b', () => calls.push('b')), watchTriggerId(second, 'a', () => calls.push('other document'))]
	assert.equal(first.count('pointerover'), 1)
	assert.equal(second.count('pointerover'), 1)
	const trigger = { id: 'a', parentElement: null }
	const inner = { id: '', parentElement: { id: 'unrelated', parentElement: trigger } }
	first.fire('pointerover', inner)
	assert.deepEqual(calls, ['a', 'a too'], 'from something inside it, both of the same trigger, only in that document')
	calls.length = 0
	first.fire('focusin', { id: 'b', parentElement: null })
	assert.deepEqual(calls, ['b'])
	calls.length = 0
	first.fire('pointerover', { id: 'none', parentElement: { id: '', parentElement: null } })
	assert.deepEqual(calls, [], 'nothing for an element without a tooltip')
	for (const release of releases) release()
	assert.equal(first.count('pointerover'), 0)
	assert.equal(second.count('pointerover'), 0)
})

test('importing the behavior of a popover touches no document, so the server can', async () => {
	const source = await readFile(new URL('../dist/app/utils/popover.js', import.meta.url), 'utf8')
	assert.equal(typeof globalThis.document, 'undefined', 'this test runs without a DOM')
	assert.equal(typeof watchTriggerId, 'function', 'and the module has loaded')
	assert.doesNotMatch(source, /globalThis\.document/)
})
test('menu keys and typeahead skip disabled items, ignore accents and cycle a repeated letter', () => {
	const skip = (index) => index === 1
	assert.equal(listKeyTarget('ArrowDown', 0, 3, skip), 2)
	assert.equal(listKeyTarget('ArrowDown', 2, 3, skip), 0, 'it wraps')
	assert.equal(listKeyTarget('ArrowDown', 2, 3, skip, false), 2, 'or not')
	assert.equal(listKeyTarget('ArrowUp', -1, 3), 2)
	assert.equal(
		listKeyTarget('Home', 2, 3, (index) => index === 0),
		1,
	)
	assert.equal(
		listKeyTarget('End', 0, 3, (index) => index === 2),
		1,
	)
	assert.equal(listKeyTarget('PageDown', 0, 30), 10)
	assert.equal(listKeyTarget('PageUp', 5, 30), 0)
	assert.equal(listKeyTarget('x', 0, 3), undefined)
	const labels = ['Rojo', 'Verde', 'Azul', 'Ámbar', 'Rosa']
	assert.equal(normalizeText('Ámbar Ñandú'), 'ambar nandu')
	assert.equal(typeaheadIndex(labels, 'a', 0), 2)
	assert.equal(typeaheadIndex(labels, 'a', 2), 3, 'the same letter again goes to the next')
	assert.equal(typeaheadIndex(labels, 'aa', 3), 2, 'a repeated letter cycles')
	assert.equal(typeaheadIndex(labels, 'ro', 0), 0, 'a longer prefix keeps the current item')
	assert.equal(typeaheadIndex(labels, 'ros', 0), 4)
	assert.equal(
		typeaheadIndex(labels, 'r', -1, (index) => index === 0),
		4,
	)
	assert.equal(typeaheadIndex(labels, 'z', 0), -1)
})

test('select helpers compare with by, label, group, filter without accents and respect max', () => {
	const ana = { id: 1, name: 'Ana', team: 'A' }
	assert.equal(selectLabel('x'), 'x')
	assert.equal(selectLabel(ana), 'Ana')
	assert.equal(selectLabel({ id: 1, name: 'n', label: 'L' }), 'L')
	assert.equal(selectLabel(ana, 'team'), 'A')
	assert.equal(
		selectLabel(ana, (user) => user.name.toUpperCase()),
		'ANA',
	)
	assert.ok(sameOption(ana, { id: 1, name: 'Otra' }, 'id'))
	assert.ok(!sameOption(ana, { id: 1, name: 'Ana' }), 'without by, identity')
	assert.ok(sameOption(ana, { id: 9, name: 'Ana' }, (a, b) => a.name === b.name))
	assert.equal(selectValue(ana, { by: 'id' }), '1')
	assert.equal(selectValue(2, {}), '2')
	assert.equal(selectValue(ana, {}), 'Ana')
	assert.ok(selectDisabled({ id: 2, name: 'B', disabled: true }))
	assert.ok(!selectDisabled(ana))
	assert.ok(selectDisabled(ana, (user) => user.id === 1))
	assert.deepEqual(defaultComboboxFilter(['Rojo', 'Ámbar', 'Verde'], ' AMB ', String), ['Ámbar'])
	const groups = groupOptions([ana, { id: 2, name: 'Bea', team: 'B', disabled: true }, { id: 3, name: 'Carla', team: 'A' }, { id: 4, name: 'Sin' }], { groupBy: 'team' }, 'list')
	assert.deepEqual(
		groups.map((group) => [group.name, group.id, group.entries.map((entry) => [entry.index, entry.id, entry.label, entry.disabled])]),
		[
			[
				'A',
				'list-g0',
				[
					[0, 'list-0', 'Ana', false],
					[1, 'list-1', 'Carla', false],
				],
			],
			['B', 'list-g1', [[2, 'list-2', 'Bea', true]]],
			[undefined, undefined, [[3, 'list-3', 'Sin', false]]],
		],
	)
	assert.deepEqual(toggleSelection(['a'], 'b', { multiple: false }), ['b'])
	assert.equal(toggleSelection(['a'], 'a', { multiple: false }), undefined)
	assert.deepEqual(toggleSelection(['a'], 'b', { multiple: true }), ['a', 'b'])
	assert.deepEqual(toggleSelection(['a', 'b'], 'a', { multiple: true }), ['b'])
	assert.equal(toggleSelection(['a', 'b'], 'c', { multiple: true, max: 2 }), undefined, 'max reached')
	assert.deepEqual(toggleSelection([ana], { id: 1, name: 'copia' }, { multiple: true, by: 'id' }), [])
})

/** A toggle state like the one `useThemeToggle()` returns. */
function toggleState(choice, { resolved = choice, known = true, interactive = false, choices = ['light', 'dark', 'system'], system = { light: 'light', dark: 'dark' } } = {}) {
	return { theme: { theme: { value: choice }, resolved: { value: resolved } }, choices, system, known: { value: known }, interactive: { value: interactive } }
}

test('the theme toggle cycles its list, names the current and next theme, and stays neutral while the choice is unknown', () => {
	assert.equal(themeToggleMode(undefined), 'cycle')
	assert.equal(themeToggleMode('select'), 'select')
	assert.throws(() => themeToggleMode('menu'), /mode must be "cycle" or "select"/)
	const toggle = toggleState('dark')
	const items = themeToggleItems(toggle, {})
	assert.deepEqual(
		items.map((item) => [item.name, item.label, item.icon]),
		[
			['light', 'Claro', 'light'],
			['dark', 'Oscuro', 'dark'],
			['system', 'Sistema', 'system'],
		],
	)
	// The same choices keep their list, so a new array of props writes nothing again.
	assert.equal(themeToggleItems(toggle, {}, items), items)
	assert.deepEqual(themeToggleStatus(toggle, items, {}), { next: 'system', label: 'Tema: oscuro. Cambiar a sistema', checked: 'dark', focused: undefined })
	// Without "system" in the list, the icons of its themes carry system-light and system-dark.
	const pair = themeToggleItems(toggle, { themes: ['light', 'dark'], labels: { light: 'Light' } })
	assert.deepEqual(
		pair.map((item) => [item.label, item.icon]),
		[
			['Light', 'light system-light'],
			['Oscuro', 'dark system-dark'],
		],
	)
	// "system" outside the list moves on from the theme it shows.
	assert.equal(themeToggleStatus(toggleState('system', { resolved: 'dark' }), pair, {}).next, 'light')
	assert.deepEqual(themeToggleStatus(toggleState('dark', { known: false }), items, { messages: { unknown: 'Switch theme' } }), { next: 'system', label: 'Switch theme', checked: undefined, focused: undefined })
	assert.equal(themeToggleStatus(toggleState('dark', { interactive: true }), items, {}).focused, 'dark')
	assert.equal(themeToggleStatus(toggle, items, { messages: { cycle: (current, next) => `${current} → ${next}` } }).label, 'Oscuro → Sistema')
	assert.throws(() => themeToggleItems(toggle, { themes: ['sepia'] }), /unknown theme "sepia"/)
	assert.throws(() => themeToggleItems(toggle, { themes: [] }), /at least one theme/)
	assert.equal(themeToggleKeyTarget('ArrowRight', 2, 3), 0)
	assert.equal(themeToggleKeyTarget('ArrowUp', 0, 3), 2)
	assert.equal(themeToggleKeyTarget('End', 0, 3), 2)
	assert.equal(themeToggleKeyTarget('Tab', 0, 3), undefined)
})

test('the arrow keys of the theme select are mirrored in a right-to-left document, and the vertical ones are not', () => {
	// [key, current, rtl, expected]
	const cases = [
		['ArrowRight', 0, false, 1],
		['ArrowLeft', 0, false, 2],
		['ArrowRight', 0, true, 2],
		['ArrowLeft', 0, true, 1],
		['ArrowDown', 0, true, 1],
		['ArrowUp', 0, true, 2],
	]
	for (const [key, current, rtl, expected] of cases) assert.equal(themeToggleKeyTarget(key, current, 3, rtl), expected, `${key} rtl=${rtl}`)
})

test('clearable shows its button only with a selection and clear empties a single or multiple select', () => {
	const run = (settings, initial) =>
		createRoot((dispose) => {
			const model = signal(initial)
			const emitted = []
			const select = createCombobox({ options: ['a', 'b'], ...settings }, model, 'id', (value) => emitted.push(value))
			const before = select.showClear.value
			select.open.value = true
			select.clear()
			const result = { before, after: select.showClear.value, value: model.value, emitted, open: select.open.value }
			dispose()
			return result
		})
	assert.deepEqual(run({ clearable: true }, 'a'), { before: true, after: false, value: null, emitted: [null], open: false })
	assert.deepEqual(run({ clearable: true, multiple: true }, ['a', 'b']), { before: true, after: false, value: [], emitted: [[]], open: false })
	assert.equal(run({ clearable: true }, null).before, false, 'nothing to clear')
	assert.equal(run({}, 'a').before, false, 'off by default')
	assert.equal(run({ clearable: true, disabled: true }, 'a').before, false, 'disabled')
	assert.deepEqual(run({}, 'a').emitted, [], 'clear does nothing without clearable')
})

test('creatable ends the list with an entry that creates what was typed, and choosing it emits the text without touching the model', () => {
	const run = (settings, typed) =>
		createRoot((dispose) => {
			const model = signal(null)
			const created = []
			const emitted = []
			const combobox = createCombobox({ options: ['Álvaro', 'Beatriz'], searchable: true, ...settings }, model, 'id', (value) => emitted.push(value), { create: (text) => created.push(text), label: (text) => `Crear «${text}»` })
			combobox.input({ currentTarget: { value: typed } })
			const labels = combobox.entries.value.map((entry) => entry.label)
			const status = combobox.status.value
			const last = combobox.entries.value.at(-1)
			if (last?.create) combobox.choose(last.index)
			const result = { labels, created, emitted, model: model.value, open: combobox.open.value, status }
			dispose()
			return result
		})
	const offered = run({ creatable: true }, 'Carla')
	assert.deepEqual(offered.labels, ['Crear «Carla»'], 'nothing matches: only the entry that creates')
	assert.deepEqual([offered.created, offered.emitted, offered.model, offered.open], [['Carla'], [], null, false])
	assert.deepEqual(offered.status, { state: 'empty' }, 'the entry is not a result')
	assert.deepEqual(run({ creatable: true }, 'ál').labels, ['Álvaro', 'Crear «ál»'], 'a partial match still offers it')
	assert.deepEqual(run({ creatable: true }, ' alvaro ').labels, ['Álvaro'], 'the very label, without accents or case, is not created twice')
	assert.deepEqual(run({}, 'Carla').labels, [], 'off by default')
	assert.deepEqual(run({ creatable: true, searchable: false }, 'Carla').labels, [], 'a list without search never offers it')
})
