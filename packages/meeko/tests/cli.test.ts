import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

function cli(...args: string[]) {
	return spawnSync(process.execPath, [resolve('dist/cli.js'), ...args], { encoding: 'utf8' })
}

function cliWithoutPath(...args: string[]) {
	const env: NodeJS.ProcessEnv = { ...process.env }
	for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key]
	return spawnSync(process.execPath, [resolve('dist/cli.js'), ...args], { encoding: 'utf8', env: { ...env, PATH: '' } })
}

test('meeko --version prints the package version', async () => {
	const { version } = JSON.parse(await readFile(resolve('package.json'), 'utf8')) as { version: string }
	for (const flag of ['--version', '-v']) {
		const result = cli(flag)
		assert.equal(result.status, 0, result.stderr)
		assert.equal(result.stdout, `${version}\n`)
	}
})

test('meeko --help prints usage to stdout and succeeds', () => {
	for (const flag of ['--help', '-h', 'help']) {
		const result = cli(flag)
		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /^Uso: meeko dev/)
		assert.equal(result.stderr, '')
	}
})

test('an unknown command names the command before the usage and fails', () => {
	const result = cli('unknown')
	assert.equal(result.status, 1)
	assert.match(result.stderr, /^Comando desconocido: unknown\n\nUso: meeko dev/)
})

test('meeko --help lists build adapters and preview', () => {
	const result = cli('--help')
	assert.match(result.stdout, /meeko build \[directorio\] \[--adapter <node\|cloudflare\|deno\|bun\|static>\]/)
	assert.match(result.stdout, /meeko preview \[directorio\] \[--adapter <node\|cloudflare\|bun\|deno\|static>\]/)
})

test('meeko build rejects unknown adapters before building', async () => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-cli-adapter-'))
	try {
		const unknown = cli('build', root, '--adapter', 'lambda')
		assert.equal(unknown.status, 1)
		assert.match(unknown.stderr, /Adaptador desconocido: lambda; usa node, cloudflare, deno, bun o static/)
		const missing = cli('build', root, '--adapter')
		assert.equal(missing.status, 1)
		assert.match(missing.stderr, /^Falta el nombre del adaptador en --adapter de build\n\nUso: meeko dev/)
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('meeko preview requires the adapter output and names a missing runtime', async () => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-cli-preview-adapter-'))
	try {
		for (const [adapter, file] of [
			['bun', 'index.js'],
			['deno', 'main.js'],
		] as const) {
			const missing = cli('preview', root, '--adapter', adapter)
			assert.equal(missing.status, 1)
			assert.match(missing.stderr, new RegExp(`No hay build de producción en .*${file.replace('.', '\\.')}; ejecuta meeko build --adapter ${adapter}`))
			const output = join(root, '.meeko', 'output', adapter)
			await mkdir(output, { recursive: true })
			await writeFile(join(output, file), '', 'utf8')
			const runtime = cliWithoutPath('preview', root, `--adapter=${adapter}`)
			assert.equal(runtime.status, 1)
			assert.match(runtime.stderr, new RegExp(`${adapter === 'bun' ? 'Bun' : 'Deno'} no está instalado o no está en el PATH`))
		}
		// wrangler dev needs the generated configuration next to the Worker bundle.
		for (const args of [['--adapter', 'cloudflare'], ['--adapter=cloudflare']]) {
			const missing = cli('preview', root, ...args)
			assert.equal(missing.status, 1)
			assert.match(missing.stderr, /No hay build de producción en .*wrangler\.jsonc; ejecuta meeko build --adapter cloudflare/)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('meeko start and preview require the Node build output', async () => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-cli-preview-'))
	try {
		for (const command of ['start', 'preview']) {
			const result = cli(command, root)
			assert.equal(result.status, 1)
			assert.match(result.stderr, /No hay build de producción en .*index\.mjs; ejecuta meeko build/)
		}
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

const nodeStub = 'export async function start() { console.log("the Node output"); return { workers: 1 } }\n'
/** What `meeko start` does with each configuration and the outputs that `meeko build` left. */
const startCases: readonly { readonly name: string; readonly config: string; readonly outputs: Readonly<Record<string, string>>; readonly status: number; readonly expected: RegExp }[] = [
	{ name: 'runs the output of the bun adapter with Bun', config: "{ server: { adapter: 'bun' } }", outputs: { 'bun/index.js': '' }, status: 1, expected: /Bun no está instalado o no está en el PATH/ },
	{ name: 'runs the output of the deno adapter with Deno', config: "{ server: { adapter: 'deno' } }", outputs: { 'deno/main.js': '' }, status: 1, expected: /Deno no está instalado o no está en el PATH/ },
	{ name: 'follows the configuration when an older Node output is still there', config: "{ server: { adapter: 'bun' } }", outputs: { 'node/index.mjs': nodeStub, 'bun/index.js': '' }, status: 1, expected: /Bun no está instalado/ },
	{ name: 'serves the only output, of Node, without reading the configuration', config: '(() => { throw new Error("the configuration was read") })()', outputs: { 'node/index.mjs': nodeStub }, status: 0, expected: /^the Node output\n$/ },
	{ name: 'names the command of the missing output', config: "{ server: { adapter: 'bun' } }", outputs: {}, status: 1, expected: /No hay build de producción en .*index\.js; ejecuta meeko build --adapter bun\n/ },
	{ name: 'tells how to run the output of another adapter', config: '{}', outputs: { 'bun/index.js': '' }, status: 1, expected: /No hay build de producción en .*index\.mjs; ejecuta meeko build, o arranca la salida de bun con meeko preview --adapter bun\n/ },
	{ name: 'sends the cloudflare adapter to meeko preview', config: "{ server: { adapter: 'cloudflare' } }", outputs: { 'cloudflare/worker.js': '' }, status: 1, expected: /meeko start sirve .*cloudflare.*usa meeko preview/ },
	{ name: 'sends the static adapter to meeko preview', config: "{ server: { adapter: 'static' } }", outputs: { 'static/index.html': '' }, status: 1, expected: /meeko start sirve .*static.*usa meeko preview/ },
]

for (const { name, config, outputs, status, expected } of startCases) {
	test(`meeko start ${name}`, async () => {
		const root = await mkdtemp(join(tmpdir(), 'meeko-cli-start-'))
		try {
			await writeFile(join(root, 'meeko.config.ts'), `export default ${config}\n`, 'utf8')
			for (const [file, source] of Object.entries(outputs)) {
				const path = join(root, '.meeko', 'output', ...file.split('/'))
				await mkdir(dirname(path), { recursive: true })
				await writeFile(path, source, 'utf8')
			}
			const result = cliWithoutPath('start', root)
			assert.match(status === 0 ? result.stdout : result.stderr, expected)
			assert.equal(result.status, status, result.stderr)
		} finally {
			await rm(root, { recursive: true, force: true })
		}
	})
}
