import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * The `rename` of a components folder whose components are `X/Index.meeko`: each one by the name of its folder
 * (`Button/Index` is `UIButton`, `Layout/Default/Index` is `UILayoutDefault`). Meeko gives that name by itself,
 * but it also registers `UIButtonIndex` as a deprecated alias, kept for the projects whose components were
 * named so before Meeko 1.8; UI never had those names, so they are left out. Internal components are skipped,
 * as the `exclude` of the folder does.
 */
export function indexComponentNames(directory: URL, prefix: string): Record<string, string> {
	const names: Record<string, string> = {}
	for (const entry of readdirSync(fileURLToPath(directory), { recursive: true }) as string[]) {
		const path = entry.replaceAll('\\', '/')
		if (!/(?:^|\/)Index\.meeko$/.test(path) || path.split('/').includes('internal')) continue
		const folders = path.split('/').slice(0, -1)
		if (folders.length) names[path.replace(/\.meeko$/, '')] = prefix + folders.join('')
	}
	return names
}
