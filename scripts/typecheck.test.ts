import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { type TestContext } from 'node:test'

import { chooseChecker, parseBunVersion } from './typecheck.ts'

const script = resolve(import.meta.dirname, 'typecheck.ts')
// A package whose `typescript` is the one the packages check with.
const packageDirectory = resolve(import.meta.dirname, '../packages/create-meeko')
const hasBun = spawnSync('bun', ['--version'], { shell: process.platform === 'win32', stdio: 'ignore' }).status === 0

const bunVersions: [string, number[] | null][] = [
	['1.4.5\n', [1, 4, 5]],
	['1.4.5-canary.20261218.1', [1, 4, 5]],
	['', null],
	['bun: command not found', null],
]
for (const [output, expected] of bunVersions) {
	test(`parseBunVersion reads ${JSON.stringify(output)}`, () => {
		assert.deepEqual(parseBunVersion(output), expected)
	})
}

const checkerChoices: [string | undefined, number[] | null, string][] = [
	[undefined, [1, 4, 3], 'bun'],
	['auto', [2, 0, 0], 'bun'],
	[undefined, [1, 4, 2], 'tsc'],
	[undefined, [1, 3, 14], 'tsc'],
	[undefined, null, 'tsc'],
	['tsc', [1, 4, 5], 'tsc'],
	['bun', [1, 4, 4], 'bun'],
]
for (const [mode, version, expected] of checkerChoices) {
	test(`chooseChecker picks ${expected} with MEEKO_TYPECHECK=${mode ?? ''} and Bun ${version?.join('.') ?? 'missing'}`, () => {
		assert.equal(chooseChecker(mode, version), expected)
	})
}

test('chooseChecker refuses MEEKO_TYPECHECK=bun without a Bun that has bun check, instead of falling back to tsc', () => {
	assert.throws(() => chooseChecker('bun', null), /necesita Bun 1\.4\.3 o posterior; no está instalado/)
	assert.throws(() => chooseChecker('bun', [1, 4, 2]), /está instalado 1\.4\.2/)
})

test('chooseChecker rejects an unknown MEEKO_TYPECHECK', () => {
	assert.throws(() => chooseChecker('deno', [1, 4, 5]), /MEEKO_TYPECHECK debe ser auto, bun, tsc/)
})

/** A project with one type error, removed after the test. */
function brokenProject(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), 'meeko-typecheck-'))
	t.after(() => rmSync(root, { force: true, recursive: true }))
	writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, types: [] }, files: ['bad.ts'] }))
	writeFileSync(join(root, 'bad.ts'), 'export const count: number = "one"\n')
	return join(root, 'tsconfig.json')
}

function runTypecheck(project: string, checker: string) {
	return spawnSync(process.execPath, [script, '-p', project], {
		cwd: packageDirectory,
		encoding: 'utf8',
		env: { ...process.env, MEEKO_TYPECHECK: checker },
		timeout: 120_000,
	})
}

for (const checker of ['tsc', 'bun']) {
	test(`with ${checker} the type error of the project fails the check and is reported`, { skip: checker === 'bun' && !hasBun && 'bun is not installed' }, (t) => {
		const result = runTypecheck(brokenProject(t), checker)
		assert.notEqual(result.status, 0)
		assert.match(result.stdout + result.stderr, /bad\.ts\(1,14\): error TS2322/)
	})
}
