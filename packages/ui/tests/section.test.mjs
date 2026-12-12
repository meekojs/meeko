import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, classes, renderGroup, tags } from './helpers/group-render.mjs'

/** Renders <UISection> with `attributes`, in SSR, and returns its root and its container box. */
async function render(context, attributes = '', defaults) {
	const html = await renderGroup(context, ['Section'], `<UISection ${attributes}><p>Body</p></UISection>`, { defaults })
	const [root, container] = tags(html, /^<(section|div|article|aside|header|footer)\b/)
	return { html, root, container }
}

test('UISection: a <section> by default and the tag of `as`, with the other attributes on the root', async (context) => {
	for (const [attributes, element] of [
		['', 'section'],
		['as="div"', 'div'],
		['as="article"', 'article'],
		['as="aside"', 'aside'],
		['as="header"', 'header'],
		['as="footer"', 'footer'],
	]) {
		const { html, root, container } = await render(context, `${attributes} id="plans" aria-labelledby="plans-title" data-theme="dark"`)
		assert.ok(root.startsWith(`<${element} `), `${attributes}: ${root}`)
		assert.ok(html.includes(`</div></${element}>`), attributes)
		assert.equal(attribute(root, 'id'), 'plans')
		assert.equal(attribute(root, 'aria-labelledby'), 'plans-title')
		assert.equal(attribute(root, 'data-theme'), 'dark')
		assert.equal(attribute(container, 'id'), undefined, 'the attributes are not on the container')
		assert.ok(html.includes('<p>Body</p>'))
	}
})

test('UISection: padding sets the vertical space for both edges, md by default', async (context) => {
	for (const [attributes, phone, tablet, desktop] of [
		['', '12', '16', '20'],
		['padding="sm"', '8', '10', '12'],
		['padding="lg"', '16', '24', '28'],
		['padding="xl"', '20', '28', '36'],
	]) {
		const { root } = await render(context, attributes)
		const own = classes(root)
		for (const [prefix, steps] of [
			['', phone],
			['tablet:', tablet],
			['desktop:', desktop],
		])
			assert.ok(own.includes(`${prefix}[--ui-section-padding:calc(var(--ui-space-1)*${steps})]`), `${attributes}: ${prefix}`)
		assert.ok(own.includes('pt-(--ui-section-padding)') && own.includes('pb-(--ui-section-padding)'), attributes)
		assert.ok(own.includes('w-full'), 'the band is as wide as its parent')
	}
	const { root } = await render(context, 'padding="none"')
	assert.ok(classes(root).includes('[--ui-section-padding:calc(var(--ui-space-1)*0)]'))
	assert.ok(!classes(root).some((value) => value.startsWith('tablet:') || value.startsWith('desktop:')), 'no step grows with the screen')
})

test('UISection: width and gutter reach the container with the classes of containerTheme', async (context) => {
	const defaults = (await render(context)).container
	assert.deepEqual(
		['mx-auto', 'w-full', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-xl))]', '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-md))]'].filter((value) => !classes(defaults).includes(value)),
		[],
	)
	for (const [attributes, size, gutter] of [
		['width="2xl"', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-2xl))]', '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-md))]'],
		['width="sm" gutter="lg"', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-sm))]', '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-lg))]'],
		['gutter="none"', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-xl))]', '[--ui-container-padding:var(--ui-container-gutter,calc(var(--ui-space-1)*0))]'],
	]) {
		const { root, container } = await render(context, attributes)
		assert.ok(classes(container).includes(size) && classes(container).includes(gutter), attributes)
		assert.ok(!classes(root).some((value) => value.startsWith('max-w-') || value.startsWith('px-')), 'the band has no width or side margin')
	}
})

test('UISection: variant paints the band, and surface takes over with its own source', async (context) => {
	for (const [attributes, present, absent] of [
		['', [], ['ui-surface-neutral', 'tone-primary', 'ui-surface-solid', 'ui-surface']],
		['variant="muted"', ['ui-surface-neutral'], ['ui-surface-solid', 'ui-surface']],
		['variant="accent"', ['tone-primary', 'ui-surface-solid'], ['ui-surface-neutral', 'ui-surface']],
		['variant="inverse"', ['ui-surface', 'bg-ui-surface', '[--ui-surface-source:var(--ui-color-text)]'], ['ui-surface-neutral', 'ui-surface-solid']],
		['variant="muted" surface="#0f172a"', ['ui-surface', 'bg-ui-surface'], ['ui-surface-neutral', 'ui-surface-solid']],
		['variant="accent" surface="oklch(0.4 0.1 250)"', ['ui-surface'], ['ui-surface-solid', 'tone-primary']],
	]) {
		const { root } = await render(context, attributes)
		for (const value of present) assert.ok(classes(root).includes(value), `${attributes}: ${value}`)
		for (const value of absent) assert.ok(!classes(root).includes(value), `${attributes}: no ${value}`)
	}
	assert.equal(attribute((await render(context, 'surface="#0f172a"')).root, 'style'), '--ui-surface-source: #0f172a')
	assert.equal(attribute((await render(context, 'variant="muted"')).root, 'style'), undefined)
})

test('UISection: headingId names the band with aria-labelledby, and an explicit aria-labelledby wins', async (context) => {
	assert.equal(attribute((await render(context, 'headingId="plans-title"')).root, 'aria-labelledby'), 'plans-title')
	assert.equal(attribute((await render(context, 'headingId="plans-title" aria-labelledby="other"')).root, 'aria-labelledby'), 'other')
	assert.equal(attribute((await render(context)).root, 'aria-labelledby'), undefined)
})

test('UISection: divided draws the top border', async (context) => {
	assert.ok(!classes((await render(context)).root).includes('border-t-ui-border'))
	const own = classes((await render(context, 'divided')).root)
	assert.ok(own.includes('border-t-ui-border') && own.includes('border-t-(length:--ui-border-width)'))
})

test('UISection: offsetHeader adds the height of the header to the top space, also without padding', async (context) => {
	for (const attributes of ['offsetHeader', 'offsetHeader padding="none"']) {
		const own = classes((await render(context, attributes)).root)
		assert.ok(own.includes('pt-[calc(var(--ui-section-padding)+var(--ui-header-height))]'), attributes)
		assert.ok(!own.includes('pt-(--ui-section-padding)'), attributes)
		assert.ok(own.includes('pb-(--ui-section-padding)'), 'the bottom keeps the plain space')
	}
})

test('UISection: without offsetHeader the first band makes room for an overlay header by itself, and false never does', async (context) => {
	const automatic = classes((await render(context)).root)
	assert.ok(automatic.includes('pt-(--ui-section-padding)') && automatic.includes('first:pt-[calc(var(--ui-section-padding)+var(--ui-header-offset,calc(var(--ui-space-1)*0)))]'))
	assert.ok(classes((await render(context)).container).includes('[--ui-header-offset:calc(var(--ui-space-1)*0)]'), 'a band inside it does not repeat the offset')
	const never = classes((await render(context, 'bind:offsetHeader="false"')).root)
	assert.ok(never.includes('pt-(--ui-section-padding)') && !never.some((value) => value.includes('--ui-header-offset')))
})

test('UISection: class, ui and ui.defaults reach their slots, the instance last', async (context) => {
	const defaults = { section: { class: 'site-band', ui: { container: 'site-inner' } } }
	const { root, container } = await render(context, 'class="mine" bind:ui="{ container: \'my-inner\' }"', defaults)
	const band = classes(root)
	assert.ok(band.includes('site-band') && band.includes('mine') && band.indexOf('site-band') < band.indexOf('mine'))
	assert.ok(classes(container).includes('site-inner') && classes(container).includes('my-inner'))
	assert.ok(classes(container).includes('mx-auto'))
})
