import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { buildProject } from '../src/framework/project'
import { testsProjectReferenceDiagnostics } from '../src/framework/tests-reference'
import { generateFrameworkTsconfigs } from '../src/framework/type-declarations'
import { staticAppConfig, writeStaticApp } from './helpers/static-app.ts'
import { tempProject } from './helpers/temp-project.ts'

const withoutReference = '{ "files": [], "references": [{ "path": "./.meeko/tsconfig.app.json" }] }\n'

const cases: ReadonlyArray<{ readonly name: string; readonly tests: boolean; readonly tsconfig: string | undefined; readonly warns: boolean }> = [
	{ name: 'tests/ without the reference', tests: true, tsconfig: withoutReference, warns: true },
	{ name: 'tests/ in a tsconfig.json without references', tests: true, tsconfig: '{ "files": [] }\n', warns: true },
	{ name: 'tests/ with the reference', tests: true, tsconfig: '{ "references": [{ "path": "./.meeko/tsconfig.tests.json" }] }\n', warns: false },
	{ name: 'tests/ with the reference without ./ and with comments', tests: true, tsconfig: '{\n  // Projects\n  "references": [{ "path": ".meeko/tsconfig.tests.json" }],\n}\n', warns: false },
	{ name: 'no tests/', tests: false, tsconfig: withoutReference, warns: false },
	{ name: 'tests/ without a tsconfig.json', tests: true, tsconfig: undefined, warns: false },
]

for (const { name, tests, tsconfig, warns } of cases) {
	test(`the missing reference to the tests project is a warning only with tests/ and no reference: ${name}`, async (context) => {
		const root = await tempProject(context, 'tests-reference')
		if (tests) await mkdir(join(root, 'tests'), { recursive: true })
		if (tsconfig !== undefined) await writeFile(join(root, 'tsconfig.json'), tsconfig)
		const diagnostics = await testsProjectReferenceDiagnostics(root)
		if (!warns) return assert.deepEqual(diagnostics, [])
		assert.equal(diagnostics.length, 1)
		assert.equal(diagnostics[0]!.code, 'MEEK152')
		assert.equal(diagnostics[0]!.severity, 'warning')
		assert.equal(diagnostics[0]!.filename, join(root, 'tsconfig.json'))
		assert.match(diagnostics[0]!.message, /\{ "path": "\.\/\.meeko\/tsconfig\.tests\.json" \}/)
	})
}

// A Docker context usually leaves tests/ out, but tsconfig.json keeps the reference that MEEK152 asks for.
for (const { name, generatedBefore } of [
	{ name: 'a clean project', generatedBefore: false },
	{ name: 'a project whose other tsconfigs were already generated', generatedBefore: true },
]) {
	test(`the build works without tests/ when tsconfig.json references its project: ${name}`, { timeout: 180_000 }, async (context) => {
		const root = await tempProject(context, 'tests-reference-build')
		await writeStaticApp(root, staticAppConfig)
		if (generatedBefore) await generateFrameworkTsconfigs(root)
		await writeFile(join(root, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./.meeko/tsconfig.app.json" }, { "path": "./.meeko/tsconfig.tests.json" }] }\n')
		await assert.doesNotReject(buildProject(root))
	})
}
