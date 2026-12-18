import assert from 'node:assert/strict'
import test from 'node:test'

import { buttonTheme } from '../dist/app/components/Button/theme.js'
import { cardTheme } from '../dist/app/components/Card/theme.js'
import { menuTheme } from '../dist/app/components/Menu/theme.js'
import { popoverTheme } from '../dist/app/components/Popover/theme.js'
import { statTheme } from '../dist/app/components/Stat/theme.js'
import { tableTheme } from '../dist/app/components/Table/theme.js'
import { toggleGroupTheme } from '../dist/app/components/ToggleGroup/theme.js'

/** Every `var(--ui-<family>-*, fallback)` keeps the value of the recipe when the app declares nothing. */
test('UICard reads --ui-card-* with the recipe as the fallback', () => {
	for (const [padding, token] of [
		['none', 'space-0'],
		['sm', 'space-3'],
		['md', 'space-5'],
		['lg', 'space-6'],
	]) {
		assert.match(cardTheme({ padding }).base(), new RegExp(`\\[--card-padding:var\\(--ui-card-padding,var\\(--ui-${token}\\)\\)\\]`))
	}
	assert.match(cardTheme().header(), /var\(--ui-card-title-size,var\(--ui-font-size-xl\)\)/)
	assert.match(cardTheme().header(), /var\(--ui-card-header-gap,var\(--ui-space-1-5\)\)/)
	assert.match(cardTheme().description(), /var\(--ui-card-description-size,var\(--ui-font-size-md\)\)/)
})

test('UIStat reads --ui-stat-* with the recipe as the fallback', () => {
	const slots = statTheme()
	assert.match(slots.value(), /var\(--ui-stat-value-size,var\(--ui-font-size-2xl\)\)/)
	assert.match(slots.value(), /var\(--ui-stat-value-weight,var\(--ui-font-weight-semibold\)\)/)
	assert.match(slots.label(), /var\(--ui-stat-label-size,var\(--ui-font-size-sm\)\)/)
	assert.match(slots.detail(), /var\(--ui-stat-detail-size,var\(--ui-font-size-sm\)\)/)
	assert.match(slots.base(), /gap-\[var\(--ui-stat-gap,var\(--ui-space-1\)\)\]/)
})

test('UITable reads --ui-table-* and density gives the fallback of the padding', () => {
	const expected = { compact: ['2', '1'], normal: ['3', '2'], comfortable: ['3', '4'] }
	for (const [density, [x, y]] of Object.entries(expected)) {
		for (const slot of ['headerCell', 'cell', 'footerCell']) {
			const classes = tableTheme({ density })[slot]()
			assert.match(classes, new RegExp(`px-\\[var\\(--ui-table-cell-padding-x,var\\(--ui-space-${x}\\)\\)\\]`))
			assert.match(classes, new RegExp(`py-\\[var\\(--ui-table-cell-padding-y,var\\(--ui-space-${y}\\)\\)\\]`))
		}
	}
	assert.match(tableTheme().table(), /var\(--ui-table-font-size,var\(--ui-font-size-md\)\)/)
	assert.match(tableTheme().headerCell(), /var\(--ui-table-header-background,transparent\)/)
	assert.match(tableTheme().headerCell(), /var\(--ui-table-header-color,var\(--ui-foreground-muted\)\)/)
	assert.match(tableTheme().footerCell(), /var\(--ui-table-footer-background,transparent\)/)
})

test('UIButton reads --ui-button-text-transform and --ui-button-tracking', () => {
	const base = buttonTheme()
	assert.match(base, /\[letter-spacing:var\(--ui-button-tracking,var\(--ui-tracking-snug\)\)\]/)
	assert.match(base, /\[text-transform:var\(--ui-button-text-transform,none\)\]/)
})

test('UIMenu reads --ui-menu-* and its panel reads --ui-menu-min-width', () => {
	assert.match(popoverTheme({ role: 'menu' }), /min-w-\[var\(--ui-menu-min-width,var\(--ui-page-aside-width\)\)\]/)
	assert.match(menuTheme().item(), /var\(--ui-menu-gap,var\(--ui-space-2\)\)/)
	assert.match(menuTheme().item(), /var\(--ui-menu-font-size,inherit\)/)
	assert.match(menuTheme().icon(), /var\(--ui-menu-icon-color,inherit\)/)
})

test('UIToggleGroup underline reads --ui-toggle-group-gap; the joined looks do not', () => {
	assert.match(toggleGroupTheme({ variant: 'underline' }).base(), /gap-\[var\(--ui-toggle-group-gap,var\(--ui-space-1\)\)\]/)
	assert.doesNotMatch(toggleGroupTheme({ variant: 'outline' }).base(), /ui-toggle-group-gap/)
})
