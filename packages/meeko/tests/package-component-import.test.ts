import type { Location } from 'vscode-languageserver/node'

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'

import { checkFrameworkProject } from '../src/framework/check-project.ts'
import { buildProject } from '../src/framework/project.ts'
import { componentDiagnostics } from '../src/language-server/diagnostics.ts'
import { definition } from '../src/language-server/features.ts'
import { generateTypes } from '../src/types.ts'
import { meeko } from '../src/vite.ts'
import { linkRepositoryPackages, tempProject, writeProjectFiles } from './helpers/temp-project.ts'
import { languageProject } from './language-server-workspace.ts'

/** A package that publishes one component by its name, with its declaration beside it, and keeps another for itself. */
const packageFiles = {
	'node_modules/@acme/pieces/package.json': `${JSON.stringify({ name: '@acme/pieces', version: '1.0.0', type: 'module', exports: { './components/Chip.meeko': { types: './dist/Chip.d.meeko.ts', default: './dist/Chip.meeko' } } })}\n`,
	'node_modules/@acme/pieces/dist/Chip.meeko': '<script lang="ts">\nimport * as Dot from "./Dot.meeko";\nconst props = defineProps<{ label: string }>();\n</script>\n<template><div class="chip"><Dot />{props.label}</div></template>\n<style scoped>\n.chip { color: rebeccapurple; }\n</style>\n',
	'node_modules/@acme/pieces/dist/Dot.meeko': '<template><i>*</i></template>\n',
}

/** The component of the app that takes the place of the package's and paints it. */
const chip = (specifier: string, label = '"piece"', tag = 'div'): string => `<script lang="ts">\nimport * as Original from "${specifier}";\n</script>\n<template><${tag}><Original bind:label='${label}' /></${tag}></template>\n`

const published = '@acme/pieces/components/Chip.meeko'

async function writePackage(root: string): Promise<void> {
	await writeProjectFiles(root, packageFiles)
	await generateTypes(packageFiles['node_modules/@acme/pieces/dist/Chip.meeko'], join(root, 'node_modules/@acme/pieces/dist/Chip.meeko'), { adjacent: true })
}

test('a .meeko that a package publishes is imported by its name: meeko check, dev and build, also from the node_modules of the workspace', { timeout: 240_000 }, async (context) => {
	const workspace = await tempProject(context, 'package-component')
	const root = join(workspace, 'apps', 'web')
	const write = (label?: string, specifier = published): Promise<void> => writeProjectFiles(root, { 'app/components/Chip.meeko': chip(specifier, label) })
	await writePackage(workspace)
	await linkRepositoryPackages(workspace, ['@meekojs/meeko', 'vite'])
	await writeProjectFiles(root, {
		'package.json': `${JSON.stringify({ name: 'web', private: true, type: 'module', dependencies: { '@acme/pieces': '*' } })}\n`,
		'meeko.config.mjs': 'export default { server: { adapter: "static" } };\n',
		'app/pages/index.meeko': '<template><Chip /></template>\n',
		'app/pages/index.route.ts': 'import { definePage } from "@meekojs/meeko/framework";\n\nexport const route = definePage({ render: "prerender" });\n',
	})
	await write()

	assert.deepEqual(await checkFrameworkProject(root), [])

	const server = await createServer({ root, configFile: false, plugins: [meeko()], server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
	try {
		const module = (await server.ssrLoadModule('/app/components/Chip.meeko')) as { renderToString(): string }
		assert.match(module.renderToString().replace(/<!--.*?-->/g, ''), /<i>\*<\/i>piece/)
		const client = await server.transformRequest('/app/components/Chip.meeko')
		assert.match(client?.code ?? '', /node_modules\/@acme\/pieces\/dist\/Chip\.meeko/)
	} finally {
		await server.close()
	}

	const { output } = await buildProject(root)
	assert.match((await readFile(join(output, 'index.html'), 'utf8')).replace(/<!--.*?-->/g, ''), /<i>\*<\/i>piece/)

	await write('3')
	await assert.rejects(checkFrameworkProject(root), /Chip\.meeko.*TS2322/)
	for (const specifier of ['@acme/pieces/dist/Dot.meeko', '@acme/missing/Chip.meeko']) {
		await write(undefined, specifier)
		await assert.rejects(checkFrameworkProject(root), /MEEK033/, specifier)
	}
})

test('the editor goes to the component of a package imported by its name and marks the one it does not publish', { timeout: 60_000 }, async () => {
	const workspace = await languageProject('package-component-', {
		...packageFiles,
		'app/components/Chip.meeko': chip(published),
		'app/components/Paragraph.meeko': chip(published, undefined, 'p'),
		'app/components/Hidden.meeko': chip('@acme/pieces/dist/Dot.meeko'),
	})
	try {
		await writePackage(workspace.root)
		const component = await workspace.open('app/components/Chip.meeko')
		const [target] = definition(component, component.at('<Original', 2)) as Location[]
		assert.ok(target?.uri.endsWith('/node_modules/@acme/pieces/dist/Chip.meeko'), JSON.stringify(target))
		const codes = async (name: string): Promise<unknown[]> => {
			const { document } = await workspace.open(name)
			return (await componentDiagnostics(workspace.project, document, workspace.file(name), () => undefined)).map((item) => item.code)
		}
		assert.deepEqual(await codes('app/components/Chip.meeko'), [])
		// The <div> it paints cannot go in a <p>: its template is read as that of any other import.
		assert.deepEqual(await codes('app/components/Paragraph.meeko'), ['MEEK139'])
		assert.deepEqual(await codes('app/components/Hidden.meeko'), ['MEEK033'])
	} finally {
		await workspace.dispose()
	}
})
