import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { writeDockerDeployment } from '../src/framework/deploy-docker.ts'
import { initFrameworkProject } from '../src/framework/init.ts'
import { initProject } from '../src/init.ts'

/** `meeko init` writes its texts for pnpm; `meeko init-framework`, for the manager that launches it. */
const initWithPnpm = (target: string): Promise<string> => initFrameworkProject(target, { packageManager: { name: 'pnpm' } })

const starters = [
	['meeko init', initProject],
	['meeko init-framework', initWithPnpm],
] as const

/** A temporary folder that disappears when the test ends. */
async function temporaryFolder(t: TestContext): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), 'meeko-supply-chain-'))
	t.after(() => rm(root, { recursive: true, force: true }))
	return root
}

/** The version of `@meekojs/meeko` the starters pin: it is the one that has to install without waiting. */
async function meekoVersion(): Promise<string> {
	const metadata = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
	return metadata.version
}

for (const [name, init] of starters) {
	test(`${name} delays new releases in pnpm-workspace.yaml except the Meeko version it pins`, async (t) => {
		const target = join(await temporaryFolder(t), 'app')
		await init(target)
		const workspace = await readFile(join(target, 'pnpm-workspace.yaml'), 'utf8')
		assert.match(workspace, /^minimumReleaseAge: 4320$/m)
		assert.match(workspace, new RegExp(`^minimumReleaseAgeExclude:\\n {2}- '@meekojs/meeko@${(await meekoVersion()).replaceAll('.', '\\.')}'$`, 'm'))
	})

	test(`${name} groups the updates of @meekojs/* and of the Actions in Dependabot`, async (t) => {
		const target = join(await temporaryFolder(t), 'app')
		await init(target)
		const dependabot = await readFile(join(target, '.github/dependabot.yml'), 'utf8')
		assert.match(dependabot, /package-ecosystem: npm/)
		assert.match(dependabot, /package-ecosystem: github-actions/)
		assert.match(dependabot, /patterns:\n\s+- '@meekojs\/\*'/)
		assert.equal(dependabot.match(/cooldown:\n\s+default-days: 3/g)?.length, 2, 'both ecosystems wait before proposing a new release')
	})

	test(`${name} audits the production dependencies in CI with every Action pinned by SHA`, async (t) => {
		const target = join(await temporaryFolder(t), 'app')
		await init(target)
		const workflow = await readFile(join(target, '.github/workflows/supply-chain.yml'), 'utf8')
		assert.match(workflow, /run: pnpm install --frozen-lockfile/)
		assert.match(workflow, /run: pnpm audit --prod$/m)
		const actions = [...workflow.matchAll(/^\s+- uses: (\S+)/gm)].map((match) => match[1]!)
		assert.ok(actions.length >= 3, 'checkout, pnpm and Node')
		for (const action of actions) assert.match(action, /^[\w./-]+@[0-9a-f]{40}$/, `${action} is not pinned by SHA`)
	})
}

test('only the workflow of a Meeko Framework project runs meeko doctor --security', async (t) => {
	const step = /^\s+run: pnpm exec meeko doctor --security$/m
	for (const [name, init, expected] of [
		['meeko init-framework', initWithPnpm, true],
		['meeko init', initProject, false],
	] as const) {
		const target = join(await temporaryFolder(t), 'app')
		await init(target)
		assert.equal(step.test(await readFile(join(target, '.github/workflows/supply-chain.yml'), 'utf8')), expected, name)
	}
})

test('init keeps the pnpm-workspace.yaml that pnpm prepared and still writes the rest of the protection', async (t) => {
	const target = await temporaryFolder(t)
	const workspace = "minimumReleaseAgeExclude:\n  - '@meekojs/meeko@0.0.2'\n"
	await writeFile(join(target, 'package.json'), '{"name":"prepared"}')
	await writeFile(join(target, 'pnpm-workspace.yaml'), workspace)
	await initProject(target)
	assert.equal(await readFile(join(target, 'pnpm-workspace.yaml'), 'utf8'), workspace)
	assert.match(await readFile(join(target, '.github/dependabot.yml'), 'utf8'), /@meekojs\/\*/)
})

test('the audit workflow does not take the place of the CI that init --deploy docker writes', async (t) => {
	const target = join(await temporaryFolder(t), 'app')
	await initFrameworkProject(target)
	const result = await writeDockerDeployment(target)
	assert.ok(result.created.includes('.github/workflows/ci.yml'))
	assert.deepEqual(result.skipped, [])
})

test('the workflow asks for pnpm 12 unless package.json already declares its pnpm', async (t) => {
	const root = await temporaryFolder(t)
	const fresh = join(root, 'fresh')
	await initProject(fresh)
	assert.match(await readFile(join(fresh, '.github/workflows/supply-chain.yml'), 'utf8'), /^\s+version: 12$/m)
	const declared = join(root, 'declared')
	await mkdir(declared)
	await writeFile(join(declared, 'package.json'), JSON.stringify({ name: 'declared', packageManager: 'pnpm@12.14.0' }))
	await initProject(declared)
	assert.doesNotMatch(await readFile(join(declared, '.github/workflows/supply-chain.yml'), 'utf8'), /version: 12/)
})

const managers = [
	{ packageManager: { name: 'npm', version: '11.19.1' }, field: undefined, delay: undefined, commands: ['npm ci', 'npm audit --omit=dev', 'npx meeko doctor --security'], lockfile: 'package-lock.json' },
	{ packageManager: { name: 'pnpm', version: '12.29.0' }, field: 'pnpm@12.29.0', delay: 'pnpm-workspace.yaml', commands: ['pnpm install --frozen-lockfile', 'pnpm audit --prod', 'pnpm exec meeko doctor --security'], lockfile: 'pnpm-lock.yaml' },
	{ packageManager: { name: 'bun', version: '1.5.0' }, field: 'bun@1.5.0', delay: 'bunfig.toml', commands: ['bun install --frozen-lockfile', 'bun audit --production', 'bunx meeko doctor --security'], lockfile: 'bun.lock' },
	{ packageManager: { name: 'yarn', version: '4.19.0' }, field: 'yarn@4.19.0', delay: undefined, commands: ['yarn install --immutable', 'yarn npm audit --recursive --environment production', 'yarn run meeko doctor --security'], lockfile: 'yarn.lock' },
	{ packageManager: { name: 'yarn', version: '1.22.22' }, field: 'yarn@1.22.22', delay: undefined, commands: ['yarn install --frozen-lockfile', 'yarn audit --groups dependencies', 'yarn run meeko doctor --security'], lockfile: 'yarn.lock' },
] as const

for (const { packageManager, field, delay, commands, lockfile } of managers) {
	test(`init-framework writes the project for ${packageManager.name} ${packageManager.version}`, async (t) => {
		const target = join(await temporaryFolder(t), 'app')
		await initFrameworkProject(target, { packageManager })
		const read = (file: string): Promise<string> => readFile(join(target, file), 'utf8')

		const workflow = await read('.github/workflows/supply-chain.yml')
		const readme = await read('README.md')

		assert.deepEqual(
			[...workflow.matchAll(/^\s+run: (.+)$/gm)].map((match) => match[1]).filter((command) => command !== 'corepack enable'),
			commands,
		)
		assert.ok(readme.includes(`${packageManager.name} install\n${packageManager.name} run dev\n`), readme)
		assert.ok(readme.includes(`Commit \`${lockfile}\``), readme)
		assert.equal((JSON.parse(await read('package.json')) as { packageManager?: string }).packageManager, field)
		const entries = await readdir(target)
		assert.deepEqual(
			['pnpm-workspace.yaml', 'bunfig.toml'].filter((file) => entries.includes(file)),
			delay === undefined ? [] : [delay],
		)
		if (delay) assert.ok((await read(delay)).includes(`@meekojs/meeko@${await meekoVersion()}`))
	})
}

test('init-framework follows the lockfile of the destination, not the manager that launches it', async (t) => {
	const target = await temporaryFolder(t)
	await writeFile(join(target, 'package.json'), '{}')
	await writeFile(join(target, 'bun.lock'), '{}')
	await initFrameworkProject(target, { packageManager: { name: 'npm', version: '11.19.1' } })
	assert.match(await readFile(join(target, 'README.md'), 'utf8'), /^bun install$/m)
})
