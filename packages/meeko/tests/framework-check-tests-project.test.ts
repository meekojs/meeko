import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { checkFrameworkProject } from '../src/framework/check-project'

test('framework project check type-checks tests/ only when the app has that folder', async () => {
	const parent = resolve('.meeko')
	await mkdir(parent, { recursive: true })
	const root = await mkdtemp(join(parent, 'check-tests-'))
	try {
		await mkdir(join(root, 'app', 'pages'), { recursive: true })
		await mkdir(join(root, 'server', 'core'), { recursive: true })
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
		await symlink(resolve('.'), join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
		await writeFile(join(root, 'app', 'pages', 'index.meeko'), '<template><p>Home</p></template>\n')
		await writeFile(join(root, 'server', 'core', 'total.ts'), 'export const total = (values: number[]): number => values.reduce((sum, value) => sum + value, 0);\n')
		const projectFile = join(root, '.meeko', 'tsconfig.tests.json')
		// Without tests/ nothing changes: no project is generated.
		await checkFrameworkProject(root)
		await assert.rejects(access(projectFile), { code: 'ENOENT' })
		// With tests/, a type error in a test is reported, also through the aliases of the server.
		await mkdir(join(root, 'tests', 'server'), { recursive: true })
		const file = join(root, 'tests', 'server', 'total.test.ts')
		await writeFile(file, 'import { total } from "#server/core/total";\nexport const sum: string = total([1, 2]);\n')
		await assert.rejects(checkFrameworkProject(root), /tsconfig\.tests\.json[\s\S]*total\.test\.ts/)
		await writeFile(file, 'import { total } from "#server/core/total";\nexport const sum: number = total([1, 2]);\n')
		assert.deepEqual(await checkFrameworkProject(root), [])
		// The editor needs the reference in tsconfig.json: without it, a warning that does not fail the check.
		await writeFile(join(root, 'tsconfig.json'), '{ "files": [], "references": [] }\n')
		assert.deepEqual(
			(await checkFrameworkProject(root)).map((diagnostic) => [diagnostic.code, diagnostic.severity]),
			[['MEEK152', 'warning']],
		)
		await writeFile(join(root, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./.meeko/tsconfig.tests.json" }] }\n')
		assert.deepEqual(await checkFrameworkProject(root), [])
		// Without the folder, the project stays while tsconfig.json references it, with nothing to report.
		await rm(join(root, 'tests'), { recursive: true })
		assert.deepEqual(await checkFrameworkProject(root), [])
		await access(projectFile)
		// Removing the reference too removes the project.
		await writeFile(join(root, 'tsconfig.json'), '{ "files": [], "references": [] }\n')
		await checkFrameworkProject(root)
		await assert.rejects(access(projectFile), { code: 'ENOENT' })
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})
