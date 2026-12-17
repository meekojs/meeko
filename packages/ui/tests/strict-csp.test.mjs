import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

const components = new URL('../src/app/components/', import.meta.url)

async function* files(directory) {
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory)
		if (entry.isDirectory()) yield* files(url)
		else if (entry.name.endsWith('.meeko')) yield url
	}
}

// A static `style="..."` attribute is blocked by a strict CSP (`style-src-attr`) on every load: the
// toast host of <UIApp> had one, and its three values are classes in `toastHost`.
test('no component writes a static style attribute', async () => {
	const offenders = []
	for await (const url of files(components)) {
		const source = await readFile(url, 'utf8')
		if (/(^|[\s"'])style\s*=\s*["']/m.test(source.replace(/bind:style\s*=/g, ''))) offenders.push(url.pathname.split('/components/')[1])
	}
	assert.deepEqual(offenders, [])
})

test('the toast host of <UIApp> takes its reset from classes', async () => {
	const theme = await readFile(new URL('Toast/theme.ts', components), 'utf8')
	const host = theme.slice(theme.indexOf('export const toastHost'))
	for (const reset of ['p-0', '[border:0]', 'bg-transparent']) assert.match(host, new RegExp(`[ '\\[]${reset.replace(/[[\]]/g, '\\$&')}[ ']`), `${reset} falta en toastHost`)
})
