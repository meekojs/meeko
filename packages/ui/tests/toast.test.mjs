import { createRoot } from '@meekojs/meeko'
import assert from 'node:assert/strict'
import test from 'node:test'

import { toastTheme } from '../dist/app/components/Toast/theme.js'
import { createToastManager, installToastPlugin, resolveToastMax, toastMax, useToast, useToastHost } from '../dist/app/composables/useToast.js'
import { resolveUIMessages } from '../dist/app/utils/messages.js'

function app(side = 'client') {
	const values = new Map()
	installToastPlugin({ side, provide: (key, value) => values.set(key, value) })
	return values
}

test('toast messages support both locales and partial overrides', () => {
	assert.equal(resolveUIMessages('en').feedback.close, 'Dismiss notification')
	assert.equal(resolveUIMessages('es').feedback.loading, 'Cargando')
	assert.deepEqual(resolveUIMessages('en', { messages: { en: { feedback: { close: 'Close' } } } }).feedback, { close: 'Close', empty: 'No results.', loading: 'Loading', failed: 'The content could not be loaded.', retry: 'Try again' })
})

test('toast state is isolated per app, IDs never repeat and host disposal clears entries', async () => {
	const { provide } = await import('@meekojs/meeko')
	const first = app()
	const second = app()
	createRoot((dispose) => {
		for (const [key, value] of first) provide(key, value)
		const host = useToastHost()
		const toast = useToast()
		const id = toast.add({ text: 'First', duration: 0 })
		assert.equal(host.entries.value.length, 1)
		toast.remove(id)
		assert.equal(host.entries.value.length, 0)
		assert.ok(toast.add({ text: 'Second' }) > id)
		createRoot((release) => {
			for (const [key, value] of second) provide(key, value)
			assert.equal(useToastHost().entries.value.length, 0)
			release()
		})
		dispose()
		assert.equal(host.entries.value.length, 0)
	})
})

test('SSR cannot enqueue browser notifications or leak them into another request', async () => {
	const { provide } = await import('@meekojs/meeko')
	createRoot((dispose) => {
		for (const [key, value] of app('server')) provide(key, value)
		assert.throws(() => useToast().add({ text: 'SSR' }), /browser/)
		assert.equal(useToastHost().entries.value.length, 0)
		dispose()
	})
})

test('add keeps surface, color and variant in the entry that the host paints, and entries do not share them', async () => {
	const { provide } = await import('@meekojs/meeko')
	createRoot((dispose) => {
		for (const [key, value] of app()) provide(key, value)
		const host = useToastHost()
		const toast = useToast()
		const plan = toast.add({ text: 'Plan', surface: '#7c3aed', color: 'danger', variant: 'soft', duration: 0 })
		const auto = toast.add({ text: 'Auto', color: 'auto', variant: 'solid' })
		toast.add({ text: 'Plain' })
		const [first, second, third] = host.entries.value
		assert.deepEqual(first, { text: 'Plan', surface: '#7c3aed', color: 'danger', variant: 'soft', duration: 0, id: plan })
		assert.deepEqual(second, { text: 'Auto', color: 'auto', variant: 'solid', id: auto })
		assert.equal(third.surface, undefined, 'without surface the entry carries none')
		dispose()
	})
})

test('past the maximum the oldest dismissible toast goes, persistent ones stay and the newest is never the one that goes', () => {
	assert.equal(toastMax, 5)
	const manager = createToastManager(3)
	const texts = () => manager.entries.value.map((entry) => entry.text)
	for (const text of ['a', 'b', 'c']) manager.add({ text })
	manager.add({ text: 'd' })
	assert.deepEqual(texts(), ['b', 'c', 'd'], 'the oldest goes')
	const pinned = createToastManager(3)
	pinned.add({ text: 'pinned', duration: 0 })
	for (const text of ['b', 'c', 'd']) pinned.add({ text })
	assert.deepEqual(
		pinned.entries.value.map((entry) => entry.text),
		['pinned', 'c', 'd'],
		'the persistent one is skipped',
	)
	const all = createToastManager(2)
	for (const text of ['a', 'b', 'c']) all.add({ text, duration: 0 })
	assert.equal(all.entries.value.length, 3, 'when every toast is persistent there is nothing to dismiss')
	assert.equal(createToastManager().entries.value.length, 0)
})

test('a toastMax resolves to the limit it asks for: 0 and Infinity lift it, a bad value is the default, a fraction rounds down', () => {
	const cases = [
		[undefined, 5],
		[3, 3],
		[2.9, 2],
		[0.4, 1],
		[0, Infinity],
		[Infinity, Infinity],
		[-1, 5],
		[Number.NaN, 5],
	]
	for (const [value, expected] of cases) assert.equal(resolveToastMax(value), expected, String(value))
})

test('lowering the limit trims the toasts in view at once, keeps the persistent ones and the newest, and a raise brings nothing back', () => {
	const manager = createToastManager(5)
	const texts = () => manager.entries.value.map((entry) => entry.text)
	manager.add({ text: 'pinned', duration: 0 })
	for (const text of ['b', 'c', 'd', 'e']) manager.add({ text })
	manager.setMax(3)
	assert.deepEqual(texts(), ['pinned', 'd', 'e'])
	manager.setMax(0)
	for (const text of ['f', 'g', 'h']) manager.add({ text })
	assert.equal(manager.entries.value.length, 6, 'no limit')
	manager.setMax(undefined)
	assert.equal(manager.entries.value.length, 5, 'the default again')
	manager.setMax(8)
	assert.equal(manager.entries.value.length, 5)
})

test('add keeps title, description and the text shortcut in the entry as they came', async () => {
	const { provide } = await import('@meekojs/meeko')
	createRoot((dispose) => {
		for (const [key, value] of app()) provide(key, value)
		const host = useToastHost()
		const toast = useToast()
		const cases = [
			{ title: 'Plan', description: 'Activo', color: 'success' },
			{ title: 'Solo título' },
			{ text: 'Atajo' },
			{ text: 'Atajo', title: 'Título' },
		]
		for (const props of cases) toast.add({ ...props, duration: 0 })
		assert.deepEqual(
			host.entries.value.map(({ id, ...entry }) => entry),
			cases.map((props) => ({ ...props, duration: 0 })),
		)
		dispose()
	})
})

test('the toast recipe has title and description slots, and bolds the title only when a description follows it', () => {
	const { message, title, description } = toastTheme()
	assert.ok(message() && title() && description())
	assert.ok(title().includes('[&:has(+p)]:font-semibold'))
	assert.ok(!description().includes('font-semibold'))
})
