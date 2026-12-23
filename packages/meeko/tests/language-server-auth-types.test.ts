import ts from '@typescript/typescript6'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { MeekoProject } from '../src/language-server/project.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

/** A component that reads `field` of the user, with useAuth() autoimported. */
const menu = (field: string) => `<script lang="ts">
const auth = useAuth();
const label = (): string => auth.user.value?.${field} ?? "";
</script>

<template><p>{label()}</p><button type="button" on:click="() => auth.logout({ redirect: '/' })">Salir</button></template>
`

/** A page that requires a user in <script server>, with requireUser() autoimported. */
const page = (field: string) => `<script server lang="ts">
const user = await requireUser();
export const name: string = user.${field};
</script>

<template><p>{name}</p></template>
`

test("the editor autoimports useAuth() and requireUser() and types the user with the project's MeekoUser", { timeout: 120_000 }, async () => {
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko', 'lsp-auth-types-'))
	let project: MeekoProject | undefined
	try {
		await writeFile(join(root, 'package.json'), '{"private":true,"type":"module"}\n')
		await mkdir(join(root, 'node_modules', '@meekojs'), { recursive: true })
		await symlink(resolve('.'), join(root, 'node_modules', '@meekojs', 'meeko'), 'junction')
		await writeFile(
			join(root, 'tsconfig.json'),
			`${JSON.stringify({
				compilerOptions: { strict: true, module: 'ESNext', moduleResolution: 'Bundler', target: 'ES2022', lib: ['ES2022', 'DOM'], types: [], noEmit: true, skipLibCheck: true },
			})}\n`,
		)
		await mkdir(join(root, 'server', 'types'), { recursive: true })
		await writeFile(
			join(root, 'server', 'types', 'user.d.ts'),
			`import type {} from "@meekojs/meeko/server";
declare module "@meekojs/meeko/server" {
  interface MeekoUser { name: string; role: "owner" }
}
`,
		)
		await mkdir(join(root, 'app', 'components'), { recursive: true })
		await mkdir(join(root, 'app', 'pages'), { recursive: true })
		project = new MeekoProject(root, { trusted: false })
		await project.ready()
		const diagnostics = (filename: string, source: string): string[] => {
			const component = project!.setDocument(filename, source)
			assert.ok(component, String(project!.componentError(filename)))
			const files = [component.virtualFilename, ...(component.server ? [component.server.virtualFilename] : [])]
			return files.flatMap((file) => project!.service.getSemanticDiagnostics(file)).map((item) => `${item.code}: ${ts.flattenDiagnosticMessageText(item.messageText, ' ')}`)
		}
		const menuFile = join(root, 'app', 'components', 'UserMenu.meeko')
		assert.deepEqual(diagnostics(menuFile, menu('name')), [])
		assert.ok(
			diagnostics(menuFile, menu('email')).some((message) => /Property 'email' does not exist on type 'MeekoUser'/.test(message)),
			'the user has the declared fields',
		)
		const pageFile = join(root, 'app', 'pages', 'panel.meeko')
		assert.deepEqual(diagnostics(pageFile, page('name')), [])
		assert.ok(diagnostics(pageFile, page('email')).some((message) => /Property 'email' does not exist on type 'MeekoUser'/.test(message)))
	} finally {
		project?.service.dispose()
		await removeDirectory(root)
	}
})
