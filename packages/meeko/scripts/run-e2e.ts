import { spawnSync } from 'node:child_process'

const suites = [
	'browser',
	'conditional-chains',
	'create-id',
	'svg-template',
	'editor-bridge',
	'devtools-config',
	'teleport',
	'model-props',
	'scoped-styles',
	'document-html',
	'scroll-restoration',
	'hydration-errors',
	'lazy-components',
	'lazy-load',
	'link-prefetch-data',
	'leave-guard',
	'chunk-styles',
	'static-spa',
	'component-is-content',
	'style-binding',
	'pwa',
	'testing',
]

const requested = process.argv.slice(2)
const selection = [...new Set(requested.map((name) => name.replace(/^tests\//, '').replace(/\.e2e\.ts$/, '')))]
const unknown = selection.filter((name) => !suites.includes(name))
if (unknown.length > 0) {
	console.error(`Suites E2E desconocidas: ${unknown.join(', ')}\nDisponibles: ${suites.join(', ')}`)
	process.exit(1)
}

const selected = selection.length > 0 ? selection : suites
const env = { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=8192' }

function run(command: string, args: string[]): void {
	const result = spawnSync(command, args, { env, stdio: 'inherit', windowsHide: true, timeout: 60 * 60 * 1000 })
	if (result.error) throw result.error
	if (result.status !== 0) process.exit(result.status ?? 1)
}

if (selected.includes('browser')) {
	run('bun', ['run', 'example:bundle:prepared'])
	run('bun', ['run', 'vite:build'])
}
run(process.execPath, ['--import', 'tsx', '--test', ...selected.map((name) => `tests/${name}.e2e.ts`)])
