import ts from '@typescript/typescript6'
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { LanguageProject } from './language-server-workspace.ts'

import { MeekoWorkspace } from '../src/language-server/project.ts'
import { languageProject } from './language-server-workspace.ts'

describe('the projects of a workspace share the files they parse', () => {
	const tsconfig = JSON.stringify({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'es2023', noEmit: true, types: [], paths: { '#own/*': ['./app/*'] } }, include: ['app/**/*.ts'] })
	const application = (name: string) => ({
		[`apps/${name}/package.json`]: `{"name":"${name}","type":"module"}`,
		[`apps/${name}/tsconfig.json`]: tsconfig,
		[`apps/${name}/app/own.ts`]: `export const own = '${name}'\n`,
		[`apps/${name}/app/main.ts`]: "import { own } from '#own/own'\nexport const main = own\n",
	})
	const files = { ...application('admin'), ...application('web'), 'packages/tools/package.json': '{"name":"tools","type":"module"}', 'packages/tools/size.ts': 'export const size = 1\n' }
	let fixture: LanguageProject
	let workspace: MeekoWorkspace
	before(async () => {
		fixture = await languageProject('shared-files-', files)
		workspace = new MeekoWorkspace({ trusted: false })
	})
	after(async () => {
		workspace.dispose()
		await fixture.dispose()
	})

	test('also when each one has its own `paths`, which it resolves from its folder', async () => {
		const programs = await Promise.all(
			['admin', 'web'].map(async (name) => {
				const project = workspace.projectFor(fixture.file(`apps/${name}/app/main.ts`))
				await project.ready()
				return { name, program: project.service.getProgram()! }
			}),
		)
		const [admin, web] = programs.map(({ program }) => program.getSourceFile(ts.getDefaultLibFilePath(program.getCompilerOptions())))
		assert.ok(admin)
		assert.equal(admin, web)
		for (const { name, program } of programs) assert.ok(program.getSourceFile(fixture.file(`apps/${name}/app/own.ts`)), name)
	})

	test('but not the unsaved text that another project had', async () => {
		const size = fixture.file('packages/tools/size.ts')
		const textIn = (name: string, text: string) => {
			const project = workspace.linkedProject(fixture.file(`apps/${name}`), [fixture.file('packages/tools')], true)
			return project.withUnsaved([{ filename: size, text }], () => {
				project.includeModules(() => true)
				return project.service.getProgram()!.getSourceFile(size)?.text
			})
		}
		assert.equal(await textIn('admin', 'export const size = 2\n'), 'export const size = 2\n')
		assert.equal(await textIn('web', 'export const size = 3\n'), 'export const size = 3\n')
	})
})
