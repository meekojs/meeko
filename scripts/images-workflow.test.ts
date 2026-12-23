import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
/** A workflow or script without its comments, which name what it must not do. */
const code = (path: string) => read(path).replace(/^\s*#.*$/gm, '')
const images = code('.github/workflows/images.yml')
const deliver = code('.github/workflows/deliver.yml')
const action = code('.github/actions/voidcat-deliver/action.yml')
const build = code('deploy/build-images.sh')

const buildx = 'docker/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069 # v4.4.1'
const pinnedCheckout = /uses: actions\/checkout@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}persist-credentials: false\n/g
/** The first group of `pattern` in `text`, which must match. */
function capture(pattern: RegExp, text: string) {
	const group = pattern.exec(text)?.[1]
	assert.ok(group, `${pattern} matches`)
	return group
}
/** Every match of a global `pattern` in `text`, at least one. */
function matches(pattern: RegExp, text: string) {
	const found = text.match(pattern)
	assert.ok(found, `${pattern} matches`)
	return found
}
/** The body of one job of the delivery workflow. */
const job = (name: string) => capture(new RegExp(`^ {2}${name}:\\n((?: {4}.*\\n|\\n)+)`, 'm'), deliver)

test('the image workflow only validates: a pull request cannot publish, read a secret or reach production', () => {
	assert.match(images, /^on:\n {2}pull_request:\n {4}paths:/m)
	assert.doesNotMatch(images, /^ {2}(push|pull_request_target|workflow_dispatch|schedule|workflow_run):/m)
	assert.match(images, /^permissions:\n {2}contents: read\n\njobs:/m)
	// The only extra permission reads the layer cache that `main` publishes.
	assert.equal(images.match(/permissions:/g)?.length, 2)
	assert.match(images, /\n {4}permissions:\n {6}contents: read\n {6}packages: read\n {4}steps:/)
	assert.match(images, /runs-on: ubuntu-24\.04\n/)
	assert.doesNotMatch(images, /self-hosted/)
	assert.equal(images.match(pinnedCheckout)?.length, 1)
	assert.deepEqual(
		matches(/uses: .*/g, images).filter((use) => !use.includes('actions/checkout@')),
		[`uses: ${buildx}`],
		'no other action runs',
	)
	// The tree of the checkout (the test merge of the pull request) is the one built and named in the summary.
	assert.doesNotMatch(images, /\bref:/)
	assert.match(images, /run: bash deploy\/build-images\.sh "\$\(git rev-parse HEAD\)" meeko ui i18n content dashboard\n/)
	// It reads the layer cache and never writes it: an optional login and no write flag or variable.
	assert.match(images, /IMAGE_CACHE: ghcr\.io\/meekojs\/meeko\/buildcache\n/)
	assert.ok(!images.includes('IMAGE_CACHE_WRITE'))
	assert.match(images, /name: Log in to GHCR to read the layer cache\n {8}continue-on-error: true\n/)
	for (const forbidden of ['secrets.', 'vars.', '--push', '--cache-to', '--cache-from', 'ssh ', 'environment:']) {
		assert.ok(!images.includes(forbidden), `the workflow does not use ${forbidden.trim()}`)
	}
})

test('the build script builds every image of the Dockerfile with its target and only publishes when asked', () => {
	const dockerfile = read('deploy/Dockerfile')
	const apps = matches(/^\t\t(\w+)\)/gm, capture(/case "\$\{APP:-\}" in \\\n((?:\t\t\w+\) .*\n)+)/, dockerfile)).map((line) => line.trim().slice(0, -1))
	assert.match(build, new RegExp(`\\t\\t${apps.join(' \\| ')}\\) build "\\$target" --target web --build-arg "APP=\\$target" ;;\\n`))
	for (const target of ['content', 'dashboard']) assert.match(dockerfile, new RegExp(`^FROM \\S+ AS ${target}$`, 'm'))
	assert.match(build, /\t\tcontent \| dashboard\) build "\$target" --target "\$target" ;;\n/)
	// The repository root is the build context, and the image carries the commit it was built from.
	assert.match(build, /docker buildx build \\\n\t\t--file deploy\/Dockerfile \\\n(?:.*\\\n)+\t\t\.\n/)
	assert.match(build, /--label "org\.opencontainers\.image\.revision=\$revision"/)
	// Loading is the default; publishing needs --push and reports the digest the registry stored.
	assert.match(build, /mode=--load /)
	assert.match(build, /\[\[ \$push == true \]\] && mode=--push\n/)
	assert.match(build, /images\+=\("\$name@\$detail"\)/)
})

test('the layer cache is written only by the delivery of main and a build never depends on it', () => {
	assert.ok(job('images').includes(`uses: ${buildx}`), 'the builder that can export the cache')
	assert.match(job('images'), /IMAGE_CACHE: \$\{\{ env\.IMAGE_PREFIX \}\}\/buildcache\n {10}IMAGE_CACHE_WRITE: 'true'\n/)
	assert.match(job('plan'), /^ {4}if: github\.ref == 'refs\/heads\/main'\n/m, 'the job that writes only runs after `plan`, which only runs on main')
	assert.match(build, /--cache-to "type=registry,ref=\$IMAGE_CACHE:\$name,mode=max,ignore-error=true"/)
	assert.match(build, /\[\[ \$push == true && \$\{IMAGE_CACHE_WRITE:-\} == true \]\]/)
	// No other job of the delivery touches the cache, and the images are still the ones the server verifies.
	assert.ok(!['plan', 'gates', 'deploy', 'docs-agent'].some((name) => job(name).includes('IMAGE_CACHE')))
})

test('the image workflow runs when the build context of an image changes', () => {
	const paths = matches(/'(.*)'/g, capture(/paths:\n((?:(?: {6}- '.*')?\n)+)/, images)).map((path) => path.slice(1, -1))
	for (const path of ['apps/**', 'packages/**', 'deploy/**', 'package.json', 'bun.lock', 'bunfig.toml', 'tsconfig.base.json', '.github/workflows/images.yml']) {
		assert.ok(paths.includes(path), `${path} starts the build`)
	}
	// What the builds of the image read outside their own folder: the shared scripts and the logo of the sites.
	const shared: [string, string][] = [
		['packages/meeko/package.json', 'scripts/build-package.ts'],
		['packages/docs/scripts/build.ts', 'scripts/rebase-component-declaration.ts'],
	]
	for (const [consumer, script] of shared) {
		assert.ok(read(consumer).includes(script), `${consumer} uses ${script}`)
		assert.ok(paths.includes(script), `${script} starts the build`)
	}
	assert.match(read('packages/docs/scripts/assets.ts'), /assets\/brand\//)
	assert.ok(paths.includes('assets/brand/**'), 'the logo starts the build')
})

test('the delivery workflow never runs for a pull request and only delivers main', () => {
	assert.match(deliver, /^on:\n {2}push:\n {4}branches: \[main\]\n {2}schedule:\n {4}- cron: '30 9 \* \* \*'\n {2}workflow_dispatch:/m)
	assert.doesNotMatch(deliver, /pull_request/)
	assert.doesNotMatch(deliver, /self-hosted/)
	// Every other job needs `plan`, which only runs on main.
	assert.match(job('plan'), /^ {4}if: github\.ref == 'refs\/heads\/main'\n/m)
	for (const name of ['gates', 'images', 'attest', 'deploy', 'docs-agent']) assert.match(job(name), /^ {4}needs: (plan|\[plan, .*\])\n/m)
	// Deliveries queue up instead of cancelling one that is halfway.
	assert.match(deliver, /^concurrency:\n {2}group: deliver-.*\n {2}cancel-in-progress: false\n/m)
	assert.ok(!deliver.includes('${{ inputs.targets }}"') && !/run:.*\$\{\{ inputs\./.test(deliver), 'inputs reach the scripts through the environment')
})

test('the delivery workflow gives each job the least it needs', () => {
	assert.match(deliver, /^permissions:\n {2}contents: read\n/m)
	// Only the job that publishes writes packages; only the jobs that reach the server get an identity token.
	assert.match(job('images'), /permissions:\n {6}contents: read\n {6}packages: write\n/)
	assert.doesNotMatch(job('images'), /id-token|environment:|secrets\.|vars\./)
	for (const name of ['plan', 'gates']) assert.doesNotMatch(job(name), /permissions:|environment:|secrets\.|vars\./)
	for (const name of ['deploy', 'docs-agent']) {
		assert.match(job(name), /environment:\n {6}name: production\n/)
		assert.match(job(name), /permissions:\n {6}contents: read\n {6}id-token: write\n/)
		assert.doesNotMatch(job(name), /packages: write/)
		// These jobs run no code of the repository besides the composite action.
		assert.doesNotMatch(job(name), /setup-bun|\bbun (?:run|install|pm)\b|setup-workspace|docker /)
	}
	// Production only follows green gates, published images and their attestations.
	assert.match(job('deploy'), /^ {4}needs: \[plan, gates, images, attest\]\n {4}if: needs\.plan\.outputs\.mode == 'deploy'\n/m)
	assert.match(job('deploy'), /run: echo "value=deliver \$GITHUB_SHA /)
	assert.equal(deliver.match(/secrets\./g)?.length, 2, 'the only secret is the delivery key')
	assert.ok(!/DATABASE_URL|ANTHROPIC/.test(deliver), 'the database and API secrets stay on the server')
})

test('every image of the delivery is attested before production and the attestation is least-privilege', () => {
	assert.match(job('attest'), /permissions:\n {6}contents: read\n {6}packages: write\n {6}id-token: write\n {6}attestations: write\n/)
	assert.doesNotMatch(job('attest'), /environment:|secrets\.|vars\.|checkout|setup-bun|\bbun (?:run|install|pm)\b/)
	// One attestation per image, named and digested as the server will verify it, pushed next to the image.
	assert.match(job('attest'), /matrix:\n {8}image: \$\{\{ fromJSON\(needs\.images\.outputs\.attest\) \}\}\n/)
	assert.match(job('attest'), /uses: actions\/attest-build-provenance@[0-9a-f]{40} # v[\d.]+\n/)
	assert.match(job('attest'), /subject-name: \$\{\{ env\.IMAGE_PREFIX \}\}\/\$\{\{ matrix\.image\.name \}\}\n {10}subject-digest: \$\{\{ matrix\.image\.digest \}\}\n {10}push-to-registry: true\n/)
	// The matrix is built from the list the server also receives, and `deploy` waits for every attestation.
	assert.match(job('images'), /attest: \$\{\{ steps\.attest\.outputs\.matrix \}\}\n/)
	assert.match(job('images'), /split\("@"\) \| \{name: \.\[0\], digest: \.\[1\]\}/)
	assert.match(job('deploy'), /needs: \[plan, gates, images, attest\]/)
	// Only the three jobs that publish or reach the server hold an identity token.
	assert.deepEqual(
		['plan', 'gates', 'images', 'attest', 'deploy', 'docs-agent'].filter((name) => job(name).includes('id-token: write')),
		['attest', 'deploy', 'docs-agent'],
	)
})

test('every action of the delivery is pinned to a commit and the server key is checked', () => {
	for (const source of [deliver, action, images]) {
		for (const use of matches(/uses: .*/g, source)) assert.match(use, /^uses: (\.\/\.github\/actions\/[\w-]+|[\w-]+\/[\w./-]+@[0-9a-f]{40} # v[\d.]+)$/)
	}
	assert.equal(deliver.match(pinnedCheckout)?.length, 4, 'no checkout keeps the token')
	assert.match(action, /oauth-client-id: \$\{\{ inputs\.tailscale-client-id \}\}\n {8}audience: /)
	assert.doesNotMatch(action, /oauth-secret|authkey/)
	assert.match(action, /-o StrictHostKeyChecking=yes \\\n/)
	assert.match(action, /trap 'rm -rf "\$dir"' EXIT/)
	assert.ok(!/run: \|[^]*\$\{\{/.test(action.slice(action.indexOf('shell: bash'))), 'no input is interpolated into the script')
})
