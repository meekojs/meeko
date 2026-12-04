import type { ESLint, Linter } from 'eslint'

import typescript from '@typescript-eslint/eslint-plugin'
import * as typescriptParser from '@typescript-eslint/parser'

import parser from './parser'
import attributesOrder from './rules/attributes-order'
import buttonHasType from './rules/button-has-type'
import htmlSelfClosing from './rules/html-self-closing'
import noAutofocus from './rules/no-autofocus'
import orderMacros from './rules/order-macros'
import orderSections from './rules/order-sections'
import paddingLineBetweenMacros from './rules/padding-line-between-macros'
import preferStaticBindings from './rules/prefer-static-bindings'
import preferUiComponents from './rules/prefer-ui-components'
import rulesOfComposables from './rules/rules-of-composables'
import uiColorTokens from './rules/ui-color-tokens'
import scriptTypeImports from './script-type-imports'

const componentTypeScript = {
	...typescript,
	rules: { ...typescript.rules, 'consistent-type-imports': scriptTypeImports },
}

const plugin: ESLint.Plugin & { configs: Record<string, Linter.Config[]> } = {
	meta: { name: '@meekojs/eslint-plugin', version: '0.1.0' },
	// utils 8 retains ESLint 9 context types while supporting ESLint 10 at runtime.
	rules: {
		'attributes-order': attributesOrder,
		'button-has-type': buttonHasType,
		'html-self-closing': htmlSelfClosing,
		'no-autofocus': noAutofocus,
		'order-macros': orderMacros,
		'order-sections': orderSections,
		'padding-line-between-macros': paddingLineBetweenMacros,
		'prefer-static-bindings': preferStaticBindings,
		'prefer-ui-components': preferUiComponents,
		'rules-of-composables': rulesOfComposables,
		'ui-color-tokens': uiColorTokens,
	} as unknown as ESLint.Plugin['rules'],
	configs: {},
}

plugin.configs.base = [
	{
		name: 'meeko/base',
		files: ['**/*.meeko'],
		plugins: { meeko: plugin },
		languageOptions: {
			// TypeScript-ESLint's AST is extended with scope-only template wrappers.
			parser: parser as unknown as Linter.Parser,
			parserOptions: { project: false, projectService: false },
			globals: Object.fromEntries(
				[
					'defineProps',
					'defineEmits',
					'defineExpose',
					'defineModel',
					'defineSnippets',
					'useElementRef',
					'MeekoLink',
					'MeekoOutlet',
					'MeekoAwait',
					'MeekoTeleport',
					'MeekoThemeToggle',
					'MeekoPopover',
					'MeekoSelect',
				].map((name) => [name, 'readonly' as const]),
			),
		},
	},
]

plugin.configs.composables = [
	{
		name: 'meeko/composables',
		files: ['**/*.{js,mjs,cjs,ts,tsx,mts,cts,meeko}'],
		plugins: { meeko: plugin },
		rules: { 'meeko/rules-of-composables': 'error' },
	},
	{
		name: 'meeko/composables-typescript',
		files: ['**/*.{ts,tsx,mts,cts}'],
		languageOptions: { parser: typescriptParser as unknown as Linter.Parser, parserOptions: { project: false, projectService: false } },
	},
]

plugin.configs.recommended = [
	...plugin.configs.base,
	...plugin.configs.composables,
	{
		name: 'meeko/recommended',
		files: ['**/*.meeko'],
		plugins: { '@typescript-eslint': componentTypeScript as unknown as ESLint.Plugin },
		rules: {
			'no-undef': 'off',
			'no-unused-vars': 'off',
			'@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
			'meeko/button-has-type': 'warn',
			'meeko/no-autofocus': 'warn',
		},
	},
]

export default plugin
export { parser }
