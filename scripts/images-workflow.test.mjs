import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const workflow = read('.github/workflows/images.yml')
/** The workflow without its comments, which name what it must not do. */
const code = workflow.replace(/^\s*#.*$/gm, '')

test('the image workflow only validates: a pull request cannot publish, read a secret or reach production', () => {
	assert.match(code, /^on:\n {2}pull_request:\n {4}paths:/m)
	assert.doesNotMatch(code, /^ {2}(push|pull_request_target|workflow_dispatch|schedule|workflow_run):/m)
	assert.match(code, /^permissions:\n {2}contents: read\n\njobs:/m)
	assert.equal(code.match(/permissions:/g)?.length, 1, 'no job widens the permissions')
	assert.match(code, /runs-on: ubuntu-24\.04\n/)
	assert.doesNotMatch(code, /self-hosted/)
	assert.match(code, /uses: actions\/checkout@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}persist-credentials: false\n/)
	assert.equal(code.match(/uses:/g)?.length, 1, 'no other action runs')
	// The tree of the checkout (the test merge of the pull request) is the one built and named in the summary.
	assert.doesNotMatch(code, /\bref:/)
	assert.match(code, /REVISION=\$\(git rev-parse HEAD\)\n/)
	for (const forbidden of ['secrets.', '--push', 'docker login', '--cache-to', '--cache-from', 'type=registry', 'type=gha', 'ssh ']) {
		assert.ok(!code.includes(forbidden), `the workflow does not use ${forbidden.trim()}`)
	}
})

test('the image workflow builds every image production publishes, with its target and arguments', () => {
	const dockerfile = read('deploy/Dockerfile')
	const apps = /case "\$\{APP:-\}" in \\\n((?:\t\t\w+\) .*\n)+)/
		.exec(dockerfile)[1]
		.match(/^\t\t(\w+)\)/gm)
		.map((line) => line.trim().slice(0, -1))
	assert.deepEqual(apps, ['meeko', 'ui', 'i18n'])
	assert.match(code, new RegExp(`for app in ${apps.join(' ')}; do\\n\\s+build "\\$app" --target web --build-arg "APP=\\$app"\\n`))
	for (const target of ['content', 'dashboard']) {
		assert.match(dockerfile, new RegExp(`^FROM \\S+ AS ${target}$`, 'm'))
		assert.match(code, new RegExp(`^\\s+build ${target} --target ${target}$`, 'm'))
	}
	// The same file and context as deploy/ci-publish.sh: the repository root.
	assert.match(read('deploy/ci-publish.sh'), /--file deploy\/Dockerfile \\\n(?:.*\\\n)+\t\t\.\n/)
	assert.match(code, /docker buildx build \\\n\s+--file deploy\/Dockerfile \\\n(?:.*\\\n)+\s+\.; then/)
})

test('the image workflow runs when the build context of an image changes', () => {
	const paths = /paths:\n((?:(?: {6}- '.*')?\n)+)/
		.exec(code)[1]
		.match(/'(.*)'/g)
		.map((path) => path.slice(1, -1))
	for (const path of ['apps/**', 'packages/**', 'deploy/**', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.base.json', '.github/workflows/images.yml']) {
		assert.ok(paths.includes(path), `${path} starts the build`)
	}
	// What the builds of the image read outside their own folder: the shared scripts and the logo of the site.
	const shared = [
		['packages/meeko/package.json', 'scripts/build-package.mjs'],
		['packages/ui/scripts/copy-components.mjs', 'scripts/copy-components.mjs'],
		['packages/docs/scripts/build.mjs', 'scripts/rebase-component-declaration.mjs'],
	]
	for (const [consumer, script] of shared) {
		assert.ok(read(consumer).includes(script), `${consumer} uses ${script}`)
		assert.ok(paths.includes(script), `${script} starts the build`)
	}
	assert.match(read('apps/meeko/scripts/assets.mjs'), /'assets', 'brand', 'meeko-logo\.png'/)
	assert.ok(paths.includes('assets/brand/**'), 'the logo starts the build')
})
