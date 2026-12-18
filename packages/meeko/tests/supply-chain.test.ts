import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { writeDockerDeployment } from '../src/framework/deploy-docker.ts'
import { initFrameworkProject } from '../src/framework/init.ts'
import { initProject } from '../src/init.ts'

const starters = [
	['meeko init', initProject],
	['meeko init-framework', initFrameworkProject],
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
		['meeko init-framework', initFrameworkProject, true],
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
