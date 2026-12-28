import { describe, expect, test } from 'bun:test'

import { copiedPath, exampleCode, exampleTags, fileCode, fileTags } from '../src/example-code.ts'

const messages: Readonly<Record<string, string>> = {
	'badge.count': 'Quedan {n} de {total}',
	'badge.draft': 'Borrador',
	'badge.quote': 'Di "hola" & <sal>',
	'badge.rich': 'Usa <code>variant</code> en <card>la tarjeta</card>.',
}
const text = (key: string) => messages[key]

const page = (example: string, script = '') => `<script lang="ts">
	const { t } = useI18n()
${script}
</script>

<template>
	<ComponentPage>
		<DocsExample
			id="one"
			title="One"
		>
${example}
		</DocsExample>
	</ComponentPage>
</template>
`
const codeOf = (example: string, script?: string) => exampleCode(page(example, script), 'page.meeko', 'one', text)

describe('exampleCode', () => {
	test.each([
		['a text of the catalog', `			<UIBadge>{t('badge.draft')}</UIBadge>`, '<UIBadge>Borrador</UIBadge>'],
		['an attribute that is only a message', `			<UICard bind:title="t('badge.draft')" />`, '<UICard title="Borrador" />'],
		['the name of a prop, with its capitals', `			<UIInput bind:modelValue="t('badge.draft')" />`, '<UIInput modelValue="Borrador" />'],
		['the characters that mean something in a template', `			<p bind:title="t('badge.quote')">{t('badge.quote')}</p>`, `<p title='Di "hola" &amp; <sal>'>Di "hola" &amp; &lt;sal></p>`],
		['a message among other code', `			<UIBadge bind:label="done ? t('badge.draft') : ''" />`, `<UIBadge bind:label="done ? 'Borrador' : ''" />`],
		['the parameters of a message', `			<p bind:title="t('badge.count', { n: 3, total })">{t('badge.count', { n: 3, total })}</p>`, '<p bind:title="`Quedan ${3} de ${total}`">Quedan {3} de {total}</p>'],
		['a message inside another', `			<p>{t('badge.count', { n: 3, total: total || t('badge.draft') })}</p>`, "<p>Quedan {3} de {total || 'Borrador'}</p>"],
		['a rich text', `			<p><DocsText key="badge.rich" /></p>`, '<p>Usa <code>variant</code> en la tarjeta.</p>'],
		['the layout of the site', `			<div class="docs-row">\n				<UIBadge />\n				<div class="docs-form">\n					<UIInput\n						name="a"\n					/>\n				</div>\n			</div>\n			<UICard class="docs-narrow" />\n			<UICard class="mine docs-narrow" />`, '<UIBadge />\n<UIInput\n\tname="a"\n/>\n<UICard />\n<UICard class="mine" />'],
		['no explanation of the page', `			<UIBadge />\n			<p class="docs-note">{t('badge.draft')}</p>\n			<UICard />`, '<UIBadge />\n<UICard />'],
		['a layout that does something', `			<div\n				if="on"\n				class="docs-row"\n			>\n				<UIBadge />\n			</div>`, '<div\n\tif="on"\n>\n\t<UIBadge />\n</div>'],
	])('shows %s', (_, example, code) => {
		expect(codeOf(example)).toBe(code)
	})

	test('imports only the names that the example uses', () => {
		const script = `	import { formatNumber, type UIStatus, type UITableColumn } from '@meekojs/ui/runtime'

	const status: UIStatus = 'info'
	const columns: UITableColumn[] = []`

		expect(codeOf('			<UIBadge bind:status="status" />', script)).toContain("import { type UIStatus } from '@meekojs/ui/runtime'")
	})

	test('takes from the languages only what the example uses', () => {
		const source = page(`			<UIButton bind:href="localePath('/a')">{t('badge.draft')}</UIButton>`).replace('{ t }', '{ locale, localePath, t }')
		expect(exampleCode(source, 'page.meeko', 'one', text)).toContain('const { localePath } = useI18n()')
	})

	test('takes from the script only what the example uses, and what that uses', () => {
		const script = `
	interface Task {
		name: string
	}

	const other = signal(1)

	// The tasks of today.
	const tasks: Task[] = [{ name: t('badge.draft') }]
	const total = computed(() => tasks.length)

	onMounted(() => console.log(total.value))

	onMounted(() => console.log(other.value))`
		expect(codeOf('			<p>{total.value}</p>', script)).toBe(`<script lang="ts">
	interface Task {
		name: string
	}

	// The tasks of today.
	const tasks: Task[] = [{ name: 'Borrador' }]
	const total = computed(() => tasks.length)

	onMounted(() => console.log(total.value))
</script>

<template>
	<p>{total.value}</p>
</template>`)
	})

	test('the name of a property is not a use of a variable', () => {
		expect(codeOf('			<p>{row.other}</p>', '\n	const other = 1')).toBe('<p>{row.other}</p>')
	})

	const demo = `<script lang="ts">
	const { label } = defineProps<{ label?: string }>()

	const { t } = useI18n()
</script>

<template>
	<div class="docs-row">
		<UIBadge>{label ?? t('badge.draft')}</UIBadge>
	</div>
</template>
`
	const demoCode = `<script lang="ts">
	const { label } = defineProps<{ label?: string }>()
</script>

<template>
	<UIBadge>{label ?? 'Borrador'}</UIBadge>
</template>`

	test.each([
		['is shown in its place when it is all there is', '			<DemoTag />', demoCode],
		['goes after the example that uses it', '			<UICard><DemoTag /></UICard>', `<UICard><DemoTag /></UICard>\n\n<!-- DemoTag.meeko -->\n${demoCode}`],
	])('a component of the examples %s', (_, example, code) => {
		expect(exampleCode(page(example), 'page.meeko', 'one', text, (name) => (name === 'DemoTag' ? { filename: 'Tag.meeko', source: demo } : undefined))).toBe(code)
	})

	test.each([
		['a text that is not in the catalogs', `			<p>{t('badge.none')}</p>`, /badge\.none/],
		['an empty example', '', /empty/],
	])('refuses %s', (_, example, error) => {
		expect(() => codeOf(example)).toThrow(error)
	})
})

test('exampleTags lists the examples of a page and says which one is open', () => {
	const source = page('			<p />').replace('title="One"', 'title="One"\n			open')
	const [tag, ...others] = exampleTags(source, 'page.meeko')
	expect(others).toEqual([])
	expect(tag).toMatchObject({ id: 'one', open: true })
	expect(source.slice(0, tag!.attributesAt)).toEndWith('<DocsExample')
})

describe('fileCode', () => {
	const screen = `<script server lang="ts">
	export const route = definePage({ headers: { frameAncestors: 'self' } })

	const { t } = await usePageI18n()

	export const head = { title: t('badge.draft') }
</script>

<script lang="ts">
	const { localePath, t } = useI18n()

	// Not part of the texts.
	const next = () => navigate({ to: '/demo/access/code' })
	const label = t('badge.count', { n: 3, total: 5 })
</script>

<template>
	<!-- A note that stays. -->
	<UIButton
		bind:href="localePath('/demo/access/forgot')"
		bind:title="t('badge.draft')"
	>
		{t('badge.draft')}
	</UIButton>
	<MeekoLink to="/demo/access">{label}</MeekoLink>
</template>

<style scoped>
	.access {
		max-width: 30rem;
	}
</style>
`

	test('shows a whole file as of who copies it: its texts, its own links and nothing of the site', () => {
		expect(fileCode(screen, 'page.meeko', text, { folder: 'demo' }, 'es')).toBe(`<script server lang="ts">
	export const head = { title: 'Borrador' }
</script>

<script lang="ts">
	// Not part of the texts.
	const next = () => navigate({ to: '/access/code' })
	const label = \`Quedan \${3} de \${5}\`
</script>

<template>
	<!-- A note that stays. -->
	<UIButton
		bind:href="href('/access/forgot')"
		title="Borrador"
	>
		Borrador
	</UIButton>
	<MeekoLink to="/access">{label}</MeekoLink>
</template>

<style scoped>
	.access {
		max-width: 30rem;
	}
</style>`)
	})

	test.each([
		[
			'leaves out a block that was only of the site',
			`<script server lang="ts">
	export const route = definePage({ headers: { frameAncestors: 'self' } })
</script>

<template>
	<p />
</template>`,
			`<template>
	<p />
</template>`,
		],
		[
			'keeps the options of a route that are not the headers of the site',
			`<script server lang="ts">
	export const route = definePage({ headers: { frameAncestors: 'self' }, layout: 'bare' })
</script>

<template>
	<p />
</template>`,
			`<script server lang="ts">
	export const route = definePage({ layout: 'bare' })
</script>

<template>
	<p />
</template>`,
		],
		[
			'writes the language where something reads it, which the copy has no other way to know',
			`<script lang="ts">
	const { locale, t } = useI18n()
</script>

<template>
	<p bind:lang="locale">{t('badge.draft')}</p>
</template>`,
			`<script lang="ts">
	const locale = 'es'
</script>

<template>
	<p bind:lang="locale">Borrador</p>
</template>`,
		],
		[
			'moves the pages that a layout claims',
			`<script lang="ts">
	defineLayout({ pages: ['demo/access/**', '!demo/access/aside'] })

	const { t } = useI18n()
</script>

<template>
	<p>{t('badge.draft')}</p>
</template>`,
			`<script lang="ts">
	defineLayout({ pages: ['access/**', '!access/aside'] })
</script>

<template>
	<p>Borrador</p>
</template>`,
		],
	])('%s', (_, source, code) => {
		expect(fileCode(source, 'page.meeko', text, { folder: 'demo' }, 'es')).toBe(code)
	})

	test('moves only the links of a file that is not a component', () => {
		expect(fileCode("export const home = '/demo/access'\n", 'home.ts', text, { folder: 'demo' }, 'es')).toBe("export const home = '/access'")
	})

	test('gives sample data that names itself with the texts of a page as plain values with those texts', () => {
		const data = `export const states = (t: Translate) =>
	({
		draft: { label: t('badge.draft') },
	}) as const satisfies Record<string, object>

export const describe = (t: Translate) => (n: number) => t('badge.count', { n, total: 5 })

/** Some to try. */
export const samples = (t: Translate) =>
	[{ name: states(t).draft.label }] satisfies object[]

export const first = (t: Translate) => describe(t)(samples(t).length)
`
		expect(fileCode(data, 'data.ts', text, { folder: 'demo' }, 'es')).toBe(`export const states = {
	draft: { label: 'Borrador' },
} as const satisfies Record<string, object>

export const describe = (n: number) => \`Quedan \${n} de \${5}\`

/** Some to try. */
export const samples = [{ name: states.draft.label }] satisfies object[]

export const first = describe(samples.length)`)
	})

	test('writes the language in a composable that reads it', () => {
		const composable = `export const useMoney = () => {
	const { locale } = useI18n()
	const money = new Intl.NumberFormat(locale)

	return (value: number) => money.format(value)
}
`
		expect(fileCode(composable, 'useMoney.ts', text, { folder: 'demo' }, 'en')).toBe(`export const useMoney = () => {
	const locale = 'en'
	const money = new Intl.NumberFormat(locale)

	return (value: number) => money.format(value)
}`)
	})

	test.each([
		['app/pages/demo/access/index.meeko', 'app/pages/access/index.meeko'],
		['app/pages/demo/site/index.meeko', 'app/pages/index.meeko'],
		['app/pages/demo/site/pricing.meeko', 'app/pages/pricing.meeko'],
		['app/layouts/site.meeko', 'app/layouts/default.meeko'],
		['app/layouts/access.meeko', 'app/layouts/access.meeko'],
		['app/demo/components/ProductGrid.meeko', 'app/components/ProductGrid.meeko'],
		['shared/utils/demo/orders.ts', 'shared/utils/orders.ts'],
	])('%s goes to %s in the site of who copies it', (path, copy) => {
		expect(copiedPath(path, { folder: 'demo', home: 'site' })).toBe(copy)
	})

	test('takes the family of the site itself to the root, with a layout that claims no pages', () => {
		const layout = `<script lang="ts">
	// The bar and the footer.
	defineLayout({ pages: ['demo/site/**'] })

	const { localePath } = useI18n()
</script>

<template>
	<UINavbar home="/demo/site" />
	<UIButton bind:href="localePath('/demo/site/contact')" />
	<UIButton bind:href="localePath(href('/demo/site/[id]', { params: { id } }))" />
</template>
`
		expect(fileCode(layout, 'app/layouts/site.meeko', text, { folder: 'demo', home: 'site' }, 'es')).toBe(`<script lang="ts">
	// The bar and the footer.
</script>

<template>
	<UINavbar home="/" />
	<UIButton bind:href="href('/contact')" />
	<UIButton bind:href="href('/[id]', { params: { id } })" />
</template>`)
	})
})

test('fileTags lists the files that a page shows', () => {
	const source = '<template>\n\t<DocsFile\n\t\topen\n\t\tpath="app/layouts/access.meeko"\n\t/>\n\t<DocsFile path="app/pages/demo/access/index.meeko" />\n</template>\n'
	expect(fileTags(source, 'page.meeko').map(({ open, path }) => [path, open])).toEqual([
		['app/layouts/access.meeko', true],
		['app/pages/demo/access/index.meeko', false],
	])
})
