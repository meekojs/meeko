import { execFile } from 'node:child_process'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { rebaseComponentDeclaration } from '../../../scripts/rebase-component-declaration.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const directory = join(root, 'src/app/components/Docs')
const cli = fileURLToPath(new URL('./cli.js', import.meta.resolve('@meekojs/meeko')))
const components = (await readdir(directory))
	.filter((name) => name.endsWith('.meeko'))
	.sort()
	.map((name) => join(directory, name))
// One `meeko types` for every component: a process per component spent most of the build loading the CLI.
const { stdout } = await promisify(execFile)(process.execPath, [cli, 'types', ...components], { cwd: root, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
const printed = new Set(stdout.split(/\r?\n/).filter(Boolean))
for (const file of components) {
	// The CLI prints the `.meeko/types` path of each component among its outputs.
	const generated = join(root, '.meeko', 'types', relative(root, file)).replace(/\.meeko$/, '.d.meeko.ts')
	if (!printed.has(generated)) throw new Error(`meeko types did not declare ${file} at ${generated}:\n${stdout}`)
	const destination = file.replace(/\.meeko$/, '.d.meeko.ts')
	const declaration = rebaseComponentDeclaration(await readFile(generated, 'utf8'), generated, destination)
	let previous: string | undefined
	try {
		previous = await readFile(destination, 'utf8')
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
	}
	if (previous !== declaration) await writeFile(destination, declaration)
}
