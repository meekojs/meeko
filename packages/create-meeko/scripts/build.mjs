// Bundles the CLI and the starter of `meeko init-framework` (packages/meeko/src/framework) into one file
// without runtime dependencies: `npm create meeko` downloads a few kilobytes instead of the whole core.
import { build } from 'esbuild'
import { chmod, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const outfile = fileURLToPath(new URL('../dist/index.js', import.meta.url))

await rm(fileURLToPath(new URL('../dist', import.meta.url)), { recursive: true, force: true })
await build({
	absWorkingDir: root,
	entryPoints: ['src/index.ts'],
	outfile,
	bundle: true,
	platform: 'node',
	format: 'esm',
	target: 'node24',
	// Only Node built-ins may stay outside the bundle: the package has no dependencies.
	packages: 'bundle',
	external: ['node:*'],
	banner: { js: '#!/usr/bin/env node' },
	legalComments: 'none',
	logLevel: 'warning',
})
await chmod(outfile, 0o755)
