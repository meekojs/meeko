import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { breadcrumbTheme } from '../dist/app/components/Breadcrumb/theme.js'
import { customSurface } from '../dist/app/components/Card/theme.js'
import { codeBlockCopy, codeBlockTheme, codeBlockTone } from '../dist/app/components/CodeBlock/theme.js'
import { containerTheme } from '../dist/app/components/Container/theme.js'
import { diffLine, diffTheme } from '../dist/app/components/Diff/theme.js'
import { footerTheme } from '../dist/app/components/Footer/theme.js'
import { headerTheme } from '../dist/app/components/Header/theme.js'
import { layoutAuthTheme } from '../dist/app/components/Layout/Auth/theme.js'
import { layoutBlogTheme } from '../dist/app/components/Layout/Blog/theme.js'
import { layoutChatTheme } from '../dist/app/components/Layout/Chat/theme.js'
import { layoutDashboardTheme } from '../dist/app/components/Layout/Dashboard/theme.js'
import { layoutDocsColumnsTheme, layoutDocsTheme } from '../dist/app/components/Layout/Docs/theme.js'
import { localeSuggestionTheme } from '../dist/app/components/LocaleSuggestion/theme.js'
import { localeSwitcherTheme } from '../dist/app/components/LocaleSwitcher/theme.js'
import { navigationTabsTheme } from '../dist/app/components/NavigationTabs/theme.js'
import { navigationTreeTheme } from '../dist/app/components/NavigationTree/theme.js'
import { pageHeaderTheme } from '../dist/app/components/PageHeader/theme.js'
import { pageNavigationTheme } from '../dist/app/components/PageNavigation/theme.js'
import { paginationTheme } from '../dist/app/components/Pagination/theme.js'
import { tableOfContentsLinkTheme, tableOfContentsTheme } from '../dist/app/components/TableOfContents/theme.js'
import { tabsTheme } from '../dist/app/components/Tabs/theme.js'
import { themeToggleTheme } from '../dist/app/components/ThemeToggle/theme.js'
import { brandTheme } from '../dist/app/theme/base/brand.js'

const has = (classes, ...names) => {
	const list = classes.split(' ')
	for (const name of names) assert.ok(list.includes(name), name)
}

test('containerTheme keeps its base, size and gutter, and the class of the consumer wins', () => {
	has(containerTheme(), 'mx-auto', 'w-full', 'max-w-(--ui-container-size)', 'px-(--ui-container-padding)', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-xl))]', '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-md))]')
	has(containerTheme({ size: '4k', gutter: 'none' }), '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-4k))]', '[--ui-container-padding:var(--ui-container-gutter,calc(var(--ui-space-1)*0))]')
	const merged = containerTheme({ class: 'mx-0 w-1/2 mine' })
	has(merged, 'mx-0', 'w-1/2', 'mine')
	assert.ok(!merged.split(' ').includes('mx-auto') && !merged.split(' ').includes('w-full'))
})

test('the container sizes xs (26rem) and 6xl (72rem) exist as tokens, in the Tailwind theme and in every recipe that takes a width', async () => {
	const [tokens, theme] = await Promise.all(['tokens', 'theme'].map((name) => readFile(new URL(`../src/app/styles/${name}.css`, import.meta.url), 'utf8')))
	for (const [size, length] of [
		['xs', '26rem'],
		['6xl', '72rem'],
	]) {
		assert.ok(tokens.includes(`--ui-container-${size}: ${length};`), `${size} token`)
		assert.ok(theme.includes(`--container-${size}: var(--ui-container-${size});`), `${size} in the Tailwind theme`)
		has(containerTheme({ size }), `[--ui-container-size:var(--ui-container-max-width,var(--ui-container-${size}))]`)
		assert.ok(layoutAuthTheme({ width: size }).main().includes(`var(--ui-container-${size})`), `auth ${size}`)
		assert.ok(layoutChatTheme({ width: size }).column().includes(`var(--ui-container-${size})`), `chat ${size}`)
		assert.ok(layoutBlogTheme({ width: size }).body().includes(`var(--ui-container-${size})`), `blog ${size}`)
	}
})

test('containerTheme center="padding" centers with a side padding instead of a margin, from the size and the gutter', () => {
	const classes = containerTheme({ size: 'sm', gutter: 'lg', center: 'padding' }).split(' ')
	const padding = 'px-[max(var(--ui-container-padding),calc((100%_-_var(--ui-container-size))/2))]'
	for (const name of ['max-w-none', 'mx-0', padding, '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-sm))]', '[--ui-container-padding:var(--ui-container-gutter,var(--ui-container-gutter-lg))]']) assert.ok(classes.includes(name), name)
	for (const name of ['mx-auto', 'max-w-(--ui-container-size)', 'px-(--ui-container-padding)']) assert.ok(!classes.includes(name), `no ${name}`)
	assert.ok(containerTheme({ size: 'full', center: 'padding' }).includes('[--ui-container-size:var(--ui-container-max-width,100%)]'))
	const margin = containerTheme({ size: 'sm' }).split(' ')
	assert.ok(margin.includes('mx-auto') && !margin.includes('max-w-none') && !margin.includes(padding), 'margin is the default')
})

test('header recipes keep their slots and merge the class of the consumer', () => {
	has(headerTheme().base(), 'border-b-ui-border', 'bg-ui-surface', 'text-ui-foreground')
	has(headerTheme().bar(), 'flex', 'h-(--ui-header-height)')
	assert.ok(headerTheme({ sticky: true }).base().split(' ').includes('sticky'))
	assert.ok(!headerTheme({ sticky: false }).base().split(' ').includes('sticky'))
	assert.ok(!headerTheme().base({ class: 'bg-red-500' }).includes('bg-ui-surface'))
	has(headerTheme().base({ class: 'bg-red-500' }), 'bg-red-500')
	has(footerTheme().base(), 'border-t-ui-border', 'text-ui-muted')
	has(footerTheme().inner(), 'grid', 'py-10')
	assert.ok(!footerTheme().inner({ class: 'py-2' }).includes('py-10'))
	has(brandTheme().base(), 'inline-flex', 'text-ui-foreground')
	has(brandTheme({ yields: true }).name(), 'max-phone:hidden')
	assert.ok(!brandTheme().name().includes('max-phone:hidden'))
})

test('navigation recipes keep their base classes and merge the class of the consumer', () => {
	has(navigationTreeTheme().base(), 'grid', 'text-ui-muted')
	has(navigationTabsTheme().base(), 'group/tabs', 'gap-1')
	has(navigationTabsTheme({ layout: 'segmented' }).base(), 'rounded-lg', 'border-transparent')
	has(breadcrumbTheme().list(), 'flex', 'list-none')
	has(pageNavigationTheme().base(), 'grid-cols-2')
	has(paginationTheme().base(), 'justify-between')
	has(tableOfContentsTheme().base(), 'text-md', 'text-ui-muted')
	has(tableOfContentsLinkTheme({ nested: 1 }), 'ps-6')
	assert.ok(!navigationTreeTheme().base({ class: 'text-red-500' }).includes('text-ui-muted'))
	has(navigationTreeTheme().base({ class: 'text-red-500' }), 'text-red-500')
	assert.ok(!paginationTheme().base({ class: 'gap-x-1' }).includes('gap-x-4'))
})

test('navigation links read the context: hover and selected from it, the accent for the current one', () => {
	const tree = navigationTreeTheme().link().split(' ')
	for (const name of ['hover:bg-ui-hover', 'hover:text-ui-foreground', '[&[aria-current]]:bg-ui-accent-soft', '[&[aria-current]]:text-ui-accent-text']) assert.ok(tree.includes(name), name)
	const link = headerTheme().link().split(' ')
	for (const name of ['text-ui-muted', 'hover:bg-ui-hover', '[&[aria-current]]:bg-ui-selected', 'focus-visible:outline-ui-focus', 'focus-visible:ring-ui-focus/25']) assert.ok(link.includes(name), name)
	const segmented = navigationTabsTheme({ layout: 'segmented' }).link().split(' ')
	for (const name of ['rounded-[inherit]', 'text-ui-muted', '[&[aria-current]]:bg-ui-accent', '[&[aria-current]]:text-ui-accent-foreground']) assert.ok(segmented.includes(name), name)
	const underline = navigationTabsTheme().link().split(' ')
	assert.ok(underline.includes('[&[aria-current]]:[box-shadow:inset_0_calc(var(--ui-tabs-indicator-height)*-1)_var(--ui-accent-9)]'), 'the indicator is the accent of the context')
	assert.ok(navigationTabsTheme().indicator().includes('supports-[anchor-name:--tabs-current]:bg-ui-accent'))
	assert.ok(underline.includes('[&[aria-current]]:text-ui-accent-text') && tabsTheme().tab().split(' ').includes('aria-selected:text-ui-accent-text'), 'and so is the text of the chosen tab')
	assert.ok(tabsTheme().indicator().split(' ').includes('bg-ui-accent'))
	assert.ok(tableOfContentsLinkTheme().split(' ').includes('aria-[current=location]:border-s-ui-accent'))
})

test('header: the bar paints the surface of its context, the menu is a raised surface, and surface replaces both', () => {
	const bar = headerTheme().base().split(' ')
	assert.ok(bar.includes('bg-ui-surface') && !bar.some((name) => name.startsWith('ui-surface')), 'the bar needs no class of surface: the context is the page')
	const menu = headerTheme().menu().split(' ')
	for (const name of ['ui-surface-raised', 'bg-ui-surface', 'text-ui-foreground', 'border-b-ui-border']) assert.ok(menu.includes(name), name)
	const custom = headerTheme().menu({ class: customSurface }).split(' ')
	assert.ok(custom.includes('ui-surface') && !custom.includes('ui-surface-raised'), 'a custom surface replaces the raised one')
	assert.ok(headerTheme().base({ class: customSurface }).split(' ').includes('ui-surface'))
	const toggle = headerTheme().toggle().split(' ')
	for (const name of ['border-ui-border', 'text-ui-foreground', 'hover:bg-ui-hover']) assert.ok(toggle.includes(name), name)
})

test('code blocks and diffs are neutral surfaces of their own, and their verdicts are tones', () => {
	for (const classes of [codeBlockTheme().base(), diffTheme().base()]) {
		const names = classes.split(' ')
		for (const name of ['ui-surface-neutral', 'bg-ui-surface']) assert.ok(names.includes(name), name)
	}
	assert.ok(codeBlockTheme().code().split(' ').includes('text-ui-foreground'))
	assert.ok(codeBlockTheme().copy().split(' ').includes('hover:bg-ui-hover'))
	assert.deepEqual(codeBlockTone.good, { base: 'tone-success border-tone-7', head: 'border-tone-7 bg-tone-3 text-tone-11', label: 'text-inherit' })
	assert.deepEqual(codeBlockTone.bad.base, 'tone-danger border-tone-7')
	assert.deepEqual(codeBlockTone.none.head, 'border-b-code-border bg-code-header text-ui-muted', 'the code palette stays: it has its own pairs')
	for (const name of ['tone-success', 'text-tone-11']) assert.ok(codeBlockCopy.done.split(' ').includes(name), name)
	assert.equal(diffLine.add, 'tone-success bg-tone-3 text-ui-foreground')
	assert.equal(diffLine.remove, 'tone-danger bg-tone-3 text-ui-foreground')
	assert.equal(diffLine.hunk, 'bg-ui-accent-soft text-ui-accent-text')
})

test('no recipe of the layout and navigation components keeps a color of the old catalog', async () => {
	const old = /(?:text|bg|border(?:-[xyselrtb])?|outline|ring)-(?:text|text-soft|bg|bg-subtle|surface|surface-raised|border|border-strong|control|control-hover|control-active|control-border|ring|primary|primary-soft|primary-text)(?![\w-])|--ui-focus-ring-color|--ui-color-(?:text|border\)|primary|control)/
	const themes = ['Header', 'Footer', 'Page', 'Layout/Default', 'Container', 'Tabs', 'NavigationTabs', 'NavigationTree', 'TableOfContents', 'Breadcrumb', 'Pagination', 'PageHeader', 'PageNavigation', 'Disclosure', 'DescriptionList', 'CodeBlock', 'Diff']
	for (const name of themes) {
		const source = await readFile(new URL(`../src/app/components/${name}/theme.ts`, import.meta.url), 'utf8')
		// The comments explain the old names, and the scrollbar of the page chrome (Page/theme.ts) keeps its semantic border on purpose.
		const code = source
			.replace(/\/\/.*$/gm, '')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replaceAll('[scrollbar-color:var(--ui-color-border-strong)_transparent]', '')
		assert.doesNotMatch(code, old, `${name}/theme.ts`)
	}
})

test('the docs layout and the page header keep their recipes', () => {
	has(layoutDocsTheme().base(), 'group/page', 'min-h-(--ui-viewport-height)')
	has(layoutDocsTheme().body({ class: 'gap-2' }), 'gap-2')
	assert.ok(!layoutDocsTheme().body({ class: 'gap-2' }).includes('gap-12'))
	has(layoutDocsColumnsTheme(), 'grid-cols-[minmax(0,1fr)]')
	has(layoutDocsColumnsTheme({ sidebar: true, aside: false }), 'grid-cols-[var(--ui-page-sidebar-width)_minmax(0,1fr)]')
	has(pageHeaderTheme().title(), 'text-ui-foreground')
	// Un título sin espacios (una URL, un identificador) se parte donde haga falta y no ensancha la página en móvil.
	has(pageHeaderTheme().title(), 'wrap-anywhere')
	has(pageHeaderTheme({ layout: 'landing' }).title(), 'font-bold', 'tracking-display')
	assert.ok(!pageHeaderTheme().base({ class: 'mb-0' }).includes('mb-10'))
})

test('locale and theme toggle recipes keep their base and merge the class of the consumer', () => {
	has(localeSwitcherTheme().base(), 'inline-flex', 'border-ui-border')
	has(localeSuggestionTheme().base(), 'fixed', 'ui-surface-raised', 'bg-ui-surface')
	assert.ok(!localeSuggestionTheme().base({ class: 'bg-red-500' }).split(' ').includes('bg-ui-surface'))
	// Step 3 of the neutral tone is the control of the context (styles/tones.css).
	has(themeToggleTheme().base(), 'tone-neutral')
	has(themeToggleTheme().button(), 'min-h-(--ui-control-height-md)', 'bg-tone-3')
	has(themeToggleTheme({ mode: 'select' }).button(), 'min-h-(--ui-control-height-sm)', 'bg-transparent')
	assert.ok(!themeToggleTheme().button({ class: 'bg-red-500' }).split(' ').includes('bg-tone-3'))
	has(themeToggleTheme().button({ class: 'bg-red-500' }), 'bg-red-500')
	has(themeToggleTheme({ variant: 'soft', color: 'primary' }).base(), 'tone-primary')
	assert.ok(!themeToggleTheme({ variant: 'ghost' }).button().split(' ').includes('bg-tone-3'), 'a ghost has no background')
	has(themeToggleTheme({ mode: 'select', variant: 'soft', radius: 'full' }).group(), 'bg-tone-3', 'rounded-full')
	has(themeToggleTheme({ mode: 'select', variant: 'solid' }).button(), 'aria-checked:bg-tone-9')
	has(themeToggleTheme({ mode: 'select' }).button(), 'aria-checked:bg-ui-accent')
	has(themeToggleTheme({ mode: 'select', color: 'success' }).button(), 'aria-checked:bg-tone-9')
})

test('every layout that measures the window reads --ui-viewport-height, which is 100dvh unless a frame sets it', async () => {
	for (const [name, classes] of [
		['docs', layoutDocsTheme().base()],
		['dashboard', layoutDashboardTheme().base()],
		['dashboard with scroll="main"', layoutDashboardTheme({ scroll: 'main' }).base()],
		['chat', layoutChatTheme().base()],
	]) {
		assert.match(classes, /\b(?:min-)?h-\(--ui-viewport-height\)/, name)
		assert.doesNotMatch(classes, /dvh|svh/, name)
	}
	assert.match(await readFile(new URL('../src/app/styles/tokens.css', import.meta.url), 'utf8'), /--ui-viewport-height:\s*100dvh;/)
})
