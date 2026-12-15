import assert from 'node:assert/strict'
import test from 'node:test'

import { themeToggleItems, themeToggleStatus } from '../dist/app/utils/theme-toggle.js'

/** The state of the core's `useThemeToggle()` that the helpers read. */
function toggleState(choice) {
	return { theme: { theme: { value: choice }, resolved: { value: choice } }, choices: ['light', 'dark'], system: { light: 'light', dark: 'dark' }, known: { value: true }, interactive: { value: false } }
}

// The icon of each choice shows while the theme of its tokens is the current one: `shows: "next"` moves the tokens one choice on.
test('shows="next" paints the icon of the theme a press moves to, and the name still says both themes', () => {
	const toggle = toggleState('light')
	const icons = (shows) => themeToggleItems(toggle, { shows }).map((item) => [item.name, item.icon])
	assert.deepEqual(icons(undefined), [
		['light', 'light system-light'],
		['dark', 'dark system-dark'],
	])
	assert.deepEqual(icons('next'), [
		['light', 'dark system-dark'],
		['dark', 'light system-light'],
	])
	const items = themeToggleItems(toggle, { shows: 'next' })
	assert.equal(themeToggleStatus(toggle, items, {}).label, 'Tema: claro. Cambiar a oscuro')
})
