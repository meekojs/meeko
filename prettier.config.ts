import type { MeekoPrettierOptions } from '@meekojs/prettier-plugin'

import { type Config } from 'prettier'

// The published plugin, a devDependency of the root package (`catalog:`) like the ESLint plugin in eslint.config.ts.
// It lives in its own repository, so building it is no part of this workspace's tasks.
const config: Config & MeekoPrettierOptions & { cssDeclarationSorterKeepOverrides: boolean; cssDeclarationSorterOrder: 'concentric-css' } = {
	plugins: ['@meekojs/prettier-plugin', 'prettier-plugin-css-order', 'prettier-plugin-packagejson'],
	cssDeclarationSorterKeepOverrides: false,
	cssDeclarationSorterOrder: 'concentric-css',
	endOfLine: 'auto',
	// The plugin keeps the text of a template only with 'css' or 'strict': 'ignore' hands the whitespace to Prettier's HTML printer, which adds or drops visible spaces (a space before a comma after <code>).
	htmlWhitespaceSensitivity: 'css',
	meekoIndentSections: true,
	overrides: [
		// The examples of the documentation are `html` fences in Meeko syntax. Prettier's HTML parser would
		// change what they say: `<Content />` becomes `<content />` and a lone `<form>` gets closed.
		{
			files: '*.md',
			options: { embeddedLanguageFormatting: 'off' },
		},
	],
	printWidth: 800,
	semi: false,
	singleAttributePerLine: true,
	singleQuote: true,
	tabWidth: 2,
	useTabs: true,
}

export default config
