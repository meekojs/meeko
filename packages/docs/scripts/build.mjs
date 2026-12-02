import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { declareComponents } from '../../../scripts/copy-components.mjs'
import { rebaseComponentDeclaration } from '../../../scripts/rebase-component-declaration.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const directory = join(root, 'src/app/components/Docs')
const cli = fileURLToPath(new URL('./cli.js', import.meta.resolve('@meekojs/meeko')))
const components = (await readdir(directory))
	.filter((name) => name.endsWith('.meeko'))
	.sort()
	.map((name) => join(directory, name))
// One `meeko types` for every component: a process per component spent most of the build loading the CLI.
for (const { source: file, declaration: generated } of await declareComponents(cli, root, components)) {
	const destination = file.replace(/\.meeko$/, '.d.meeko.ts')
	const declaration = rebaseComponentDeclaration(await readFile(generated, 'utf8'), generated, destination)
	let previous
	try {
		previous = await readFile(destination, 'utf8')
	} catch (error) {
		if (error.code !== 'ENOENT') throw error
	}
	if (previous !== declaration) await writeFile(destination, declaration)
}
