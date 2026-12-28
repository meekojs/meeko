import { extname, relative, resolve } from 'node:path'

const folders = new Set(['app', 'shared'])
const extensions = new Set(['.meeko', '.ts'])

/**
 * The full path of a file of the site whose code is shown. The path can come from the address of a virtual module, which
 * `meeko dev` serves to anybody who asks for it: only the code that the browser gets anyway is given.
 *
 * @param root Folder of the site.
 * @param path From that folder, such as `app/pages/index.meeko`.
 */
export function siteFile(root: string, path: string): string {
	const file = resolve(root, path)
	const [folder = ''] = relative(root, file).split(/[\\/]/)
	if (!folders.has(folder) || !extensions.has(extname(file)) || file.includes('\0')) throw new Error('Only the code of app and shared can be shown.')
	return file
}
