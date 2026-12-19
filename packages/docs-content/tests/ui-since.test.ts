import assert from 'node:assert/strict'
import test from 'node:test'

import type { UIRelease, UISymbols } from '../src/content/ui-since'

import { entryExports, uiSinceIndex, uiSinceProblems } from '../src/content/ui-since'

const release = (version: string, files: Readonly<Record<string, string>>): UIRelease => ({ version, files: new Map(Object.entries(files)) })

/** A package that moved each component to its folder between its two releases. */
const releases = [
	release('1.8.0', { 'index.ts': "export { useToast } from './toast'", 'app/components/Button.meeko': '<script>defineProps<UIButtonProps>()</script>', 'app/types/button.ts': 'export interface UIButtonProps { size?: string }' }),
	release('1.9.0', {
		'index.ts': "export { useToast } from './toast'",
		'runtime.ts': "export { cards } from './cards'",
		'app/components/Button/Index.meeko': '<script>defineProps<UIButtonProps>()</script>',
		'app/components/Button/types.ts': "export interface UIButtonProps { size?: string; 'aria-label'?: string }",
		'app/components/Card/Title/Index.meeko': '<h2></h2>',
	}),
]

const symbols: UISymbols = { exports: ['useToast', 'cards', 'useNew'], components: { UICardTitle: [], UIButton: ['size', 'aria-label', 'pressed'] } }

const index = {
	exports: { '1.8.0': ['useToast'], '1.9.0': ['cards'], '1.10.0': ['useNew'] },
	components: { UIButton: { since: '1.8.0', props: { '1.8.0': ['size'], '1.9.0': ['aria-label'], '1.10.0': ['pressed'] } }, UICardTitle: { since: '1.9.0', props: {} } },
}

test('each symbol gets the first release whose sources name it, and a new one the version of the package', () => {
	assert.deepEqual(uiSinceIndex(symbols, releases, '1.10.0'), { version: '1.10.0', ...index })
})

test('a new symbol has no version while the package has that of a release', () => {
	const { exports, components } = uiSinceIndex(symbols, releases, '1.9.0')
	assert.deepEqual(exports['unreleased'], ['useNew'])
	assert.deepEqual(components['UIButton']?.props['unreleased'], ['pressed'])
})

test('the entries publish the public name of each export', () => {
	assert.deepEqual(entryExports("export { default } from './module'\nexport type { A, B as C } from './a'\nexport {\n\ttype D,\n\te,\n} from './b'\n"), ['A', 'C', 'D', 'e'])
})

const stored = { version: '1.10.0', ...index }
const problemCases: ReadonlyArray<readonly [name: string, symbols: UISymbols, version: string, problems: readonly string[]]> = [
	['an index of these symbols and version', symbols, '1.10.0', []],
	['a new version', symbols, '1.11.0', ['it is of 1.10.0 and the package is 1.11.0']],
	['a new export, component and prop', { exports: [...symbols.exports, 'useMore'], components: { ...symbols.components, UICardTitle: ['level'], UINew: [] } }, '1.10.0', ['it has no useMore, <UICardTitle level>, <UINew>']],
	['a component that is gone', { exports: symbols.exports, components: { UIButton: symbols.components['UIButton']! } }, '1.10.0', ['it still has <UICardTitle>']],
]

for (const [name, current, version, problems] of problemCases) {
	test(`the index is compared with the sources: ${name}`, () => {
		assert.deepEqual(uiSinceProblems(stored, current, version), problems)
	})
}

test('a prop that a component inherits from the types of another is dated by the release that has it', () => {
	const inherited = [
		release('2.0.0', {
			'app/components/Select/types.ts': 'export interface SelectBaseProps { describedBy?: string }\nexport interface UISelectProps extends SelectBaseProps {}',
			'app/components/Combobox/types.ts': "import type { SelectBaseProps } from '../Select/types'\nexport interface UIComboboxProps extends SelectBaseProps {}",
			'app/components/Combobox/Index.meeko': '<script>defineProps<UIComboboxProps>()</script>',
		}),
	]
	const { components } = uiSinceIndex({ exports: [], components: { UICombobox: ['describedBy', 'extra'] } }, inherited, '2.1.0')
	assert.deepEqual(components['UICombobox']?.props, { '2.0.0': ['describedBy'], '2.1.0': ['extra'] })
})

test('an event, a model, a snippet and a field of a prop are dated by the release that names them, wherever the type of the field lives', () => {
	const tabs = 'app/components/Tabs/Index.meeko'
	const history = [
		release('1.0.0', { [tabs]: '<script>defineProps<{ items: UITab[] }>(); defineEmits<{ change: [] }>()</script>', 'app/types/tab.ts': 'export interface UITab { label: string }', 'app/utils/badge.ts': 'export const badge = 1' }),
		release('1.1.0', { [tabs]: '<script>defineProps<{ items: UITab[] }>(); defineEmits<{ change: []; shown: [] }>(); defineModel(); defineSnippets<{ tab: [] }>()</script>', 'app/types/tab.ts': 'export interface UITab { label: string; badge?: string }' }),
	]
	const members = [
		{ name: 'model', word: 'defineModel' },
		{ name: 'on:change', word: 'change' },
		{ name: 'on:shown', word: 'shown' },
		{ name: 'snippet:tab', word: 'tab' },
		{ name: 'items.label', word: 'label', types: ['UITab'] },
		{ name: 'items.badge', word: 'badge', types: ['UITab'] },
		{ name: 'items.icon', word: 'icon', types: ['UITab'] },
	]
	const { components } = uiSinceIndex({ exports: [], components: { UITabs: ['items'] }, members: { UITabs: members } }, history, '1.2.0')
	assert.deepEqual(components['UITabs']?.members, { '1.0.0': ['items.label', 'on:change'], '1.1.0': ['items.badge', 'model', 'on:shown', 'snippet:tab'], '1.2.0': ['items.icon'] })
})

test('an event is dated by the release that declares it, not by a prop of the same name', () => {
	const block = 'app/components/CodeBlock/Index.meeko'
	const history = [
		release('1.8.0', { [block]: '<script>defineProps<{ copy?: boolean }>()</script>' }),
		release('1.9.0', { [block]: '<script>defineProps<{ copy?: boolean }>(); const emit = defineEmits<{ copy: [value: string] }>()</script>' }),
		release('1.10.0', { [block]: "<script>defineProps<{ copy?: boolean }>(); const emit = defineEmits<{ copy: [value: string] }>(); emit('copyError')</script>" }),
	]
	const members = [
		{ name: 'on:copy', word: 'copy' },
		{ name: 'on:copyError', word: 'copyError' },
	]
	const { components } = uiSinceIndex({ exports: [], components: { UICodeBlock: ['copy'] }, members: { UICodeBlock: members } }, history, '1.10.0')
	assert.deepEqual(components['UICodeBlock']?.props, { '1.8.0': ['copy'] })
	assert.deepEqual(components['UICodeBlock']?.members, { '1.9.0': ['on:copy'], '1.10.0': ['on:copyError'] })
})

test('a prop is dated by the declaration of its component in a module that declares several, not by the props of the others', () => {
	const history = [
		release('1.8.0', {
			'app/components/Toast.meeko': '<script>defineProps<UIToastProps>()</script>',
			'app/types/feedback.ts': 'export interface UIAlertProps { title?: string; description?: string }\nexport interface UIToastProps { text?: string; action?: UIToastAction }\ninterface UIToastAction { label: string }',
		}),
	]
	const { components } = uiSinceIndex({ exports: [], components: { UIToast: ['text', 'label', 'title', 'description'] } }, history, '2.4.0')
	assert.deepEqual(components['UIToast']?.props, { '1.8.0': ['label', 'text'], '2.4.0': ['description', 'title'] })
})
