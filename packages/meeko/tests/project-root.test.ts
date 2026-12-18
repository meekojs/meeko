import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { onceByRoot, projectRoot } from '../src/compiler/project-root'
import { tempProject } from './helpers/temp-project.ts'

test('projectRoot gives a layer installed in node_modules, also under pnpm, the project that installed it, but not a dependency', async (context) => {
	const root = await tempProject(context, 'project-root-layer')
	const put = async (path: string): Promise<string> => {
		const file = join(root, path)
		await mkdir(join(file, '..'), { recursive: true })
		await writeFile(file, '{}')
		return file
	}
	await put('package.json')
	const layer = 'node_modules/.pnpm/panel@1.0.0/node_modules/panel'
	await put(`${layer}/package.json`)
	await put(`${layer}/app/pages/panel.meeko`)
	await put('node_modules/ui/package.json')
	await put('node_modules/ui/dist/Button.meeko')
	assert.equal(projectRoot(join(root, layer, 'app/pages/panel.meeko')), root)
	assert.equal(projectRoot(join(root, 'node_modules/ui/dist/Button.meeko')), join(root, 'node_modules/ui'))
})

test('onceByRoot loads each project root once, also when the load throws', async () => {
	const calls: string[] = []
	const load = onceByRoot((root: string) => {
		calls.push(root)
		if (root === '/broken') throw new Error('broken')
		return [root]
	})
	const [first, second] = await Promise.all([load('/app'), load('/app')])
	assert.equal(first, second)
	assert.deepEqual(await load('/other'), ['/other'])
	await assert.rejects(load('/broken'), /broken/)
	await assert.rejects(load('/broken'), /broken/)
	assert.deepEqual(calls, ['/app', '/other', '/broken'])
})
