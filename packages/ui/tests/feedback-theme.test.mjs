import assert from 'node:assert/strict'
import test from 'node:test'

import { alertTheme } from '../dist/app/components/Alert/theme.js'
import { avatarTheme } from '../dist/app/components/Avatar/theme.js'
import { badgeTheme } from '../dist/app/components/Badge/theme.js'
import { menuTheme } from '../dist/app/components/Menu/theme.js'
import { sparklineTheme } from '../dist/app/components/Sparkline/theme.js'
import { toastTheme } from '../dist/app/components/Toast/theme.js'
import { variants as catalog } from '../dist/app/theme/base/variants.js'

const colors = ['primary', 'secondary', 'neutral', 'success', 'info', 'warning', 'danger']

/** The classes of the catalog for a pair, without the pointer states that a static element drops: the treatment on the tone of the color. */
const still = (color, variant) => [
	...catalog.variant[variant].split(' ').filter((name) => !name.startsWith('not-disabled:')),
	`tone-${color}`,
]

const classes = (value) => value.split(' ')

test('every pair of variant and color of UIBadge and UIAvatar paints with the catalog, without the pointer states', () => {
	// `auto` is a color like the others: the tone of the accent of the surface the chip is on, which it does not establish.
	for (const [recipe, variants] of [
		[badgeTheme, ['soft', 'solid', 'surface', 'outline']],
		[avatarTheme, ['soft', 'solid', 'surface', 'outline']],
	]) {
		for (const variant of variants) {
			for (const color of [...colors, 'auto']) {
				if (recipe === badgeTheme && variant === 'soft' && color === 'neutral') continue
				const base = classes(recipe({ variant, color }).base())
				for (const name of still(color, variant)) assert.ok(base.includes(name), `${variant} ${color}: ${name} in ${base.join(' ')}`)
				assert.ok(!base.some((name) => name.startsWith('not-disabled:')), `${variant} ${color} does not react to the pointer`)
			}
		}
	}
})

test('UIBadge is a neutral soft pill by default, with the tokens of its context and the border it always had', () => {
	const base = classes(badgeTheme().base())
	for (const name of ['border-ui-border', 'bg-ui-control', 'text-ui-muted', 'rounded-full', 'text-xs', 'leading-snug']) assert.ok(base.includes(name), name)
	for (const name of ['border-transparent', 'bg-tone-3', 'text-tone-11']) assert.ok(!base.includes(name), `${name} gives way to the semantic tokens`)
	// The old tones are the soft pairs: `accent` is primary.
	assert.deepEqual(
		classes(badgeTheme({ color: 'primary' }).base()).filter((name) => /^(?:(?:bg|text|border)-tone|tone)-/.test(name)),
		['bg-tone-3', 'text-tone-11', 'tone-primary'],
	)
	assert.ok(classes(badgeTheme({ radius: 'sm' }).base()).includes('rounded-sm') && !classes(badgeTheme({ radius: 'sm' }).base()).includes('rounded-full'))
})

test('the class of the consumer wins over the classes of the recipes it conflicts with', () => {
	const badge = classes(badgeTheme({ variant: 'solid', color: 'danger' }).base({ class: 'bg-amber-500 rounded-none' }))
	assert.ok(badge.includes('bg-amber-500') && !badge.includes('bg-tone-9') && badge.includes('text-tone-contrast') && badge.includes('tone-danger'), badge.join(' '))
	assert.ok(badge.includes('rounded-none') && !badge.includes('rounded-full'), badge.join(' '))
	const alert = classes(alertTheme({ color: 'warning' }).base({ class: 'border-red-500 p-2' }))
	assert.ok(alert.includes('border-red-500') && !alert.includes('border-tone-7') && alert.includes('bg-tone-3') && alert.includes('tone-warning'), alert.join(' '))
	assert.ok(alert.includes('p-2') && !alert.includes('p-4'), alert.join(' '))
	const avatar = classes(avatarTheme().base({ class: 'bg-white text-black' }))
	assert.ok(avatar.includes('bg-white') && !avatar.includes('bg-tone-3') && avatar.includes('text-black') && !avatar.includes('text-tone-11'), avatar.join(' '))
	const line = classes(sparklineTheme({ color: 'info' }).base({ class: 'text-amber-500' }))
	assert.ok(line.includes('text-amber-500') && !line.includes('text-info-11'), line.join(' '))
})

test('UIAlert and UIToast are soft by default, with the border of step 7, and neutral is the surface of the page', () => {
	for (const color of colors.filter((name) => name !== 'neutral')) {
		for (const recipe of [alertTheme, toastTheme]) {
			const base = classes(recipe({ color }).base())
			for (const name of ['bg-tone-3', 'text-tone-11', 'border-tone-7', `tone-${color}`]) assert.ok(base.includes(name), `${color}: ${name}`)
			assert.ok(!base.includes('border-transparent') && !base.some((name) => name.startsWith('not-disabled:')), base.join(' '))
		}
	}
	const alert = classes(alertTheme().base())
	for (const name of ['ui-surface-neutral', 'border-ui-border', 'bg-ui-surface', 'text-ui-foreground']) assert.ok(alert.includes(name), name)
	const toast = classes(toastTheme().base())
	for (const name of ['ui-surface-raised', 'border-ui-border', 'bg-ui-surface', 'text-ui-foreground']) assert.ok(toast.includes(name), name)
	assert.ok(!toast.includes('ui-surface-neutral'))
	// The other treatments come from the catalog.
	for (const variant of ['surface', 'outline', 'solid']) {
		const base = classes(alertTheme({ variant, color: 'danger' }).base())
		for (const name of still('danger', variant)) assert.ok(base.includes(name), `${variant}: ${name}`)
	}
	assert.ok(classes(alertTheme({ variant: 'solid', color: 'danger' }).dismiss()).includes('hover:bg-gray-a4'), 'the close button of a solid keeps its contrast')
})

test('UISparkline paints step 11 of the tone of its color, the muted text when neutral, and the current color without one', () => {
	for (const color of colors.filter((name) => name !== 'neutral')) {
		const base = classes(sparklineTheme({ color }).base())
		assert.ok(base.includes(`tone-${color}`) && base.includes('text-tone-11'), color)
	}
	assert.ok(classes(sparklineTheme({ color: 'neutral' }).base()).includes('text-ui-muted'))
	// `auto` is the accent of the surface the line is on.
	const auto = classes(sparklineTheme({ color: 'auto' }).base())
	assert.ok(auto.includes('tone-auto') && auto.includes('text-tone-11'), 'auto')
	assert.ok(
		!sparklineTheme()
			.base()
			.split(' ')
			.some((name) => name.startsWith('text-')),
		'without a color, currentColor',
	)
})

test('a danger item of UIMenu has the danger text and its soft background under the pointer and the focus', () => {
	const item = classes(menuTheme().item({ color: 'danger' }))
	for (const name of ['tone-danger', 'text-tone-11', 'not-aria-disabled:hover:bg-tone-3', 'not-aria-disabled:focus:bg-tone-3']) assert.ok(item.includes(name), name)
	assert.ok(!classes(menuTheme().item()).includes('text-tone-11'))
})
