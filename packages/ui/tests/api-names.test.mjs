import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, hydrateGroup, renderGroup, tag } from './helpers/group-render.mjs'

// The same behavior has one name in every component: `close`, `openDelay` and `label` (the accessible name).

/** Hydrates `template` with a `log` signal that the handlers of the page write to, and gives the log as a plain array. */
async function hydrate(context, components, template) {
	const { root, release } = await hydrateGroup(context, components, template, {
		script: 'const log = signal<string[]>([]); const open = signal(true); globalThis.apiNames = { log, open }',
		attach: true,
	})
	context.after(release)
	return { root, log: () => globalThis.apiNames.log.value, open: globalThis.apiNames.open }
}

const tick = () => new Promise((resolve) => setTimeout(resolve))

test('UIModal emits close with the reason of the closing', async (context) => {
	const { root, log } = await hydrate(context, ['Modal'], '<UIModal title="Aviso" model="open" on:close="(reason) => log.value = [...log.value, \'close:\' + reason]">Hola</UIModal>')
	root.querySelector('button[aria-label]').click()
	await tick()
	assert.deepEqual(log(), ['close:button'])
})

// [component, template of the closing control]: every popover-based component says when it closes with `close`.
const closable = [
	['Popover', '<UIPopover model="open" on:close="() => log.value = [...log.value, \'close\']"><snippet name="trigger">Abrir</snippet>Contenido</UIPopover>'],
	['Tooltip', '<UITooltip model="open" text="Ayuda" on:close="() => log.value = [...log.value, \'close\']"><snippet name="trigger">?</snippet></UITooltip>'],
	['HoverCard', '<UIHoverCard model="open" on:close="() => log.value = [...log.value, \'close\']"><snippet name="trigger">@ana</snippet>Perfil</UIHoverCard>'],
	['Menu', '<UIMenu model="open" bind:items="[{ label: \'Renombrar\' }]" on:close="() => log.value = [...log.value, \'close\']" />'],
]

for (const [name, template] of closable) {
	test(`UI${name} emits close when it closes, and not when it opens`, async (context) => {
		const { root, log } = await hydrate(context, [...new Set([name, 'Popover', 'Icon'])], template)
		const content = root.querySelector('[data-meeko-popover]')
		// A test DOM has no popover: the `toggle` that the browser dispatches is dispatched here.
		const toggled = (newState) => content.dispatchEvent(Object.assign(new content.ownerDocument.defaultView.Event('toggle'), { newState }))
		toggled('closed')
		assert.deepEqual(log(), ['close'])
		toggled('open')
		assert.deepEqual(log(), ['close'], 'opening is not closing')
	})
}

/** Hydrates a hint and counts how many times it is shown after the pointer is 100 ms on its trigger (timers are mocked). */
async function shownAfterHover(context, components, template) {
	const { root } = await hydrate(context, components, template)
	const content = root.querySelector('[data-meeko-popover]')
	let shown = 0
	content.showPopover = () => (shown += 1)
	context.mock.timers.enable({ apis: ['setTimeout'] })
	root.querySelector('button').dispatchEvent(new content.ownerDocument.defaultView.Event('pointerenter'))
	context.mock.timers.tick(100)
	return shown
}

// [component, attributes, shown after 100 ms]: the default is longer than 100 ms.
const delays = [
	['Popover', 'mode="hint"', 0],
	['Popover', 'mode="hint" bind:openDelay="20"', 1],
	['Tooltip', 'text="Ayuda"', 0],
	['Tooltip', 'text="Ayuda" bind:openDelay="20"', 1],
	['HoverCard', '', 0],
	['HoverCard', 'bind:openDelay="20"', 1],
]

for (const [name, attributes, expected] of delays) {
	test(`UI${name} ${attributes || 'without delays'} is shown ${expected} time(s) after 100 ms of hover`, async (context) => {
		const template = `<UI${name} ${attributes}><snippet name="trigger">Abrir</snippet>Contenido</UI${name}>`
		assert.equal(await shownAfterHover(context, [...new Set([name, 'Popover'])], template), expected)
	})
}

// [component, tag that carries the name, attributes that make the component valid]: `label` is the accessible name, and
// `ariaLabel`, its old name, keeps working until 3.0 and loses when both are given.
const accessibleNames = [
	['Button', /^<button/, 'iconOnly'],
	['Toggle', /^<button/, 'iconOnly'],
	['Link', /^<a/, 'href="/about"'],
	['Container', /^<nav/, 'as="nav"'],
	['SegmentedControl', /^<fieldset/, 'name="range" bind:options="[{ value: \'7\', label: \'7 días\' }]"'],
]

for (const [name, element, attributes] of accessibleNames) {
	test(`UI${name} takes its accessible name from label, and from ariaLabel as before`, async (context) => {
		const nameOf = async (given) => {
			const html = await renderGroup(context, [name], `<UI${name} ${attributes} ${given}>Texto</UI${name}>`)
			return attribute(tag(html, element), 'aria-label')
		}
		assert.equal(await nameOf('label="Nuevo"'), 'Nuevo')
		assert.equal(await nameOf('ariaLabel="Antiguo"'), 'Antiguo')
		assert.equal(await nameOf('label="Nuevo" ariaLabel="Antiguo"'), 'Nuevo')
	})
}

// [component, template with `ui` and the old `triggerClass`]: every component with a trigger of its own classes it with `ui.trigger`.
const classedTriggers = [
	['HoverCard', ['HoverCard', 'Popover'], '<UIHoverCard bind:ui="{ trigger: \'ui-slot\', base: \'ui-base\' }" triggerClass="old-prop"><snippet name="trigger">@ana</snippet>Perfil</UIHoverCard>'],
	['Popover', ['Popover'], '<UIPopover bind:ui="{ trigger: \'ui-slot\', base: \'ui-base\' }" triggerClass="old-prop"><snippet name="trigger">Abrir</snippet>Contenido</UIPopover>'],
	['Tooltip', ['Tooltip', 'Popover'], '<UITooltip text="Ayuda" bind:ui="{ trigger: \'ui-slot\', base: \'ui-base\' }" triggerClass="old-prop"><snippet name="trigger">?</snippet></UITooltip>'],
]

for (const [name, components, template] of classedTriggers) {
	test(`UI${name} classes its trigger with ui.trigger, and with triggerClass as before`, async (context) => {
		const html = await renderGroup(context, components, template)
		const trigger = tag(html, /^<button/)
		assert.deepEqual(
			['ui-slot', 'old-prop'].filter((value) => attribute(trigger, 'class').split(' ').includes(value)),
			['ui-slot', 'old-prop'],
		)
		// `base` is the content: the element with `popover`, the one that `class` already reaches.
		assert.ok(
			attribute(tag(html, /data-meeko-popover[ =>]/), 'class')
				.split(' ')
				.includes('ui-base'),
		)
	})
}
