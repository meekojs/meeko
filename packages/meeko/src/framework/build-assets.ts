import type { Plugin } from 'vite'

import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { extname, join, relative, resolve, sep } from 'node:path'

import type { AssetManifest, AssetRecord } from '../server/runtime/assets'
import type { BuildAppData } from './app-manifest'

import { assetKey } from './asset-key'
import { clientOutput } from './build-outputs'
import { contentTypes } from './content-types'

async function listFiles(directory: string): Promise<string[]> {
	const found: string[] = []
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const file = join(directory, entry.name)
		if (entry.isDirectory()) found.push(...(await listFiles(file)))
		else if (entry.isFile()) found.push(file)
	}
	return found
}

type ViteManifest = Record<string, { file?: string; css?: string[]; assets?: string[]; imports?: string[] }>

/**
 * Lists the public client build, which already contains Vite's copy of
 * `public/`. Only files emitted by Vite (listed in its manifest, so content
 * hashed) are immutable; copied `public/` files keep the same URL across edits. `immutable` adds
 * the paths (build-relative, without the leading slash) of the module public files that declared
 * themselves immutable, whose URL changes whenever their content does. `cacheControl` gives a
 * literal `Cache-Control` to the files of `public/` that `server.publicCache` matches, by manifest key.
 */
export async function assetManifest(directory: string, viteManifest: ViteManifest, immutable: Iterable<string> = [], cacheControl: ReadonlyMap<string, string> = new Map()): Promise<AssetManifest> {
	const hashed = new Set<string>()
	for (const path of immutable) hashed.add(assetKey(path.split('/')))
	for (const chunk of Object.values(viteManifest)) {
		for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
			if (file) hashed.add(assetKey(file.split('/')))
		}
	}
	const assets: Record<string, AssetRecord> = {}
	for (const file of (await listFiles(directory)).sort()) {
		const path = relative(directory, file).split(sep)
		if (path[0] === '.vite') continue
		const content = await readFile(file)
		const key = assetKey(path)
		assets[key] = {
			type: contentTypes[extname(file).toLowerCase()] ?? 'application/octet-stream',
			etag: `"${createHash('sha256').update(content).digest('base64url').slice(0, 27)}"`,
			size: content.byteLength,
			...(hashed.has(key) ? { immutable: true } : {}),
			...(cacheControl.has(key) ? { cacheControl: cacheControl.get(key)! } : {}),
		}
	}
	return assets
}

export async function readViteManifest(root: string): Promise<ViteManifest> {
	return JSON.parse(await readFile(resolve(root, clientOutput, '.vite/manifest.json'), 'utf8')) as ViteManifest
}

/** The files of each module as indices into a table of URLs without repetitions. */
class UrlTable {
	readonly files: string[] = []
	readonly modules: Record<string, number[]> = {}
	readonly #indices = new Map<string, number>()

	add(module: string, urls: Iterable<string>): void {
		const found = [...urls].map((url) => {
			let index = this.#indices.get(url)
			if (index === undefined) this.#indices.set(url, (index = this.files.push(url) - 1))
			return index
		})
		if (found.length) this.modules[module] = found
	}
}

/**
 * Plugin of the client build that fills `found` with the stylesheets that hold CSS imported from a
 * script (`import '@/styles/theme.css'`). Vite joins it in one file per chunk with the `<style>` of
 * the components, and its manifest does not tell them apart.
 */
export function importedStylesheets(found: Set<string>): Plugin {
	return {
		name: 'meeko:imported-stylesheets',
		// Before Vite removes the chunks that only hold CSS and gives their stylesheet to the importers.
		enforce: 'pre',
		generateBundle(_options, bundle) {
			for (const output of Object.values(bundle)) {
				if (output.type !== 'chunk' || !output.moduleIds.some(isImportedStylesheet)) continue
				for (const file of output.viteMetadata?.importedCss ?? []) found.add(file)
			}
		},
	}
}

const stylesheetId = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/

/** Whether a module is a stylesheet whose CSS goes to the page: not the `<style>` of a component, nor a sheet read as text or as a URL. */
function isImportedStylesheet(id: string): boolean {
	return stylesheetId.test(id) && !/[?&](?:meeko-style|inline|raw|url)(?:[=&]|$)/.test(id)
}

/**
 * Client files of the build: the entry, its stylesheets and the static imports it preloads and,
 * for each module in `modules` (keys such as `/app/pages/index.meeko`: the pages, layouts and
 * sidecars that the entry loads with `import()`), the static import closure of its chunk without
 * what the entry already preloads. A module's dynamic imports are never followed: they load when a
 * component asks for them. The URLs live once in a shared table and each module lists indices into
 * it, so the layouts every route shares and the chunks every page imports are not repeated.
 *
 * `importedStyles` are the stylesheets of the build that hold CSS imported from a script
 * ({@link importedStylesheets}). Each module lists every stylesheet of its closure in the order in
 * which Vite's loader links them, the ones of its imports first, and `imported` says which are
 * those: the others only repeat the `<style>` of components that the document already inlines.
 */
export function clientAssets(manifest: ViteManifest, entryKey: string, modules: readonly string[] = [], importedStyles: ReadonlySet<string> = new Set()): BuildAppData['client'] {
	const entry = manifest[entryKey]
	if (!entry?.file) throw new Error(`Missing ${entryKey} in the Vite client manifest`)
	const css = new Set(entry.css ?? [])
	const preload = new Set<string>()
	const visit = (key: string): void => {
		const chunk = manifest[key]
		if (!chunk?.file || preload.has(chunk.file)) return
		preload.add(chunk.file)
		for (const file of chunk.css ?? []) css.add(file)
		for (const child of chunk.imports ?? []) visit(child)
	}
	for (const key of entry.imports ?? []) visit(key)
	const url = (file: string): string => assetKey(file.split('/'))
	const scripts = new UrlTable()
	const styles = new UrlTable()
	for (const module of [...new Set(modules)].sort()) {
		const closure: string[] = []
		const sheets = new Set<string>()
		const seen = new Set<string>()
		const add = (key: string): void => {
			const chunk = manifest[key]
			const file = chunk?.file
			if (!file || seen.has(file)) return
			seen.add(file)
			if (file !== entry.file && !preload.has(file)) closure.push(url(file))
			for (const child of chunk.imports ?? []) add(child)
			for (const sheet of chunk.css ?? []) if (!css.has(sheet)) sheets.add(url(sheet))
		}
		// Vite's manifest keys are relative to the project root, without the leading slash.
		add(module.slice(1))
		scripts.add(module, closure)
		styles.add(module, sheets)
	}
	const importedUrls = new Set([...importedStyles].map(url))
	const imported = styles.files.flatMap((file, index) => (importedUrls.has(file) ? [index] : []))
	return {
		entry: url(entry.file),
		css: [...css].map(url),
		preload: [...preload].map(url),
		...(scripts.files.length ? { modulePreload: { files: scripts.files, modules: scripts.modules } } : {}),
		...(imported.length ? { stylesheets: { files: styles.files, modules: styles.modules, imported } } : {}),
	}
}
