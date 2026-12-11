import assert from 'node:assert/strict'
import test from 'node:test'

import { progressTheme } from '../dist/app/components/Progress/theme.js'
import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['Progress'], template, options)

/** The track and the bar of the markup: the first and the second <div>. */
function parts(html) {
	return { track: element(html, 'div'), bar: element(html.slice(html.indexOf('>') + 1), 'div') }
}

test('UIProgress with a value is a determinate progressbar: its range, its value and the width of its bar', async (context) => {
	const { track, bar } = parts(await page(context, '<UIProgress aria-label="Subida" bind:value="42" aria-valuetext="42 de 100" />'))
	assert.equal(track.attributes.role, 'progressbar')
	assert.equal(track.attributes['aria-valuemin'], '0')
	assert.equal(track.attributes['aria-valuemax'], '100')
	assert.equal(track.attributes['aria-valuenow'], '42')
	assert.equal(track.attributes['aria-valuetext'], '42 de 100')
	assert.equal(track.attributes['aria-label'], 'Subida')
	assert.equal(track.attributes['aria-busy'], undefined)
	assert.equal(bar.attributes.style, 'width: 42%')
	for (const name of ['relative', 'w-full', 'overflow-hidden', 'rounded-full', 'tone-primary', 'h-(--ui-progress-height)', 'bg-tone-4']) assert.ok(track.classes.includes(name), name)
	for (const name of ['h-full', 'rounded-full', 'bg-tone-9', 'transition-[width]', 'motion-reduce:transition-none']) assert.ok(bar.classes.includes(name), name)
})

test('UIProgress keeps the value inside 0 and max and ignores a max that is not positive', async (context) => {
	const check = async (attributes, now, width, max = '100') => {
		const { track, bar } = parts(await page(context, `<UIProgress aria-label="x" ${attributes} />`))
		assert.equal(track.attributes['aria-valuenow'], now, attributes)
		assert.equal(track.attributes['aria-valuemax'], max, attributes)
		assert.equal(bar.attributes.style, width, attributes)
	}
	await check('bind:value="150"', '100', 'width: 100%')
	await check('bind:value="-5"', '0', 'width: 0%')
	await check('bind:value="50" bind:max="200"', '50', 'width: 25%', '200')
	await check('bind:value="50" bind:max="0"', '50', 'width: 50%')
})

test('UIProgress without a value, or with one that is not a number, is indeterminate: busy, no value and a bar that slides', async (context) => {
	for (const attributes of ['', 'bind:value="Number.NaN"']) {
		const { track, bar } = parts(await page(context, `<UIProgress aria-labelledby="title" ${attributes} />`))
		assert.equal(track.attributes.role, 'progressbar')
		assert.equal(track.attributes['aria-valuenow'], undefined)
		assert.equal(track.attributes['aria-busy'], 'true')
		assert.equal(track.attributes['aria-labelledby'], 'title')
		assert.equal(bar.attributes.style, undefined)
		for (const name of ['w-(--ui-progress-indeterminate-width)', 'animate-[ui-progress-slide_var(--ui-progress-duration)_var(--ui-ease-in-out)_infinite]']) assert.ok(bar.classes.includes(name), name)
		for (const name of ['motion-reduce:animate-none', 'motion-reduce:w-full', 'motion-reduce:opacity-50']) assert.ok(bar.classes.includes(name), `${name}: it stands still with reduced motion`)
		assert.ok(!bar.classes.includes('transition-[width]'))
	}
})

test('UIProgress color, size and variant paint the track and the bar with the steps of the tone', async (context) => {
	const soft = parts(await page(context, '<UIProgress aria-label="x" bind:value="10" color="success" size="lg" variant="soft" />'))
	for (const name of ['tone-success', 'bg-tone-3', 'h-[calc(var(--ui-progress-height)*1.5)]']) assert.ok(soft.track.classes.includes(name), name)
	assert.ok(soft.bar.classes.includes('bg-tone-8'))
	const small = parts(await page(context, '<UIProgress aria-label="x" bind:value="10" size="sm" color="auto" />'))
	for (const name of ['tone-auto', 'h-[calc(var(--ui-progress-height)/2)]']) assert.ok(small.track.classes.includes(name), name)
})

test('UIProgress sends the other attributes to the track and merges class, ui.base and ui.indicator', async (context) => {
	const { track, bar } = parts(await page(context, '<UIProgress aria-label="x" bind:value="1" id="upload" class="mine" bind:ui="{ base: \'my-base\', indicator: \'my-bar\' }" />'))
	assert.equal(track.attributes.id, 'upload')
	for (const name of ['mine', 'my-base']) assert.ok(track.classes.includes(name), name)
	assert.ok(bar.classes.includes('my-bar'))
})

test('UIProgress thresholds take the color of the highest `at` the value reaches, and `color` is the fallback', async (context) => {
	const thresholds = "bind:thresholds=\"[{ at: 80, color: 'warning' }, { at: 100, color: 'danger' }, { at: 50, color: 'info' }]\""
	const classesOf = async (attributes) => parts(await page(context, `<UIProgress aria-label="x" ${thresholds} color="success" ${attributes} />`)).track.classes
	for (const [attributes, tone] of [
		['bind:value="10"', 'tone-success'],
		['bind:value="50"', 'tone-info'],
		['bind:value="90"', 'tone-warning'],
		['bind:value="100"', 'tone-danger'],
		['', 'tone-success'],
	]) {
		assert.ok((await classesOf(attributes)).includes(tone), `${attributes}: ${tone}`)
	}
})

test('the recipe has the slots base and indicator and the indeterminate variant is not a prop', () => {
	const { base, indicator } = progressTheme({ indeterminate: true })
	assert.ok(base().includes('overflow-hidden'))
	assert.ok(indicator().includes('animate-[ui-progress-slide_'))
	assert.ok(progressTheme().indicator().includes('transition-[width]'))
})

test('ui.defaults.progress gives color, size, variant, class and ui, the instance wins, and it is validated', async (context) => {
	const defaults = { progress: { color: 'info', size: 'sm', variant: 'soft', class: 'app-progress', ui: { indicator: 'app-bar' } } }
	validateDefaults(defaults)
	const themed = parts(await page(context, '<UIProgress aria-label="x" bind:value="5" />', { defaults }))
	for (const name of ['tone-info', 'bg-tone-3', 'app-progress']) assert.ok(themed.track.classes.includes(name), name)
	assert.ok(themed.bar.classes.includes('app-bar'))
	assert.ok(parts(await page(context, '<UIProgress aria-label="x" bind:value="5" color="danger" />', { defaults })).track.classes.includes('tone-danger'))
	assert.throws(() => validateDefaults({ progress: { size: 'xl' } }), /invalid defaults\.progress\.size/)
	assert.throws(() => validateDefaults({ progress: { indeterminate: true } }), /unknown option defaults\.progress\.indeterminate/)
})

test('UIProgress takes its accessible name from `label`, or from the loading text when it is indeterminate and unnamed', async (context) => {
	const attributesOf = async (attributes) => parts(await page(context, `<UIProgress ${attributes} />`)).track.attributes
	for (const [attributes, name] of [
		['label="Subida" bind:value="3"', 'Subida'],
		['label="Subida" aria-label="Otro" bind:value="3"', 'Subida'],
		['', 'Cargando'],
		['aria-label="Mío"', 'Mío'],
		['aria-labelledby="t"', undefined],
		['bind:value="3"', undefined],
	]) {
		assert.equal((await attributesOf(attributes))['aria-label'], name, attributes)
	}
})
