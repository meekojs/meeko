import { defineConfig } from 'tsdown'

// Shared by the packages whose `build` runs `tsdown -c ../../tsdown.config.ts`: it builds the
// package of the working directory, one ESM module per source module, with its declarations. tsdown
// is a dependency of the root package: it resolves the TypeScript 6 API of the root (`catalog:typescript6`)
// for the declarations, which TypeScript 7 would emit with the deprecated `tsgo`. No package of this
// workspace uses it since the ESLint and Prettier plugins moved to their own repositories.
export default defineConfig({
	cwd: process.cwd(),
	entry: ['src/**/*.ts'],
	unbundle: true,
	format: 'esm',
	target: 'es2022',
	fixedExtension: false,
	dts: true,
	sourcemap: true,
	deps: { neverBundle: true },
})
