import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

import { compile } from '../dist/compiler.js'
import { initFrameworkProject } from '../dist/framework/init.js'
import { starterPackages } from '../dist/framework/starter.js'
import { nodeCommand } from './helpers/node-command.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

test('framework starter creates routable SSR/client sources and refuses overwrite', async () => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-framework-init-'))
	const target = join(root, 'app')
	try {
		assert.equal(await initFrameworkProject(target), target)
		const packageFile = JSON.parse(await readFile(join(target, 'package.json'), 'utf8')) as {
			scripts: Record<string, string>
			dependencies: Record<string, string>
		}
		assert.equal(packageFile.scripts.dev, 'meeko dev .')
		assert.equal(packageFile.scripts.check, 'meeko check .')
		assert.equal(packageFile.scripts.build, 'meeko build .')
		assert.equal(packageFile.scripts.start, 'meeko start .')
		assert.ok(packageFile.dependencies['@meekojs/meeko'])
		for (const file of ['app/app.meeko', 'app/error.meeko', 'app/components/Counter.meeko', 'app/layouts/default.meeko', 'app/pages/index.meeko']) {
			assert.match(compile(await readFile(join(target, file), 'utf8'), join(target, file)).code, /renderComponent|renderWithState/, file)
		}
		const tsconfig = JSON.parse(await readFile(join(target, 'tsconfig.json'), 'utf8')) as {
			references: { path: string }[]
		}
		assert.deepEqual(
			tsconfig.references.map(({ path }) => path),
			['./.meeko/tsconfig.app.json', './.meeko/tsconfig.server.json', './.meeko/tsconfig.shared.json', './.meeko/tsconfig.config.json', './.meeko/tsconfig.tests.json'],
		)
		const envExample = await readFile(join(target, '.env.example'), 'utf8')
		assert.match(envExample, /^# MEEKO_REDIS_URL=/m)
		assert.match(envExample, /^# MEEKO_PUBLIC_ORIGIN=/m)
		assert.doesNotMatch(envExample, /^(?!#)\s*\w+=/m, 'the example sets nothing by default')
		assert.match(await readFile(join(target, '.gitignore'), 'utf8'), /^\.env$/m)
		for (const file of ['server/session.ts', 'app/entry-client.ts', 'server/entry.ts', 'server.mjs', 'vite.config.ts', 'vite.server.config.ts', 'tsconfig.app.json', 'tsconfig.server.json', 'tsconfig.shared.json']) {
			await assert.rejects(readFile(join(target, file), 'utf8'), /ENOENT/)
		}
		await assert.rejects(initFrameworkProject(target), /El destino no está vacío/)
		const cliTarget = join(root, 'cli-app')
		const cli = spawnSync(process.execPath, [resolve('dist/cli.js'), 'init-framework', cliTarget], { encoding: 'utf8' })
		assert.equal(cli.status, 0, cli.stderr)
		assert.equal((JSON.parse(await readFile(join(cliTarget, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts.dev, 'meeko dev .')
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

/** Creates a project, checks it, builds it and runs its own test; returns the prerendered home page. */
async function runNewProject(context: TestContext, features: { ui?: boolean; i18n?: boolean }): Promise<{ target: string; home: string }> {
	const target = await tempProject(context, 'framework-init-run')
	await initFrameworkProject(target, features)
	await linkRepositoryPackages(target)
	// The optional packages are installed for the webs of this repository, not at its root. Copied, as an
	// install leaves them: on Windows the repository may be on another drive, with no relative path to it.
	for (const name of [...(features.ui ? ['ui', 'icon'] : []), ...(features.i18n ? ['i18n'] : [])]) {
		await cp(await realpath(resolve('../../apps/meeko/node_modules/@meekojs', name)), join(target, 'node_modules/@meekojs', name), { recursive: true })
	}
	const run = (args: readonly string[]) => {
		// Inside this suite's runner NODE_TEST_CONTEXT would make the child a worker of ours, and a real store would hide a start without one.
		const { NODE_TEST_CONTEXT: _context, MEEKO_REDIS_URL: _redis, ...env } = process.env
		return spawnSync(nodeCommand, args, { cwd: target, encoding: 'utf8', env })
	}
	const cli = resolve('dist/cli.js')

	const check = run([cli, 'check', '.', '--max-warnings', '0'])
	const build = run([cli, 'build', '.'])
	const tests = run(['--import', '@meekojs/meeko/test-loader', '--test', 'tests/*.test.ts'])

	assert.equal(check.status, 0, `${check.stdout}${check.stderr}`)
	assert.equal(build.status, 0, `${build.stdout}${build.stderr}`)
	assert.doesNotMatch(build.stderr, /MEEKO_REDIS_URL/)
	assert.equal(tests.status, 0, `${tests.stdout}${tests.stderr}`)
	return { target, home: await readFile(join(target, '.meeko/output/node/prerender/index.html'), 'utf8') }
}

test('a new project checks, builds, starts in production without configuration and passes its own test', { timeout: 240_000 }, async (context) => {
	const { home } = await runNewProject(context, {})

	assert.match(home, /<html lang="en"/)
	assert.match(home, /<title>[^<]+<\/title>/)
	assert.match(home, /<meta name="description" content="[^"]+"/)
	assert.match(home, /<link rel="icon"[^>]+href="\/favicon\.svg"/)
})

for (const features of [{ ui: true }, { i18n: true }, { ui: true, i18n: true }] as const) {
	const names = Object.keys(features).join(' and ')
	test(`a new project with ${names} checks, builds and passes its own test`, { timeout: 240_000 }, async (context) => {
		const { target, home } = await runNewProject(context, features)

		assert.match(home, /<html lang="en"[^]*Your app is running/)
		if ('i18n' in features) assert.match(await readFile(join(target, '.meeko/output/node/prerender/es/index.html'), 'utf8'), /<html lang="es"[^]*Tu aplicación está funcionando/)
		if ('ui' in features) assert.match(home, /class="ui-card/)
	})
}

test('the optional packages of the starter are versions that the webs of Meeko accept', async () => {
	const { workspaces } = JSON.parse(await readFile(resolve('../../package.json'), 'utf8')) as { workspaces: { catalog: Record<string, string> } }
	for (const { name, version } of Object.values(starterPackages)) {
		const [, major, minor] = /^\^(\d+)\.(\d+)\./.exec(workspaces.catalog[name]!)!
		const [ownMajor, ownMinor] = version.split('.')
		assert.equal(ownMajor, major, name)
		assert.ok(Number(ownMinor) >= Number(minor), `${name}@${version} is older than ${workspaces.catalog[name]}`)
	}
})

test('a package.json from npm init gets the test script of the template, and any other test script stays', async (context) => {
	for (const [test, expected] of [
		['echo "Error: no test specified" && exit 1', /^meeko build \. && node .*--test/],
		['vitest', /^vitest$/],
	] as const) {
		const target = await tempProject(context, 'framework-init-scripts')
		await writeFile(join(target, 'package.json'), JSON.stringify({ scripts: { test } }))
		await initFrameworkProject(target)
		const { scripts } = JSON.parse(await readFile(join(target, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
		assert.match(scripts.test!, expected)
	}
})

test('init and init-framework accept the same destinations: only .git, or a package.json with bun.lock', async () => {
	const { initProject } = await import('../src/init.ts')
	const { initFrameworkProject: initFramework } = await import('../src/framework/init.ts')
	const { mkdir } = await import('node:fs/promises')
	const root = await mkdtemp(join(tmpdir(), 'meeko-init-destinations-'))
	try {
		for (const [name, create] of [
			['init', initProject],
			['init-framework', initFramework],
		] as const) {
			// A fresh `git init`.
			const repository = join(root, `${name}-git`)
			await mkdir(join(repository, '.git'), { recursive: true })
			assert.equal(await create(repository), repository, name)
			await readFile(join(repository, 'package.json'), 'utf8')
			// A package started with Bun.
			const bun = join(root, `${name}-bun`)
			await mkdir(bun, { recursive: true })
			await writeFile(join(bun, 'package.json'), '{}\n')
			await writeFile(join(bun, 'bun.lock'), '{}\n')
			assert.equal(await create(bun), bun, name)
			// A lockfile without its package.json belongs to something else.
			const orphan = join(root, `${name}-orphan`)
			await mkdir(orphan, { recursive: true })
			await writeFile(join(orphan, 'bun.lock'), '{}\n')
			await assert.rejects(create(orphan), { message: `El destino no está vacío: ${orphan} (sin package.json)` }, name)
			const busy = join(root, `${name}-busy`)
			await mkdir(busy, { recursive: true })
			await writeFile(join(busy, 'notes.txt'), 'x\n')
			await assert.rejects(create(busy), { message: `El destino no está vacío: ${busy} (notes.txt)` }, name)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
