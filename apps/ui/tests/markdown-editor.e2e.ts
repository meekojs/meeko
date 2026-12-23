// What the builds of the sites have of the Markdown editor, which only an app with `@meekojs/ui/editor` loads: apps/i18n
// does not register the module and apps/ui does. The editor itself is tested in the repository of UI.
import assert from 'node:assert/strict'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

/** Every file of a folder, recursively. */
async function filesIn(directory: string): Promise<string[]> {
	const entries = await readdir(directory, { withFileTypes: true })
	return (await Promise.all(entries.map((entry) => (entry.isDirectory() ? filesIn(join(directory, entry.name)) : [join(directory, entry.name)])))).flat()
}

async function builtFiles(directory: string) {
	const output = fileURLToPath(new URL(directory, import.meta.url))
	assert.ok((await stat(output)).isDirectory(), directory + ' was built')
	const files = (await filesIn(output)).filter((file) => /\.(?:m?js|css)$/.test(file))
	assert.ok(files.length > 3, 'the files of a build')
	return files
}

// The site-browser job of CI builds apps/i18n and apps/ui first.
test('an app with UI but without the editor module has no Crepe, CodeMirror or Vue, on the client or on the server', async () => {
	for (const file of await builtFiles('../../../apps/i18n/.meeko/output/')) assert.doesNotMatch(await readFile(file, 'utf8'), /milkdown|ProseMirror|cm-editor|__VUE_|markdown-editor/, file)
})

test('the server bundle of an app with the editor module has no Crepe, CodeMirror or Vue', async () => {
	// bun/client is a copy of the assets for the browser. The guide names @milkdown/crepe in its install command.
	const server = (await builtFiles('../../../apps/ui/.meeko/output/bun/')).filter((file) => !file.replaceAll('\\', '/').includes('/bun/client/'))
	for (const file of server) assert.doesNotMatch(await readFile(file, 'utf8'), /ProseMirror|cm-editor|__VUE_/, file)
})
