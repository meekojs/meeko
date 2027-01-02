import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const app = fileURLToPath(new URL('../app', import.meta.url))

const filesOf = (folder: string, extensions: RegExp) =>
	readdirSync(folder, { recursive: true })
		.map(String)
		.filter((file) => extensions.test(file) && !file.includes('node_modules'))
		.map((file) => readFileSync(join(folder, file), 'utf8'))

// A .meeko file styles only with its <style>; the rest of it has strings, such as `image/*`, that look like CSS comments.
const stylesOf = (folder: string) => [...filesOf(folder, /\.css$/), ...filesOf(folder, /\.meeko$/).flatMap((source) => [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]!))]

// A class that the packages rename or retire does not fail anything by itself: the page only loses its look.
test('each class written in the site has a style somewhere', () => {
	const sheets = [
		join(dirname(require.resolve('@meekojs/ui/api.json')), 'src/app/styles'),
		join(dirname(require.resolve('meeko-docs/package.json')), 'src/app'),
		app,
	].flatMap(stylesOf)
	const styled = new Set(
		sheets
			.join('\n')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.match(/\.[a-zA-Z_][\w-]*/g)
			?.map((selector) => selector.slice(1)),
	)
	const written = filesOf(app, /\.(meeko|ts)$/).flatMap((source) => [...source.matchAll(/(?<![\w:-])class="([^"{}]*)"/g)].flatMap((match) => match[1]!.split(/\s+/).filter(Boolean)))

	assert.deepEqual([...new Set(written.filter((name) => !styled.has(name)))].sort(), [])
})
