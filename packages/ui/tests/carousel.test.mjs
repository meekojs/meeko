import assert from 'node:assert/strict'
import test from 'node:test'

import { carouselTheme } from '../dist/app/components/Carousel/theme.js'
import { carouselControls, carouselKeyAction, carouselPosition, carouselState, carouselTarget } from '../dist/app/utils/carousel.js'
import { resolveUIMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const items = `['Uno', 'Dos', 'Tres']`
const content = `<snippet name="item" params="item, index"><p bind:data-slide="index">{item}</p></snippet>`
/** The page as the browser reads its attributes: `[&>*]` is written `[&amp;&gt;*]` in the markup. */
const unescape = (html) => html.replaceAll('&amp;', '&').replaceAll('&gt;', '>')
/** The opening tags of `name` that mention `marker`, reading the quoted attributes whole: a class can hold a `>`. */
const tagsWith = (html, name, marker) => [...html.matchAll(new RegExp(`<${name}(?:"[^"]*"|[^">])*>`, 'g'))].map((match) => match[0]).filter((tag) => tag.includes(marker))
const render = async (context, attributes = '', body = content) => unescape(await renderComponent(context, 'Carousel', `<Component bind:items="${items}" ${attributes}>${body}</Component>`, { also: ['IconButton'] }))

// Eight slides of a hundred pixels in a viewport of three hundred, with a gap of ten: the scroll goes to 570.
const positions = Array.from({ length: 8 }, (_, index) => index * 110)
const max = 8 * 100 + 7 * 10 - 300

test('the carousel can rest at the slides that start before the end of the scroll: eight slides, three in view, six stops', () => {
	const start = carouselState(positions, 0, max)
	assert.deepEqual(start.stops, [0, 1, 2, 3, 4, 5])
	assert.equal(start.current, 0)
	assert.equal(start.previous, false)
	assert.equal(start.next, true)
	const middle = carouselState(positions, 224, max)
	assert.equal(middle.current, 2, 'the nearest stop')
	assert.deepEqual([middle.previous, middle.next], [true, true])
	const end = carouselState(positions, max, max)
	assert.equal(end.current, 5)
	assert.deepEqual([end.previous, end.next], [true, false])
	assert.equal(carouselState(positions, max - 1, max).next, false, 'a pixel short counts as the end: the browser rounds')
	const short = carouselState([0, 110], 0, 0)
	assert.deepEqual([short.previous, short.next], [false, false], 'everything fits: nothing to move')
})

test('a button goes to the next stop, or to the end of the scroll, and stops at the ends unless it loops', () => {
	assert.equal(carouselTarget(positions, 0, max, 1, false), 110)
	assert.equal(carouselTarget(positions, 110, max, 1, false), 220)
	assert.equal(carouselTarget(positions, 224, max, 1, false), 330, 'from between two slides it goes to the next one')
	assert.equal(carouselTarget(positions, 550, max, 1, false), 570, 'the last step reaches the end of the scroll')
	assert.equal(carouselTarget(positions, max, max, 1, false), undefined, 'nowhere to go')
	assert.equal(carouselTarget(positions, 220, max, -1, false), 110)
	assert.equal(carouselTarget(positions, 110, max, -1, false), 0)
	assert.equal(carouselTarget(positions, 0, max, -1, false), undefined)
	assert.equal(carouselTarget(positions, max, max, 1, true), 0, 'with loop, past the end it goes back to the start (no copies of the slides)')
	assert.equal(carouselTarget(positions, 0, max, -1, true), max, 'and before the start, to the end')
	assert.equal(carouselTarget([0, 110], 0, 0, 1, true), undefined, 'a loop that fits has nowhere to go either')
	assert.equal(carouselPosition(positions, 3, max), 330)
	assert.equal(carouselPosition(positions, 7, max), max, 'a slide that cannot reach the start goes as far as the end')
})

for (const [name, state, loop, expected] of [
	['no slides', { stops: [], previous: false, next: false }, true, { visible: false, previous: false, next: false }],
	['one slide with loop', { stops: [0], previous: false, next: false }, true, { visible: false, previous: false, next: false }],
	['one slide without loop', { stops: [0], previous: false, next: false }, false, { visible: false, previous: false, next: false }],
	['several slides with loop at the start', { stops: [0, 1, 2], previous: false, next: true }, true, { visible: true, previous: true, next: true }],
	['several slides without loop at the start', { stops: [0, 1, 2], previous: false, next: true }, false, { visible: true, previous: false, next: true }],
	['one slide longer than the viewport with loop', { stops: [0], previous: false, next: true }, true, { visible: true, previous: true, next: true }],
]) {
	test(`the controls with ${name}: ${expected.visible ? 'shown' : 'hidden'}, previous ${expected.previous ? 'enabled' : 'disabled'}, next ${expected.next ? 'enabled' : 'disabled'}`, () => {
		assert.deepEqual(carouselControls(state, loop), expected)
	})
}

test('the arrows of the axis move one slide, and Home and End go to the ends', () => {
	assert.equal(carouselKeyAction('ArrowRight', 'horizontal'), 'next')
	assert.equal(carouselKeyAction('ArrowLeft', 'horizontal'), 'previous')
	assert.equal(carouselKeyAction('ArrowRight', 'horizontal', true), 'previous', 'right to left')
	assert.equal(carouselKeyAction('ArrowDown', 'vertical'), 'next')
	assert.equal(carouselKeyAction('ArrowUp', 'vertical'), 'previous')
	assert.equal(carouselKeyAction('ArrowDown', 'horizontal'), undefined)
	assert.equal(carouselKeyAction('Home', 'horizontal'), 'first')
	assert.equal(carouselKeyAction('End', 'vertical'), 'last')
	assert.equal(carouselKeyAction('x', 'horizontal'), undefined)
})

test('the carousel is a region with a roledescription, and each slide is a group named «n de total»', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'label="Fotos" class="mine"')
	const root = html.match(/^<div[^>]*>/)[0]
	assert.match(root, /role="region"/)
	assert.match(root, /aria-roledescription="carrusel"/)
	assert.match(root, /aria-label="Fotos"/)
	assert.ok(root.includes('mine'))
	const slides = [...html.matchAll(/<div[^>]*role="group"[^>]*>/g)].map((match) => match[0]).filter((tag) => tag.includes('aria-roledescription="diapositiva"'))
	assert.equal(slides.length, 3)
	assert.deepEqual(
		slides.map((tag) => tag.match(/aria-label="([^"]+)"/)[1]),
		['1 de 3', '2 de 3', '3 de 3'],
	)
	assert.match(html, /<p data-slide="1"[^>]*>Dos<\/p>/, 'the item snippet gets the item and its index')
	assert.doesNotMatch(html, /aria-live/, 'nothing changes in the document while it scrolls, so nothing to announce')
})

test('the region is named by the default message, or by labelledBy, which replaces the label', { timeout: 30_000 }, async (context) => {
	const named = await render(context)
	assert.match(named.match(/^<div[^>]*>/)[0], /aria-label="Carrusel"/)
	const by = await render(context, 'labelledBy="title" label="No"')
	const root = by.match(/^<div[^>]*>/)[0]
	assert.match(root, /aria-labelledby="title"/)
	assert.doesNotMatch(root, /aria-label=/)
})

test('the viewport scrolls and snaps natively, so it needs no script, and it is a stop of Tab', { timeout: 30_000 }, async (context) => {
	const html = await render(context)
	const viewport = tagsWith(html, 'div', 'data-carousel-viewport')[0]
	for (const name of ['snap-x', 'snap-mandatory', 'overflow-x-auto', '[scrollbar-width:thin]', 'overscroll-contain', '[&>*]:snap-start', '[&>*]:basis-full']) assert.ok(viewport.includes(name), name)
	assert.match(viewport, /tabindex="0"/)
})

test('the buttons are icon buttons named by the messages, disabled and invisible until the script runs', { timeout: 30_000 }, async (context) => {
	const html = await render(context)
	const buttons = tagsWith(html, 'button', 'data-carousel-button')
	assert.deepEqual(
		buttons.map((tag) => tag.match(/data-carousel-button="(\w+)"/)[1]),
		['previous', 'next'],
	)
	assert.match(buttons[0], /aria-label="Diapositiva anterior"/)
	assert.match(buttons[1], /aria-label="Diapositiva siguiente"/)
	for (const tag of buttons) {
		assert.match(tag, /\sdisabled/)
		assert.match(tag, /class="[^"]*\binvisible\b/)
	}
	assert.match(html, /<svg[^>]*aria-hidden="true"/)
	const none = await render(context, 'bind:buttons="false"')
	assert.doesNotMatch(none, /data-carousel-button/, 'buttons={false} leaves none')
	assert.doesNotMatch(none, /<div class="[^"]*\bflex items-center justify-center gap-3/, 'and no empty row of controls')
})

test('the indicators are one button per slide, named, in a group, and invisible until the script runs', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'indicators')
	assert.match(html, /<div[^>]*role="group"[^>]*aria-label="Diapositivas"/)
	const dots = [...html.matchAll(/<button[^>]*aria-label="(Ir a la diapositiva \d)"[^>]*>/g)]
	assert.deepEqual(
		dots.map((match) => match[1]),
		['Ir a la diapositiva 1', 'Ir a la diapositiva 2', 'Ir a la diapositiva 3'],
	)
	assert.match(html, /<div[^>]*role="group"[^>]*class="[^"]*\binvisible\b/)
	assert.doesNotMatch(await render(context), /Ir a la diapositiva/, 'off by default')
})

test('perView sets the share of a slide with the breakpoints, and vertical stacks them in a box with a height', () => {
	const one = carouselTheme().viewport()
	assert.ok(one.includes('[&>*]:basis-full'))
	assert.ok(!one.includes('compact:'))
	const three = carouselTheme({ perView: '3' }).viewport()
	assert.ok(three.includes('compact:[&>*]:basis-[calc((100%_-_var(--ui-carousel-gap))_/_2)]'))
	assert.ok(three.includes('tablet:[&>*]:basis-[calc((100%_-_2_*_var(--ui-carousel-gap))_/_3)]'))
	const vertical = carouselTheme({ orientation: 'vertical' })
	assert.ok(vertical.viewport().includes('snap-y'))
	assert.ok(vertical.viewport().includes('h-(--ui-carousel-vertical-height)'))
	assert.ok(vertical.controls().includes('flex-col'))
})

test('a vertical carousel and perView reach the viewport, and the arrows point along the axis', { timeout: 30_000 }, async (context) => {
	const vertical = await render(context, 'orientation="vertical" bind:perView="2" indicators')
	assert.match(vertical, /data-orientation="vertical"/)
	assert.match(tagsWith(vertical, 'div', 'data-carousel-viewport')[0], /snap-y/)
	assert.match(vertical, /compact:\[&>\*\]:basis-\[/)
	assert.match(vertical, /data-carousel-button="previous"[\s\S]*?<path d="M8 13V3M4 7l4-4 4 4"/, 'up')
})

test('slides written by hand are the children of the viewport, and the script gives them their role and their name', { timeout: 30_000 }, async (context) => {
	const html = await renderComponent(context, 'Carousel', `<Component label="Manual"><snippet name="default"><div class="own">A</div><div class="own">B</div></snippet></Component>`, { also: ['IconButton'] })
	assert.equal([...html.matchAll(/class="own"/g)].length, 2)
	assert.doesNotMatch(html, /aria-roledescription="diapositiva"/, 'those are decorated in the browser, after mounting')
	assert.match(html, /<div[^>]*data-carousel-viewport[^>]*>\s*<div class="own"/)
})

test('the texts are in Spanish and English, and each can be overridden', () => {
	const es = resolveUIMessages('es').carousel
	const en = resolveUIMessages('en').carousel
	assert.equal(es.roleDescription, 'carrusel')
	assert.equal(es.slideRoleDescription, 'diapositiva')
	assert.equal(es.slide, '{current} de {total}')
	assert.equal(en.roleDescription, 'carousel')
	assert.equal(en.slideRoleDescription, 'slide')
	assert.equal(en.slide, '{current} of {total}')
	assert.equal(en.next, 'Next slide')
	assert.equal(resolveUIMessages('es').resizable.resize, 'Redimensionar {panel}')
	assert.equal(resolveUIMessages('en').resizable.resize, 'Resize {panel}')
	const fr = resolveUIMessages('fr', { messages: { fr: { carousel: { next: 'Suivant' } } } }).carousel
	assert.equal(fr.next, 'Suivant')
	assert.equal(fr.previous, 'Diapositiva anterior', 'the rest falls back to Spanish')
})

test('ui.defaults.carousel accepts class, ui and orientation, and is validated', () => {
	validateDefaults({ carousel: { class: 'app-carousel', orientation: 'vertical', ui: { slide: 'app-slide' } } })
	assert.throws(() => validateDefaults({ carousel: { orientation: 'diagonal' } }), /orientation/)
	assert.throws(() => validateDefaults({ carousel: { ui: { nope: 'x' } } }), /nope/)
})

test('the snippet indicator replaces the dot of each indicator with the item, its position and whether it is the one in view', { timeout: 30_000 }, async (context) => {
	const html = await render(context, 'indicators', `${content}<snippet name="indicator" params="item, index, active"><i bind:data-thumb="item">{index}{active ? '*' : ''}</i></snippet>`)
	const indicators = tagsWith(html, 'button', 'aria-label="Ir a la diapositiva')
	assert.equal(indicators.length, 3)
	assert.deepEqual(
		[...html.matchAll(/<i data-thumb="([^"]*)"[^>]*>([^<]*)<\/i>/g)].map((match) => `${match[1]}:${match[2]}`),
		['Uno:0*', 'Dos:1', 'Tres:2'],
	)
	assert.ok(
		indicators.every((tag) => tag.includes('size-auto') && !tag.includes('size-2 ')),
		'it is not a dot any more',
	)
	assert.ok(
		tagsWith(await render(context, 'indicators'), 'button', 'aria-label="Ir a la diapositiva').every((tag) => tag.includes('size-2')),
		'without the snippet it is a dot',
	)
})

test('perView takes a number or a string', { timeout: 30_000 }, async (context) => {
	for (const attributes of ['bind:perView="3"', 'perView="3"']) assert.ok(tagsWith(await render(context, attributes), 'div', 'data-carousel-viewport')[0].includes('tablet:[&>*]:basis-[calc((100%_-_2_*_var(--ui-carousel-gap))_/_3)]'), attributes)
})
