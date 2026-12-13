import assert from 'node:assert/strict'
import test from 'node:test'

import { iconPath, icons } from '../dist/app/utils/icons.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template) => render(context, ['Icon', 'Popover', 'Menu'], template)
const paths = (html) => [...html.matchAll(/<path d="([^"]*)"/g)].map(([, d]) => d)

test('UIMenu: the icon of an item is a name of the package or a stroke, and a name of a collection draws nothing', async (context) => {
	const items = `[{ label: 'A', icon: 'close' }, { label: 'B', icon: 'M2 2h4' }, { label: 'C', icon: 'lucide:pencil' }]`
	const html = await page(context, `<UIMenu open bind:items="${items}" />`)
	const drawn = paths(html)
	assert.ok(drawn.includes(icons.close) && drawn.includes('M2 2h4'))
	assert.ok(!drawn.includes('lucide:pencil'), 'a name is not a stroke: no broken <path>')
})

test('UIMenu: the icon snippet paints the icon of each item that has one', async (context) => {
	const html = await page(context, `<UIMenu open bind:items="[{ label: 'Editar', icon: 'lucide:pencil' }, { label: 'Sin icono' }]"><snippet name="icon" params="item"><i bind:data-icon="item.icon"></i></snippet></UIMenu>`)
	assert.equal([...html.matchAll(/<i data-icon="([^"]*)"/g)].map(([, name]) => name).join(), 'lucide:pencil')
	assert.ok(!paths(html).includes('lucide:pencil'))
})

test('UIMenu and UIPopover: tooltip puts a hint over the trigger without taking its popover attributes', async (context) => {
	const menu = element(await page(context, `<UIMenu tooltip="Más acciones" tooltipPlacement="bottom" bind:items="[{ label: 'A' }]" />`), 'button')
	const html = await page(context, `<UIPopover tooltip="Filtros"><snippet name="trigger">Filtrar</snippet>Contenido</UIPopover>`)
	const popover = element(html, 'button')
	for (const trigger of [menu, popover]) {
		assert.ok(trigger.attributes['aria-describedby'] && trigger.attributes.interestfor, 'the trigger carries the attributes of the hint')
		assert.ok(trigger.attributes.popovertarget && trigger.attributes['aria-expanded'], 'and keeps those of the popover')
	}
	assert.match(html, new RegExp(`<span[^>]*id="${popover.attributes.interestfor}"[^>]*>Filtros</span>`))
	const plain = element(await page(context, `<UIPopover><snippet name="trigger">Filtrar</snippet>Contenido</UIPopover>`), 'button')
	assert.equal(plain.attributes['aria-describedby'], undefined, 'without `tooltip` there is no hint')
})

test('iconPath: a name of the package gives its stroke, a stroke goes as it is and anything else draws nothing', () => {
	for (const [icon, expected] of [
		['close', icons.close],
		['M8 3v10M3 8h10', 'M8 3v10M3 8h10'],
		['m3.5 8.5 3 3 6-7', 'm3.5 8.5 3 3 6-7'],
		['M 2 2h4', 'M 2 2h4'],
		['M-1.5 2h4', 'M-1.5 2h4'],
		['menuu', undefined],
		['menu2', undefined],
		['pencil', undefined],
		['lucide:pencil', undefined],
		['M', undefined],
		['', undefined],
		[undefined, undefined],
	])
		assert.equal(iconPath(icon, 'UIMenu'), expected, String(icon))
})
