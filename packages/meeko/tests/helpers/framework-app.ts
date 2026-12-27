import { cp, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { repositoryRoot } from './temp-project.ts'

const fixture = join(repositoryRoot, 'tests', 'fixtures', 'framework-app')

/**
 * Writes in `root` the smallest Framework application: a page, the shell, the default layout and a stylesheet.
 * Tests start from it and not from the template of `meeko init-framework`, so the template can change without them.
 */
export async function writeFrameworkApp(root: string): Promise<void> {
	await cp(fixture, root, { recursive: true })
	const { version } = JSON.parse(await readFile(join(repositoryRoot, 'package.json'), 'utf8')) as { version: string }
	const manifest = {
		imports: { '#shared/*': './shared/*', '#server/*': './server/*', '#app/*': './app/*' },
		name: basename(root).toLowerCase(),
		private: true,
		type: 'module',
		scripts: { dev: 'meeko dev .', check: 'meeko check .', build: 'meeko build .', start: 'meeko start .' },
		dependencies: { '@meekojs/meeko': version },
	}
	await writeFile(join(root, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
}
