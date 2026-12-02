import { fileURLToPath } from 'node:url'
import { type Config } from 'prettier'

import type { MeekoPrettierOptions } from './packages/prettier-plugin/dist/index.js'

// By path and not as a dependency of the root package, like the ESLint plugin in eslint.config.ts: the sources of
// the internal packages the root depends on go into Turborepo's global hash. `pnpm tooling:build` builds it.
const meekoPlugin = fileURLToPath(new URL('./packages/prettier-plugin/dist/index.js', import.meta.url))

const config: Config & MeekoPrettierOptions & { cssDeclarationSorterKeepOverrides: boolean; cssDeclarationSorterOrder: 'concentric-css' } = {
	plugins: [meekoPlugin, 'prettier-plugin-css-order', 'prettier-plugin-packagejson'],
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
