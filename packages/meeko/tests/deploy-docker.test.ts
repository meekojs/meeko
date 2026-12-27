import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

import { writeDockerDeployment } from '../dist/framework/deploy-docker.js'
import { initFrameworkProject } from '../dist/framework/init.js'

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
	const root = await mkdtemp(join(tmpdir(), 'meeko-docker-bun-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	const target = join(root, 'app')
	await initFrameworkProject(target, { packageManager: { name: 'bun', version: '1.5.0' } })
	const { warnings } = await writeDockerDeployment(target)
	assert.ok(
		warnings.some((warning) => /usa bun.*instalan con npm/.test(warning)),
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

test('the production image copies the migrations folder when the project has one', async (t) => {
	const root = await project(t, { 'package.json': manifest(), 'migrations/001.sql': 'select 1' })
	await writeDockerDeployment(root)
	assert.match(await readFile(join(root, 'Dockerfile'), 'utf8'), /^COPY --from=build \/app\/migrations \.\/migrations$/m)
})

test('the deployment is refused for projects it cannot serve', async (t) => {
	const cases = [
		{ name: 'no package.json', files: {}, message: /No hay package\.json/ },
		{ name: 'meeko only in devDependencies', files: { 'package.json': JSON.stringify({ devDependencies: { '@meekojs/meeko': '2.0.0' } }) }, message: /debe estar en dependencies/ },
		{ name: 'yarn', files: { 'package.json': manifest(), 'yarn.lock': '' }, message: /sólo conoce npm y pnpm/ },
	]
	for (const { name, files, message } of cases) await assert.rejects(writeDockerDeployment(await project(t, files)), message, name)
	const unknown = spawnSync(process.execPath, [cli, 'init', '--deploy', 'kube'], { encoding: 'utf8' })
	assert.equal(unknown.status, 1)
	assert.match(unknown.stderr, /Destino desconocido en --deploy: kube/)
})
