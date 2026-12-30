import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// The tests read dist/: `bun run --filter create-meeko build` first (the `test` script does it). They run a copy
// of the package in a temporary folder, away from any node_modules, as npm installs it: no dependency can leak in.
const scratch = await mkdtemp(join(tmpdir(), 'create-meeko-'))
after(() => rm(scratch, { recursive: true, force: true }))
const installed = join(scratch, 'create-meeko')
await mkdir(join(installed, 'dist'), { recursive: true })
await copyFile(fileURLToPath(new URL('../package.json', import.meta.url)), join(installed, 'package.json'))
await copyFile(fileURLToPath(new URL('../dist/index.js', import.meta.url)), join(installed, 'dist', 'index.js'))
const cli = join(installed, 'dist', 'index.js')
const { version } = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'))

let folders = 0
/** Runs the CLI in a new empty folder, as `npm create meeko` would, without a terminal. */
async function create(args: readonly string[], userAgent?: string) {
	const cwd = join(scratch, String(folders++))
	await mkdir(cwd)
	const env = { ...process.env, npm_config_user_agent: userAgent ?? '' }
	const result = spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', timeout: 30_000 })
	return { cwd, code: result.status, stdout: result.stdout, stderr: result.stderr }
}

test('is an executable bundle', async () => {
	assert.ok((await readFile(cli, 'utf8')).startsWith('#!/usr/bin/env node\n'))
})

for (const [userAgent, manager] of [
	['pnpm/12.14.0 npm/? node/v24.0.0 linux x64', 'pnpm'],
	['npm/11.6.0 node/v24.0.0 linux x64 workspaces/false', 'npm'],
	['bun/1.4.5 npm/? node/v24.3.0 linux x64', 'bun'],
	['yarn/4.9.0 npm/? node/v24.0.0 linux x64', 'yarn'],
	[undefined, 'npm'],
]) {
	test(`creates the framework starter pinned to its own version and tells the ${manager} next steps`, async () => {
		const { cwd, code, stdout, stderr } = await create(['mi-app'], userAgent)
		const manifest = JSON.parse(await readFile(join(cwd, 'mi-app', 'package.json'), 'utf8'))

		assert.equal(code, 0, stderr)
		assert.equal(manifest.name, 'mi-app')
		assert.equal(manifest.dependencies['@meekojs/meeko'], version)
		assert.ok(existsSync(join(cwd, 'mi-app', 'app', 'pages', 'index.meeko')))
		assert.match(await readFile(join(cwd, 'mi-app', 'README.md'), 'utf8'), new RegExp(`^${manager} install$`, 'm'))
		assert.ok(stdout.includes(`Siguientes pasos:\n  cd mi-app\n  ${manager} install\n  ${manager} run dev\n`), stdout)
	})
}

test('adds the Docker deployment with --deploy docker', async () => {
	const { cwd, code, stdout, stderr } = await create(['mi-app', '--deploy=docker'])

	assert.equal(code, 0, stderr)
	assert.ok(existsSync(join(cwd, 'mi-app', 'Dockerfile')))
	assert.match(stdout, /Creado Dockerfile/)
})

const combinations: readonly (readonly [args: readonly string[], packages: readonly string[]])[] = [
	[['--yes'], []],
	[['--ui'], ['@meekojs/ui']],
	[['--i18n'], ['@meekojs/i18n']],
	[
		['--ui', '--i18n', '--deploy', 'docker', '-y'],
		['@meekojs/i18n', '@meekojs/ui'],
	],
]
for (const [args, packages] of combinations) {
	test(`${args.join(' ')} adds only what it asks for, pinned and installable at once`, async () => {
		const { cwd, code, stderr } = await create(['mi-app', ...args], 'bun/1.5.0 npm/? node/v24.0.0 linux x64')
		const read = (file: string) => readFile(join(cwd, 'mi-app', file), 'utf8')
		const manifest = JSON.parse(await read('package.json'))
		const delay = await read('bunfig.toml')
		const config = await read('meeko.config.ts')

		assert.equal(code, 0, stderr)
		assert.deepEqual(
			Object.keys(manifest.dependencies)
				.filter((name) => name !== '@meekojs/meeko')
				.sort(),
			packages,
		)
		for (const name of packages) {
			assert.ok(delay.includes(`"${name}@${manifest.dependencies[name]}"`), delay)
			assert.ok(config.includes(`'${name}'`), config)
		}
		assert.equal(existsSync(join(cwd, 'mi-app', 'app', 'locales', 'es', 'common.json')), packages.includes('@meekojs/i18n'))
		assert.equal(existsSync(join(cwd, 'mi-app', 'Dockerfile')), args.includes('docker'))
	})
}

test('without a directory nor a terminal, creates meeko-app', async () => {
	const { cwd, code, stderr } = await create([])

	assert.equal(code, 0, stderr)
	assert.ok(existsSync(join(cwd, 'meeko-app', 'meeko.config.ts')))
})

test('refuses a directory that holds other files and leaves them untouched', async () => {
	const cwd = join(scratch, 'busy')
	await mkdir(join(cwd, 'mi-app'), { recursive: true })
	await writeFile(join(cwd, 'mi-app', 'notes.txt'), 'mine')

	const result = spawnSync(process.execPath, [cli, 'mi-app'], { cwd, encoding: 'utf8', timeout: 30_000 })

	assert.equal(result.status, 1)
	assert.match(result.stderr, /no está vacío/)
	assert.equal(await readFile(join(cwd, 'mi-app', 'notes.txt'), 'utf8'), 'mine')
	assert.ok(!existsSync(join(cwd, 'mi-app', 'package.json')))
})

const refused: readonly (readonly [args: readonly string[], message: RegExp])[] = [
	[['mi-app', '--template', 'x'], /Unknown option '--template'/],
	[['mi-app', 'otra'], /sobra otra/],
	[['mi-app', '--deploy', 'fly'], /destino desconocido en --deploy: fly/],
]
for (const [args, message] of refused) {
	test(`rejects ${args.join(' ')} with a usage error and creates nothing`, async () => {
		const { cwd, code, stderr } = await create(args)

		assert.equal(code, 2)
		assert.match(stderr, message)
		assert.ok(!existsSync(join(cwd, 'mi-app')))
	})
}

test('prints its version', async () => {
	const { code, stdout } = await create(['--version'])

	assert.equal(code, 0)
	assert.equal(stdout, `${version}\n`)
})
