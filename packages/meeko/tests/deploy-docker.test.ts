import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

import { createServerApp, defineServerMiddleware } from '../dist/framework-server.js'
import { dockerBunVersion, writeDockerDeployment } from '../dist/framework/deploy-docker.js'
import { initFrameworkProject } from '../dist/framework/init.js'
import { serveNode } from '../dist/node.js'
import { nodeCommand } from './helpers/node-command.ts'

const cli = resolve('dist/cli.js')

/** A temporary project directory with the given files, removed when the test ends. */
async function project(t: TestContext, files: Record<string, string>): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), 'meeko-docker-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	for (const [name, content] of Object.entries(files)) {
		await mkdir(join(root, name, '..'), { recursive: true })
		await writeFile(join(root, name), content)
	}
	return root
}

const manifest = (extra: object = {}): string => JSON.stringify({ name: 'app', dependencies: { '@meekojs/meeko': '2.0.0' }, ...extra })

test('init-framework --deploy docker creates the project with its production image files', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-docker-new-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	const target = join(root, 'app')
	const result = spawnSync(process.execPath, [cli, 'init-framework', target, '--deploy', 'docker'], { encoding: 'utf8' })
	assert.equal(result.status, 0, result.stderr)
	const dockerfile = await readFile(join(target, 'Dockerfile'), 'utf8')
	assert.match(dockerfile, /^USER node$/m)
	assert.match(dockerfile, /MEEKO_HOST=0\.0\.0\.0/)
	assert.match(dockerfile, /CMD \["node_modules\/\.bin\/meeko", "start", "\."\]/)
	assert.match(dockerfile, /HEALTHCHECK[^]*127\.0\.0\.1[^]*\/healthz/)
	assert.doesNotMatch(dockerfile, /curl/)
	assert.match(dockerfile, /^ARG COMMIT_SHA=unknown$/m)
	assert.match(await readFile(join(target, '.dockerignore'), 'utf8'), /^\.env\*$/m)
	assert.match(await readFile(join(target, 'server/middleware/00-healthz.ts'), 'utf8'), /defineServerMiddleware/)
	assert.match(await readFile(join(target, '.github/workflows/ci.yml'), 'utf8'), /docker build --build-arg COMMIT_SHA="\$COMMIT" --tag "\$image:\$COMMIT"/)
})

test('a new project checks that its image starts, and warns when the image installs with another manager', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'meeko-docker-yarn-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	const target = join(root, 'app')
	await initFrameworkProject(target, { packageManager: { name: 'yarn', version: '4.19.0' } })
	const { warnings } = await writeDockerDeployment(target)
	assert.ok(
		warnings.some((warning) => /usa yarn.*instalan con npm/.test(warning)),
		warnings.join('\n'),
	)
	assert.match(await readFile(join(target, '.github/workflows/ci.yml'), 'utf8'), /^ {6}- name: Check that it starts$/m)
})

test('init --deploy docker adds the files to an existing project and leaves existing ones alone', async (t) => {
	const root = await project(t, { 'package.json': manifest(), Dockerfile: 'FROM mine\n' })
	const result = spawnSync(process.execPath, [cli, 'init', '--deploy', 'docker'], { cwd: root, encoding: 'utf8' })
	assert.equal(result.status, 0, result.stderr)
	assert.match(result.stdout, /Ya existe Dockerfile: no se toca/)
	assert.equal(await readFile(join(root, 'Dockerfile'), 'utf8'), 'FROM mine\n')
	assert.match(await readFile(join(root, '.dockerignore'), 'utf8'), /\.env\*/)
})

test('the workflow runs only the scripts the project has, with pinned actions and minimal permissions', async (t) => {
	const cases = [
		{ name: 'pnpm with check, lint and test', files: { 'package.json': manifest({ scripts: { check: 'x', lint: 'x', test: 'x' } }), 'pnpm-lock.yaml': '' }, has: [/pnpm run check/, /pnpm run lint/, /pnpm run test/, /pnpm exec meeko doctor --security/, /pnpm\/action-setup@[0-9a-f]{40}/, /pnpm install --frozen-lockfile/], hasNot: [] },
		{ name: 'npm with only test', files: { 'package.json': manifest({ scripts: { test: 'x' } }), 'package-lock.json': '{}' }, has: [/npm run test/, /npm ci/, /cache: npm/, /npx meeko doctor --security/], hasNot: [/run check/, /run lint/, /pnpm/] },
		{ name: 'without a lockfile, which setup-node needs for its cache', files: { 'package.json': manifest() }, has: [/run: npm install/], hasNot: [/cache:/] },
	]
	for (const { name, files, has, hasNot } of cases) {
		const root = await project(t, files)
		await writeDockerDeployment(root)
		const workflow = await readFile(join(root, '.github/workflows/ci.yml'), 'utf8')
		for (const pattern of has) assert.match(workflow, pattern, name)
		for (const pattern of hasNot) assert.doesNotMatch(workflow, pattern, name)
		assert.match(workflow, /^permissions:\n {2}contents: read$/m)
		for (const [, action] of workflow.matchAll(/uses: (\S+)/g)) assert.match(action!, /@[0-9a-f]{40}$/, name)
	}
})

test('a Bun project installs in the image and in CI exactly what bun.lock says, with its own Bun', async (t) => {
	const cases = [
		{ name: 'declared version and no lockfile yet', files: { 'package.json': manifest({ packageManager: 'bun@1.6.2' }), 'bunfig.toml': '' }, version: '1.6.2', setup: /setup-bun@[0-9a-f]{40} # [^\n]+\n {6}- uses: actions\/setup-node/, warnings: [/todavía no existe bun\.lock/], copied: 'package.json bun.lock bunfig.toml' },
		{ name: 'lockfile and no packageManager', files: { 'package.json': manifest(), 'bun.lock': '' }, version: '1.5.0', setup: /bun-version: 1\.5\.0\n/, warnings: [], copied: 'package.json bun.lock' },
		{ name: 'bun.lockb next to an old package-lock.json', files: { 'package.json': manifest({ packageManager: 'bun@1.5.0' }), 'bun.lockb': '', 'package-lock.json': '{}' }, version: '1.5.0', setup: /setup-bun/, warnings: [], copied: 'package.json bun.lockb' },
	]
	for (const { name, files, version, setup, warnings, copied } of cases) {
		const root = await project(t, { ...files, 'server/runtime.ts': '' })
		const result = await writeDockerDeployment(root)
		const dockerfile = await readFile(join(root, 'Dockerfile'), 'utf8')
		assert.equal(result.warnings.length, warnings.length, `${name}: ${result.warnings.join('\n')}`)
		for (const [index, pattern] of warnings.entries()) assert.match(result.warnings[index]!, pattern, name)
		assert.ok(dockerfile.includes(`\nARG BUN_IMAGE=oven/bun:${version}-slim\n`), name)
		assert.equal(dockerfile.split(`COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun\nCOPY ${copied} ./\n`).length, 3, `${name}: both installs`)
		assert.match(dockerfile, /bun install --frozen-lockfile\n/, name)
		assert.match(dockerfile, /bun install --frozen-lockfile --production\n/, name)
		assert.match(dockerfile, /^CMD \["node_modules\/\.bin\/meeko", "start", "\."\]$/m, name)
		const workflow = await readFile(join(root, '.github/workflows/ci.yml'), 'utf8')
		for (const pattern of [setup, /run: bun install --frozen-lockfile\n/, /run: bunx meeko doctor --security\n/]) assert.match(workflow, pattern, name)
		assert.doesNotMatch(workflow, /cache:|npm/, name)
	}
})

test('the HEALTHCHECK of the image runs /healthz on a declared host and asks for a 200 (#1328)', async (t) => {
	const root = await project(t, { 'package.json': manifest(), 'package-lock.json': '{}', 'server/runtime.ts': '' })
	await writeDockerDeployment(root)
	const [, flag, script] = JSON.parse(/HEALTHCHECK[^]*?CMD (\[.*\])$/m.exec(await readFile(join(root, 'Dockerfile'), 'utf8'))![1]!) as [string, string, string]
	const list = 'https://*.ejemplo.app, https://ejemplo.app'
	const cases: readonly { readonly env: Record<string, string>; readonly health?: number; readonly healthy: boolean }[] = [
		{ env: {}, healthy: true },
		{ env: {}, health: 503, healthy: false },
		{ env: { MEEKO_PUBLIC_ORIGIN: 'https://ejemplo.app' }, healthy: true },
		{ env: { MEEKO_PUBLIC_ORIGINS: list }, healthy: true },
		// The server takes a blank variable as missing.
		{ env: { MEEKO_PUBLIC_ORIGIN: '  ' }, healthy: true },
		{ env: { MEEKO_PUBLIC_ORIGIN: '  ', MEEKO_PUBLIC_ORIGINS: ` ${list} ` }, healthy: true },
		{ env: { MEEKO_PUBLIC_ORIGINS: '  ' }, healthy: true },
		{ env: { MEEKO_PUBLIC_ORIGINS: list }, health: 503, healthy: false },
		{ env: { MEEKO_PUBLIC_ORIGINS: list, MEEKO_PUBLIC_ORIGIN: 'https://ejemplo.app' }, healthy: true },
		{ env: { MEEKO_PUBLIC_ORIGINS: 'http://ejemplo.app:8080', MEEKO_TRUST_PROXY: '1' }, healthy: true },
	]
	for (const { env, health = 200, healthy } of cases) {
		const platform = { name: 'node' as const, env: { MEEKO_TASKS: '0', ...env }, waitUntil() {} }
		const app = await createServerApp({
			manifest: { version: 1, routes: [], server: { api: [], rpc: [], socket: [], tasks: [] }, routeMiddleware: [], serverMiddleware: ['/healthz'], client: { entry: '/assets/entry.js', css: [], preload: [] } },
			production: false,
			load: async () => ({ default: defineServerMiddleware((request, next) => (new URL(request.url).pathname === '/healthz' ? new Response('', { status: health }) : next(request))) }),
			platform,
		})
		const server = await serveNode(app, { port: 0, platform })
		try {
			for (const command of new Set([nodeCommand, process.execPath])) {
				const code = await new Promise((done) => {
					const child = execFile(command, [flag, script], { env: { ...process.env, ...env, MEEKO_PORT: new URL(server.url).port }, timeout: 30_000 }, () => done(child.exitCode))
				})
				assert.equal(code, healthy ? 0 : 1, `${command} ${JSON.stringify({ env, health })}`)
			}
		} finally {
			await server.close()
		}
	}
})

test('with the Bun adapter the image runs the Bun output on Bun', async (t) => {
	const root = await project(t, { 'package.json': manifest(), 'package-lock.json': '{}', 'meeko.config.ts': "export default defineMeekoConfig({ server: { adapter: 'bun' } })\n" })
	const result = spawnSync(process.execPath, [cli, 'init', '--deploy', 'docker'], { cwd: root, encoding: 'utf8' })
	assert.equal(result.status, 0, result.stderr)
	const dockerfile = await readFile(join(root, 'Dockerfile'), 'utf8')
	for (const pattern of [/^RUN .*npm ci$/m, /meeko build \. && test -f \.meeko\/output\/bun\/index\.js$/m, /^FROM bun AS runtime\nWORKDIR \/app$/m, /^USER bun$/m, /CMD \["bun", "-e", .*\/healthz/, /^CMD \["bun", "\.meeko\/output\/bun\/index\.js"\]$/m]) assert.match(dockerfile, pattern)
	assert.doesNotMatch(dockerfile, /USER node/)
})

test('an adapter whose output the image cannot serve is warned about', async (t) => {
	for (const adapter of ['deno', 'cloudflare', 'static', 'node', 'bun']) {
		const root = await project(t, { 'package.json': manifest(), 'package-lock.json': '{}', 'server/runtime.ts': '' })
		const { warnings } = await writeDockerDeployment(root, { adapter })
		const warned = warnings.some((warning) => warning.includes(`adaptador ${adapter}`))
		assert.equal(warned, adapter !== 'node' && adapter !== 'bun', `${adapter}: ${warnings.join('\n')}`)
	}
})

test('the Bun of a project that declares none is the one Meeko is built with', async () => {
	const { packageManager } = JSON.parse(await readFile(resolve('../../package.json'), 'utf8')) as { packageManager: string }
	assert.equal(packageManager, `bun@${dockerBunVersion}`)
})

test('the production image copies the migrations folder when the project has one', async (t) => {
	const root = await project(t, { 'package.json': manifest(), 'migrations/001.sql': 'select 1' })
	await writeDockerDeployment(root)
	assert.match(await readFile(join(root, 'Dockerfile'), 'utf8'), /^COPY --from=build \/app\/migrations \.\/migrations$/m)
})

test('the deployment is refused for projects it cannot serve', async (t) => {
	const cases = [
		{ name: 'no package.json', files: {}, message: /No hay package\.json/ },
		{ name: 'meeko only in devDependencies', files: { 'package.json': JSON.stringify({ devDependencies: { '@meekojs/meeko': '2.0.0' } }) }, message: /debe estar en dependencies/ },
		{ name: 'yarn', files: { 'package.json': manifest(), 'yarn.lock': '' }, message: /sólo conoce npm, pnpm y Bun/ },
	]
	for (const { name, files, message } of cases) await assert.rejects(writeDockerDeployment(await project(t, files)), message, name)
	const unknown = spawnSync(process.execPath, [cli, 'init', '--deploy', 'kube'], { encoding: 'utf8' })
	assert.equal(unknown.status, 1)
	assert.match(unknown.stderr, /Destino desconocido en --deploy: kube/)
})
