import assert from 'node:assert/strict'
import test from 'node:test'

import { buttonGroupTheme } from '../dist/app/theme/index.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, renderGroup, tag } from './helpers/group-render.mjs'

const joined = (value) => ({
	rounded: value.includes('rounded-s-none') && value.includes('rounded-e-none'),
	overlap: value.includes('-ms-px'),
})

test('UIButtonGroup is a role="group" that joins its children with the classes of its recipe, and the children are not touched', async (context) => {
	const html = await renderGroup(context, ['ButtonGroup'], '<UIButtonGroup label="Paginación"><button>Anterior</button><button>Siguiente</button></UIButtonGroup>')
	const group = tag(html, /^<div/)
	assert.equal(attribute(group, 'role'), 'group')
	assert.equal(attribute(group, 'aria-label'), 'Paginación')
	assert.deepEqual(classes(group), buttonGroupTheme({}).replaceAll('&', '&amp;').replaceAll('>', '&gt;').split(' '))
	const value = buttonGroupTheme({})
	assert.ok(value.includes('flex-row'))
	assert.deepEqual(joined(value.replaceAll('&gt;', '>')), { rounded: true, overlap: true })
	// The children keep their markup: the group does not add classes or attributes to them.
	assert.match(html, /<button>Anterior<\/button><button>Siguiente<\/button>/)
})

test('UIButtonGroup stacks with orientation="vertical" and draws the divider only with `divided`', () => {
	const vertical = buttonGroupTheme({ orientation: 'vertical' })
	assert.ok(vertical.includes('flex-col'))
	assert.ok(vertical.includes('-mt-px'))
	assert.ok(!vertical.includes('-ms-px'))
	assert.ok(!buttonGroupTheme({}).includes('color-mix'))
	assert.ok(buttonGroupTheme({ divided: true }).includes('border-s-[color-mix'))
	assert.ok(buttonGroupTheme({ divided: true, orientation: 'vertical' }).includes('border-t-[color-mix'))
})

test('the recipe leaves out popovers and screen-reader parts, and raises the child that has the focus', () => {
	const value = buttonGroupTheme({})
	assert.ok(value.includes(':not([popover],.sr-only)'))
	assert.ok(value.includes('focus-within]:z-20'))
	assert.ok(value.includes('hover]:z-10'))
})

test('UIButtonGroup takes labelledBy, class and rest attributes, and ui.defaults.buttonGroup', async (context) => {
	assert.doesNotThrow(() => validateDefaults({ buttonGroup: { class: 'mine' } }))
	const html = await renderGroup(context, ['ButtonGroup'], '<UIButtonGroup labelledBy="title" class="own" id="g"><button>A</button></UIButtonGroup>', { defaults: { buttonGroup: { class: 'mine' } } })
	const group = tag(html, /^<div/)
	assert.equal(attribute(group, 'aria-labelledby'), 'title')
	assert.equal(attribute(group, 'id'), 'g')
	assert.ok(classes(group).includes('own'))
	assert.ok(classes(group).includes('mine'))
})
