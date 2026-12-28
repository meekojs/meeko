import { describe, expect, test } from 'bun:test'

import { exampleCode, exampleTags } from '../src/example-code.ts'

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
