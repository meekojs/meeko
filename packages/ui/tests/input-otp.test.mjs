import assert from 'node:assert/strict'
import test from 'node:test'

import { inputOtpTheme } from '../dist/app/components/InputOTP/theme.js'
import { otpAccepts, otpClean, otpClickSelection, otpGroups, otpInputMode, otpLength, otpNativePattern, otpPaste, otpSelection, otpSlotAt } from '../dist/app/utils/input-otp.js'
import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'
import { renderComponent } from './helpers/render-ssr.mjs'

const page = (context, template, options) => render(context, ['InputOTP'], template, options)
const count = (html, pattern) => [...html.matchAll(pattern)].length

test('a code accepts the characters of its type, or of its pattern, and cleans what is typed or dropped', () => {
	const digits = otpAccepts('numeric')
	assert.ok(digits('7'))
	assert.ok(!digits('a'))
	assert.ok(!digits(' '))
	assert.ok(!digits('٣'), 'only 0 to 9, not other digits')
	const letters = otpAccepts('alphanumeric')
	assert.ok(letters('a') && letters('Z') && letters('4'))
	assert.ok(!letters('-'))
	const custom = otpAccepts('numeric', '[A-F0-9]')
	assert.ok(custom('F') && custom('3'))
	assert.ok(!custom('G'))
	assert.ok(otpAccepts('numeric', '[')('4'), 'a pattern that is not an expression falls back to the type')
	assert.equal(otpClean('12a 3-4b56789', digits, 6), '123456')
	assert.equal(otpClean('12', digits, 6), '12')
	assert.equal(otpClean('', digits, 6), '')
})

test('the native input gets a pattern of the whole code and the keyboard of its type', () => {
	assert.equal(otpNativePattern(6), '[0-9]{6}')
	assert.equal(otpNativePattern(4, 'alphanumeric'), '[A-Za-z0-9]{4}')
	assert.equal(otpNativePattern(6, 'numeric', '[A-Z0-9]'), '[A-Z0-9]{6}')
	assert.equal(otpNativePattern(6, 'numeric', '('), '[0-9]{6}', 'an invalid pattern is ignored')
	assert.equal(otpInputMode('numeric'), 'numeric')
	assert.equal(otpInputMode('alphanumeric'), 'text')
})

test('a pasted code is cleaned before it is cut, replaces the whole value when it is complete and goes at the selection otherwise', () => {
	const digits = otpAccepts('numeric')
	assert.deepEqual(otpPaste('', '123-456', 0, 0, 6, digits), { value: '123456', caret: 6 }, 'the dash does not eat a digit of the six')
	assert.deepEqual(otpPaste('12', ' 987 654 ', 2, 2, 6, digits), { value: '987654', caret: 6 }, 'a whole code replaces what was there')
	assert.deepEqual(otpPaste('1234', '99', 4, 4, 6, digits), { value: '123499', caret: 6 })
	assert.deepEqual(otpPaste('1234', '9', 1, 3, 6, digits), { value: '194', caret: 2 }, 'it goes in place of the selection')
	assert.deepEqual(otpPaste('1234', '77', 2, 2, 6, digits), { value: '127734', caret: 4 })
	assert.deepEqual(otpPaste('12', 'abc', 2, 2, 6, digits), { value: '12', caret: 2 }, 'nothing acceptable, nothing changes')
	assert.deepEqual(otpPaste('1234', '5678', 4, 4, 6, digits), { value: '123456', caret: 6 }, 'what does not fit is cut')
})

test('the slots are grouped by `groups`, and the leftover ones make a last group', () => {
	assert.deepEqual(
		otpGroups(6).map((group) => group.slots.length),
		[6],
	)
	assert.deepEqual(
		otpGroups(6, [3, 3]).map((group) => [group.start, group.slots]),
		[
			[0, [0, 1, 2]],
			[3, [3, 4, 5]],
		],
	)
	assert.deepEqual(
		otpGroups(6, [2]).map((group) => group.slots.length),
		[2, 4],
		'the rest is one group',
	)
	assert.deepEqual(
		otpGroups(4, [3, 3]).map((group) => group.slots.length),
		[3, 1],
		'a size that does not fit is cut',
	)
	assert.deepEqual(
		otpGroups(4, [0, 2, 2]).map((group) => group.start),
		[0, 2],
		'an empty group is skipped',
	)
	assert.equal(otpLength(undefined, undefined), 6)
	assert.equal(otpLength(8, [3, 3]), 8)
	assert.equal(otpLength(undefined, [3, 2]), 5, 'only groups: their sum')
	assert.equal(otpLength(0, undefined), 1)
})

test('the caret is the active slot, a range selects slots, and a click goes to the slot it lands on', () => {
	assert.deepEqual(otpSelection(0, 0, 6), { active: 0, from: 0, to: 0 })
	assert.equal(otpSelection(3, 3, 6).active, 3)
	assert.equal(otpSelection(6, 6, 6).active, 5, 'a full code keeps the ring on its last slot')
	assert.deepEqual(otpSelection(1, 3, 6), { active: undefined, from: 1, to: 3 })
	assert.deepEqual(otpSelection(0, 9, 6), { active: undefined, from: 0, to: 6 })
	const boxes = [
		{ left: 0, right: 10 },
		{ left: 12, right: 22 },
		{ left: 30, right: 40 },
	]
	assert.equal(otpSlotAt(boxes, 5), 0)
	assert.equal(otpSlotAt(boxes, 20), 1)
	assert.equal(otpSlotAt(boxes, 29), 2, 'between two boxes: the nearest')
	assert.equal(otpSlotAt(boxes, 100), 2)
	assert.deepEqual(otpClickSelection(1, 3), [1, 2], 'a filled slot is selected, so typing replaces it')
	assert.deepEqual(otpClickSelection(4, 3), [3, 3], 'an empty one puts the caret at the end')
})

test('the control is one real input with the attributes of a one-time code, and the boxes are decoration', async (context) => {
	const html = await page(context, '<UIInputOTP name="code" />')
	assert.equal(count(html, /<input\b/g), 1, 'a single input, not one per box')
	const input = element(html, 'input')
	assert.equal(input.attributes.type, 'text')
	assert.equal(input.attributes.name, 'code')
	assert.equal(input.attributes.autocomplete, 'one-time-code')
	assert.equal(input.attributes.inputmode, 'numeric')
	assert.equal(input.attributes.maxlength, '6')
	assert.equal(input.attributes.pattern, '[0-9]{6}')
	assert.equal(input.attributes.spellcheck, 'false')
	assert.equal(input.attributes['aria-invalid'], undefined)
	assert.match(html, /<div aria-hidden="true"/, 'the boxes are hidden from assistive technology')
	assert.equal(count(html, /data-otp-slot/g), 6)
	// Before hydrating the input is a plain field as wide as the boxes, which wait invisible.
	for (const name of ['absolute', 'inset-0', 'size-full', 'text-center', 'bg-ui-control', 'border-ui-border-strong']) assert.ok(input.classes.includes(name), name)
	assert.ok(!input.classes.includes('opacity-0'))
	assert.ok(element(html, 'div').classes.includes('relative'))
	assert.match(html, /<div aria-hidden="true" class="[^"]*\binvisible\b/)
})

test('the value is in the input and in the boxes, one character each, and a full code has no caret', async (context) => {
	const partial = await renderComponent(context, 'InputOTP', `<Component model:value="signal('123')" />`)
	assert.equal(element(partial, 'input').attributes.value, '123')
	const slots = [...partial.matchAll(/<span[^>]*data-otp-slot[^>]*>([\s\S]*?)<\/span>/g)].map((match) => match[1].trim())
	assert.deepEqual(slots, ['1', '2', '3', '', '', ''])
	assert.doesNotMatch(partial, /data-active/, 'nothing is active before it is focused')
	const full = await renderComponent(context, 'InputOTP', `<Component model:value="signal('123456')" />`)
	assert.equal(element(full, 'input').attributes.value, '123456')
})

test('`groups` draw a line between the groups and set the length, and `alphanumeric` changes the keyboard and the pattern', async (context) => {
	const html = await page(context, '<UIInputOTP bind:groups="[3, 2]" type="alphanumeric" />')
	assert.equal(count(html, /data-otp-slot/g), 5, 'the length is the sum of the groups')
	const input = element(html, 'input')
	assert.equal(input.attributes.maxlength, '5')
	assert.equal(input.attributes.inputmode, 'text')
	assert.equal(input.attributes.pattern, '[A-Za-z0-9]{5}')
	assert.equal(count(html, /\bw-3\b[^"]*"/g), 1, 'one separator between two groups')
	assert.equal(count(html, /class="flex items-center gap-2(?: invisible)?"/g), 3, 'the box of the groups and the two groups')
	const own = await page(context, `<UIInputOTP bind:length="4" pattern="[A-F0-9]" />`)
	assert.equal(count(own, /data-otp-slot/g), 4)
	assert.equal(element(own, 'input').attributes.pattern, '[A-F0-9]{4}')
})

test('`invalid` marks the input and the boxes, `describedBy` and the native attributes reach the input, and the autocomplete can change', async (context) => {
	const html = await page(context, '<UIInputOTP id="otp" bind:invalid="true" describedBy="otp-error" required autocomplete="off" disabled />')
	const input = element(html, 'input')
	assert.equal(input.attributes.id, 'otp')
	assert.equal(input.attributes['aria-invalid'], 'true')
	assert.equal(input.attributes['aria-describedby'], 'otp-error')
	assert.ok('required' in input.attributes && 'disabled' in input.attributes)
	assert.equal(input.attributes.autocomplete, 'off')
	assert.match(html, /<span[^>]*data-otp-slot[^>]*class="[^"]*\bborder-ui-invalid\b/)
	assert.match(element(html, 'div').tag, /has-disabled:opacity-\(--ui-opacity-disabled\)/)
})

test('size sets the side of the boxes from the heights of the controls', () => {
	assert.ok(inputOtpTheme({ size: 'sm' }).slot().includes('size-(--ui-control-height-sm)'))
	assert.ok(inputOtpTheme().slot().includes('size-(--ui-control-height-md)'))
	assert.ok(inputOtpTheme({ size: 'lg' }).slot().includes('size-(--ui-control-height-lg)'))
	assert.ok(inputOtpTheme({ ready: true }).input().includes('opacity-0'), 'once hydrated the input is transparent and the boxes show the value')
	assert.ok(!inputOtpTheme({ ready: false }).input().includes('opacity-0'))
	assert.match(inputOtpTheme().caret(), /ui-input-otp-caret/)
	assert.ok(inputOtpTheme().slot().includes('data-[active=true]:outline-ui-focus'), 'the active box takes the focus ring')
})

test('ui.defaults.inputOtp gives class, ui and size, and is validated', async (context) => {
	const defaults = { inputOtp: { class: 'app-otp', size: 'lg', ui: { slot: 'app-slot' } } }
	validateDefaults(defaults)
	const html = await page(context, '<UIInputOTP />', { defaults })
	assert.match(html, /^<div class="[^"]*\bapp-otp\b/)
	assert.match(html, /<span[^>]*data-otp-slot[^>]*class="[^"]*\bsize-\(--ui-control-height-lg\)[^"]* app-slot/)
	assert.throws(() => validateDefaults({ inputOtp: { size: 'huge' } }), /size/)
	assert.throws(() => validateDefaults({ inputOtp: { ui: { nope: 'x' } } }), /nope/)
})
