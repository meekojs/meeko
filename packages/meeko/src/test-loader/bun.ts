import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { fallbackFile, withAutoImports } from './hooks'

// The part of Bun's plugin API used here, so this module type-checks without @types/bun.
declare const Bun: {
	plugin(plugin: { name: string; setup(build: { onResolve(options: { filter: RegExp }, resolve: (args: { path: string; importer: string }) => { path: string } | undefined): void; onLoad(options: { filter: RegExp }, load: (args: { path: string }) => { contents: string; loader: 'ts' | 'tsx' }): void }): void }): void
}

Bun.plugin({
	name: 'meeko-test-loader',
	setup(build) {
		// Relative imports and directories Bun resolves as the project does; the aliases of
		// `meeko.config.ts` it does not know. `undefined` leaves the specifier to Bun.
		build.onResolve({ filter: /^[^./]/ }, ({ path, importer }) => {
			if (!importer || /[\\/]node_modules[\\/]/.test(importer)) return undefined
			const file = fallbackFile(path, pathToFileURL(importer).href)
			return file ? { path: file } : undefined
		})
		// A plugin of the runtime must answer every file it matches: only those that may change, and as they were.
		build.onLoad({ filter: /[\\/](?:app|server|shared)[\\/].*\.[cm]?tsx?$/ }, ({ path }) => {
			const source = readFileSync(path, 'utf8')
			return { contents: withAutoImports(path, source) ?? source, loader: path.endsWith('x') ? 'tsx' : 'ts' }
		})
	},
})
