import assert from 'node:assert/strict'
import test from 'node:test'

import { toggleTheme } from '../dist/app/theme/index.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

const buttonClasses = (props) => toggleTheme(props).split(' ')

test('UIToggle is a <button type="button"> that paints aria-pressed from its model, and reuses the recipe of UIButton', async (context) => {
	const html = await renderGroup(context, ['Toggle'], '<UIToggle model:pressed="on">Negrita</UIToggle><UIToggle>Suelto</UIToggle>', { script: 'const on = signal(true)' })
	const [pressed, idle] = tags(html, /^<button/)
	assert.equal(attribute(pressed, 'type'), 'button')
	assert.equal(attribute(pressed, 'aria-pressed'), 'true')
	assert.equal(attribute(idle, 'aria-pressed'), 'false')
	// No class of its own for the pressed state: it comes from the recipe, which reads aria-pressed.
	assert.deepEqual(classes(pressed), buttonClasses({}))
	assert.ok(
		classes(pressed).some((entry) => entry.includes('aria-pressed')),
		pressed,
	)
	assert.match(html, /Negrita/)
})

test('UIToggle is quiet by default (ghost, neutral) and takes variant, color and size like UIButton', async (context) => {
	const html = await renderGroup(context, ['Toggle'], '<UIToggle variant="solid" color="primary" size="lg">A</UIToggle>')
	assert.deepEqual(classes(tag(html, /^<button/)), buttonClasses({ variant: 'solid', color: 'primary', size: 'lg' }))
	assert.notDeepEqual(buttonClasses({ variant: 'solid', color: 'primary' }), buttonClasses({}))
})

test('UIToggle names an icon-only toggle with ariaLabel and keeps disabled and rest attributes', async (context) => {
	const html = await renderGroup(context, ['Toggle'], '<UIToggle iconOnly ariaLabel="Favorito" disabled id="fav"><UIIcon name="lucide:star" /></UIToggle>', { script: 'import * as UIIcon from "./Icon.meeko"' })
	const button = tag(html, /^<button/)
	assert.equal(attribute(button, 'aria-label'), 'Favorito')
	assert.equal(attribute(button, 'id'), 'fav')
	assert.match(button, /\sdisabled/)
})

test('ui.defaults.toggle sets the look of every UIToggle and its variants are validated', async (context) => {
	const defaults = { toggle: { variant: 'soft', color: 'primary', class: 'mine' } }
	assert.doesNotThrow(() => validateDefaults(defaults))
	const html = await renderGroup(context, ['Toggle'], '<UIToggle>A</UIToggle>', { defaults })
	const button = classes(tag(html, /^<button/))
	assert.ok(button.includes('mine'))
	assert.deepEqual(
		button.filter((entry) => entry !== 'mine'),
		buttonClasses({ variant: 'soft', color: 'primary' }),
	)
	assert.throws(() => validateDefaults({ toggle: { variant: 'nope' } }))
})
