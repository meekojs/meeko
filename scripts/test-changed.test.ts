import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { importsOf, main, mapChanged, parseArguments, parseRunner, resolveImport } from './test-changed.ts'

/** Árbol temporal con un paquete `alpha` (`bun test` tras el build), uno `beta` (node --test) y uno `gamma` sin runner. */
async function withTree(files: Record<string, unknown>, action: (root: string) => unknown) {
	const root = await mkdtemp(join(tmpdir(), 'meeko-test-changed-'))
	try {
		const manifests = {
			'packages/alpha/package.json': { name: '@x/alpha', scripts: { test: 'bun run build && bun test --isolate ./tests/*.test.ts' } },
			'packages/beta/package.json': { name: '@x/beta', scripts: { test: 'node --test tests/*.test.ts' } },
			'packages/gamma/package.json': { name: '@x/gamma', scripts: {} },
		}
		for (const [path, content] of Object.entries({ ...manifests, ...files })) {
			await mkdir(dirname(join(root, path)), { recursive: true })
			await writeFile(join(root, path), typeof content === 'string' ? content : JSON.stringify(content))
		}
		await action(root)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
}

const testsOf = (result: ReturnType<typeof mapChanged>, name: string) => [...([...result.runs].find(([pkg]) => pkg.name === name)?.[1] ?? [])].map(([file]) => file).sort()

test('reads the runner of a test script', () => {
	assert.deepEqual(parseRunner('bun run build && bun test --isolate ./tests/*.test.ts'), ['bun', 'test', '--isolate'])
	assert.deepEqual(parseRunner('node --import tsx --test tests/*.test.ts'), ['node', '--import', 'tsx', '--test'])
	assert.equal(parseRunner('vitest run'), undefined)
})

test('extracts static relative imports only', () => {
	const text = "import a from './a'\nimport type { B } from '../b.js'\nexport * from './c'\nimport './d'\nconst e = await import('./e.ts')\nimport x from 'pkg'\nimport y from '@scope/pkg/sub'"
	assert.deepEqual(importsOf(text).sort(), ['../b.js', './a', './c', './d', './e.ts'])
})

test('resolves extensions and index files', () => {
	const files = new Set(['p/src/a.ts', 'p/src/dir/index.ts', 'p/src/m.mjs'])
	assert.equal(resolveImport('./a', 'p/src/x.ts', files), 'p/src/a.ts')
	assert.equal(resolveImport('./a.js', 'p/src/x.ts', files), 'p/src/a.ts')
	assert.equal(resolveImport('./dir', 'p/src/x.ts', files), 'p/src/dir/index.ts')
	assert.equal(resolveImport('./m.mjs', 'p/src/x.ts', files), 'p/src/m.mjs')
	assert.equal(resolveImport('./missing', 'p/src/x.ts', files), undefined)
})

test('a changed test file runs itself', async () => {
	await withTree({ 'packages/alpha/tests/one.test.ts': '', 'packages/alpha/tests/two.test.ts': '' }, (root) => {
		const result = mapChanged(root, ['packages/alpha/tests/one.test.ts'])
		assert.deepEqual(testsOf(result, '@x/alpha'), ['packages/alpha/tests/one.test.ts'])
	})
})

test('maps a source file to the tests that import it, transitively', async () => {
	await withTree(
		{
			'packages/alpha/src/leaf.ts': 'export const leaf = 1',
			'packages/alpha/src/mid.ts': "export { leaf } from './leaf'",
			'packages/alpha/tests/uses-mid.test.ts': "import { leaf } from '../src/mid'",
			'packages/alpha/tests/uses-helper.test.ts': "import './helper'",
			'packages/alpha/tests/helper.ts': "import '../src/leaf'",
			'packages/alpha/tests/unrelated.test.ts': 'export {}',
		},
		(root) => {
			const result = mapChanged(root, ['packages/alpha/src/leaf.ts'])
			assert.deepEqual(testsOf(result, '@x/alpha'), ['packages/alpha/tests/uses-helper.test.ts', 'packages/alpha/tests/uses-mid.test.ts'])
			assert.deepEqual(result.unmatched, [])
		},
	)
})

test('caps transitive dependents but never the direct ones', async () => {
	await withTree(
		{
			'packages/alpha/src/leaf.ts': '',
			'packages/alpha/src/mid.ts': "import './leaf'",
			'packages/alpha/tests/direct.test.ts': "import '../src/leaf'",
			'packages/alpha/tests/far.test.ts': "import '../src/mid'",
		},
		(root) => {
			const result = mapChanged(root, ['packages/alpha/src/leaf.ts'], { maxTransitive: 0 })
			assert.deepEqual(testsOf(result, '@x/alpha'), ['packages/alpha/tests/direct.test.ts'])
			assert.deepEqual(result.capped, [{ file: 'packages/alpha/src/leaf.ts', count: 1 }])
		},
	)
})

test('falls back to the name of the file, then of its folder, when tests run dist instead of src', async () => {
	await withTree(
		{
			'packages/alpha/src/framework/dev-portless.ts': '',
			'packages/alpha/src/framework/other-thing.ts': '',
			'packages/alpha/tests/dev-portless-cli.test.ts': "spawn('dist/cli.js')",
			'packages/alpha/tests/framework-routes.test.ts': '',
			'packages/alpha/tests/unrelated.test.ts': '',
		},
		(root) => {
			const byName = mapChanged(root, ['packages/alpha/src/framework/dev-portless.ts'])
			assert.deepEqual(testsOf(byName, '@x/alpha'), ['packages/alpha/tests/dev-portless-cli.test.ts'])
			const byFolder = mapChanged(root, ['packages/alpha/src/framework/other-thing.ts'])
			assert.deepEqual(testsOf(byFolder, '@x/alpha'), ['packages/alpha/tests/framework-routes.test.ts'])
		},
	)
})

test('never schedules e2e files and does not run the full suite for unmatched files', async () => {
	await withTree(
		{
			'packages/beta/src/zzz.ts': '',
			'packages/beta/tests/zzz.e2e.ts': '',
			'packages/beta/tests/other.test.ts': '',
			'packages/gamma/src/qqqq.ts': '',
			'docs/readme.md': '',
		},
		(root) => {
			const result = mapChanged(root, ['packages/beta/tests/zzz.e2e.ts', 'packages/beta/src/zzz.ts', 'packages/gamma/src/qqqq.ts', 'docs/readme.md', 'packages/beta/src/gone.ts'])
			assert.deepEqual(testsOf(result, '@x/beta'), [])
			assert.deepEqual(
				result.skipped.map(({ file }) => file),
				['packages/beta/tests/zzz.e2e.ts'],
			)
			assert.deepEqual(result.unmatched.map(({ file }) => file).sort(), ['docs/readme.md', 'packages/beta/src/gone.ts', 'packages/beta/src/zzz.ts', 'packages/gamma/src/qqqq.ts'])
			assert.equal(result.runs.size, 0)
		},
	)
})

/** Paquete del núcleo cuyo `package:smoke` deja un marcador y termina con `status`. */
const core = (status = 0) => ({
	'packages/meeko/package.json': { name: '@meekojs/meeko', scripts: { 'package:smoke': `node smoke.mjs ${status}` } },
	'packages/meeko/smoke.mjs': "import { writeFileSync } from 'node:fs'\nwriteFileSync('smoke-ran', '')\nprocess.exitCode = Number(process.argv[2])",
})

/** Ejecuta la orden sobre `paths` y devuelve su código de salida y lo que imprime. */
async function runCommand(context: TestContext, root: string, argv: string[], paths: string[]) {
	const output: string[] = []
	context.mock.method(console, 'log', (line: string) => output.push(line))
	const status = await main([...argv, ...paths.map((path) => join(root, path))], root)
	return { status, output: output.join('\n') }
}

test('builds a package before its tests, and an app only when a test names dist', async (context) => {
	const manifest = (name: string) => ({ name, scripts: { build: 'exit 0', test: 'bun test' } })
	const files = {
		'packages/core/package.json': manifest('@x/core'),
		'packages/core/tests/linked.test.ts': '',
		'apps/site/package.json': manifest('@x/site'),
		'apps/site/tests/unit.test.ts': '',
		'apps/shop/package.json': manifest('@x/shop'),
		'apps/shop/tests/output.test.ts': "read('dist/index.html')",
	}
	await withTree(files, async (root) => {
		const tests = Object.keys(files).filter((file) => file.endsWith('.test.ts'))
		const { output } = await runCommand(context, root, ['--list'], tests)
		assert.match(output, /packages\/core \[.*\(construye dist antes\)/)
		assert.match(output, /apps\/shop \[.*\(construye dist antes\)/)
		assert.doesNotMatch(output, /apps\/site \[.*construye/)
	})
})

test('runs the package smoke only for changes to what the core publishes', async () => {
	const published = ['src/index.ts', 'src/framework/removed.ts', 'package.json', 'bin/meeko.js', 'tsconfig.json', 'tsconfig.build.json'].map((file) => `packages/meeko/${file}`)
	const builders = ['scripts/build-package.ts']
	const unpublished = ['packages/meeko/tests/package-consumer.ts', 'packages/meeko/tsconfig.test.json', 'packages/meeko/scripts/run-tests.ts', 'packages/meeko/src/notes.md', 'packages/meeko/README.md', 'apps/meeko/src/index.ts', 'docs/testing.md']
	await withTree(core(), (root) => {
		for (const file of [...published, ...builders]) assert.deepEqual(mapChanged(root, [file]).smoke, [file], file)
		for (const file of unpublished) assert.deepEqual(mapChanged(root, [file]).smoke, [], file)
	})
})

test('lists the package smoke in the plan without running it', async (context) => {
	await withTree(core(1), async (root) => {
		const { status, output } = await runCommand(context, root, ['--list'], ['packages/meeko/src/index.ts'])
		assert.equal(status, 0)
		assert.match(output, /bun run package:smoke {2}<- packages\/meeko\/src\/index\.ts/)
		assert.equal(existsSync(join(root, 'packages/meeko/smoke-ran')), false)
	})
})

test('omits the package smoke with --no-build, because packing builds dist', async (context) => {
	await withTree(core(1), async (root) => {
		const { status, output } = await runCommand(context, root, ['--no-build'], ['packages/meeko/src/index.ts'])
		assert.equal(status, 0)
		assert.match(output, /package:smoke {2}\(--no-build/)
		assert.equal(existsSync(join(root, 'packages/meeko/smoke-ran')), false)
	})
})

for (const [result, smokeStatus] of [
	['succeeds', 0],
	['fails', 1],
] as const) {
	test(`runs the package smoke after failing tests and reports that it ${result}`, async (context) => {
		await withTree({ ...core(smokeStatus), 'packages/beta/tests/broken.test.ts': "throw new Error('broken')" }, async (root) => {
			const { status, output } = await runCommand(context, root, [], ['packages/beta/tests/broken.test.ts', 'packages/meeko/src/index.ts'])
			assert.equal(status, 1)
			assert.equal(existsSync(join(root, 'packages/meeko/smoke-ran')), true)
			assert.match(output, smokeStatus ? /FALLA packages\/meeko: package:smoke/ : /ok {4}packages\/meeko: package:smoke/)
		})
	})
}

test('parses the command line', () => {
	assert.deepEqual(parseArguments(['--list', '--no-build', '--base', 'main', '--timeout', '30', 'a.ts']), { base: 'main', list: true, build: false, timeout: 30, maxTransitive: 25, paths: ['a.ts'] })
	assert.throws(() => parseArguments(['--nope']), /desconocida/)
	assert.throws(() => parseArguments(['--timeout', 'x']), /timeout/)
})
