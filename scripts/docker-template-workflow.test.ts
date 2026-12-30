import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
/** The workflow without its comments, which name what it must not do. */
const workflow = read('.github/workflows/docker-template.yml').replace(/^\s*#.*$/gm, '')

test('the template image workflow only reads: no secret, no publication and every action pinned', () => {
	assert.match(workflow, /^on:\n {2}pull_request:\n {4}paths:/m)
	assert.doesNotMatch(workflow, /^ {2}(push|pull_request_target|workflow_dispatch|schedule|workflow_run):/m)
	assert.match(workflow, /^permissions:\n {2}contents: read\n\njobs:/m)
	assert.equal(workflow.match(/permissions:/g)?.length, 1)
	for (const use of workflow.match(/uses: .*/g)!) assert.match(use, /^uses: (\.\/\.github\/actions\/[\w-]+|[\w-]+\/[\w./-]+@[0-9a-f]{40} # v[\d.]+)$/)
	assert.match(workflow, /persist-credentials: false/)
	assert.match(workflow, /manager: \[npm, bun\]\n/)
	for (const forbidden of ['secrets.', 'vars.', 'github.token', 'docker push', 'docker login', 'self-hosted', 'environment:']) assert.ok(!workflow.includes(forbidden), forbidden)
})

test('the template image workflow runs when what writes or serves the image changes', () => {
	const paths = [...workflow.matchAll(/^ {6}- '(.*)'$/gm)].map((match) => match[1]!)
	for (const path of ['packages/meeko/src/**', 'packages/meeko/package.json', 'bun.lock', 'scripts/docker-template-smoke.ts', '.github/workflows/docker-template.yml']) assert.ok(paths.includes(path), path)
	for (const path of paths) assert.ok(existsSync(new URL(`../${path.replace(/\/\*\*$/, '')}`, import.meta.url)), `${path} exists`)
})
