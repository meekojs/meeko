import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { linkRepositoryPackages, tempProject } from './helpers/temp-project.ts'

async function put(root: string, path: string, source: string): Promise<void> {
	const file = join(root, path)
	await mkdir(dirname(file), { recursive: true })
	await writeFile(file, source)
}

test('a layer installed from node_modules sees the autoimports and aliases of the project', { timeout: 240_000 }, async (context) => {
	const root = await tempProject(context, 'check-package-layer')
	await linkRepositoryPackages(root)
	await put(root, 'package.json', '{"private":true,"type":"module"}\n')
	await put(root, 'meeko.config.mjs', 'export default { layers: ["./node_modules/panel"] };\n')
	await put(root, 'app/components/Box.meeko', '<template><p>box</p></template>\n')
	await put(root, 'app/pages/index.meeko', '<template><main><Box /></main></template>\n')
	await put(root, 'shared/schemas/user.ts', 'export interface User { name: string }\n')
	await put(root, 'node_modules/panel/package.json', '{"name":"panel","type":"module"}\n')
	await put(root, 'node_modules/panel/app/pages/panel.meeko', '<script lang="ts">\nimport type { User } from "#shared/schemas/user"\nconst user: User = { name: "a" }\nconst title = useHead({ title: "x" })\n</script>\n<template><main><Box />{user.name}</main></template>\n')
	await put(root, 'node_modules/panel/app/composables/usePanel.ts', 'import type { User } from "#shared/schemas/user"\nexport function usePanel(user: User) { useHead({ title: user.name }); return isClientError(user) }\n')
	assert.deepEqual(await checkFrameworkProject(root), [])

	// Being checked with the project's names does not stop a real error of the layer from showing.
	await put(root, 'node_modules/panel/app/composables/useBroken.ts', 'export const broken: number = "x"\n')
	const message = await checkFrameworkProject(root).then(
		() => '',
		(error: Error) => error.message,
	)
	assert.match(message, /useBroken\.ts.*TS2322/s)
})
