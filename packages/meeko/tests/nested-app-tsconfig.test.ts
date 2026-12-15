import assert from 'node:assert/strict'
import { copyFile, mkdir } from 'node:fs/promises'
import { type AddressInfo } from 'node:net'
import { join } from 'node:path'
import test from 'node:test'

import { prepareFrameworkTypes } from '../src/framework/check-project.ts'
import { startDevelopment, stopDevelopmentServer } from '../src/framework/dev-server.ts'
import { initFrameworkProject } from '../src/framework/init.ts'
import { buildProject } from '../src/framework/project.ts'
import { linkRepositoryPackages, tempProject, writeProjectFiles } from './helpers/temp-project.ts'

const routeBlockPage = `<script server lang="ts">
import { definePage } from "@meekojs/meeko/framework";

export const route = definePage({ load: () => ({ name: "Meeko" as string }) });
</script>
<template><p id="inside">inside</p></template>
`

/** An application in a folder whose parent has the same `tsconfig.json`, without the `.meeko` it references: a worktree inside its repository. */
async function nestedApplication(context: Parameters<typeof tempProject>[0]): Promise<string> {
	const outer = await tempProject(context, 'nested-tsconfig')
	const root = join(outer, 'inner')
	await mkdir(root)
	await initFrameworkProject(root)
	await writeProjectFiles(root, { 'app/pages/data.meeko': routeBlockPage })
	await linkRepositoryPackages(root, ['@meekojs/meeko', 'vite'])
	await copyFile(join(root, 'tsconfig.json'), join(outer, 'tsconfig.json'))
	return root
}

test('meeko build reads the tsconfig of the application, not the one of a folder above', { timeout: 120_000 }, async (context) => {
	await buildProject(await nestedApplication(context))
})

test('meeko dev reads the tsconfig of the application for a page with <script server>', { timeout: 60_000 }, async (context) => {
	const root = await nestedApplication(context)
	await prepareFrameworkTypes(root)
	const server = await startDevelopment(root, { appTypesPrepared: true })
	context.after(() => stopDevelopmentServer(server))
	const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/data`)
	const html = await response.text()
	assert.equal(response.status, 200, html)
	assert.match(html, /id="inside"/)
})
