import { readdirSync, readFileSync } from 'node:fs'

/**
 * Every page of the navigation, read from the literal that builds the sidebar, and the sample project of the
 * transitions: a page added there is tested without touching any test.
 */
const source = readFileSync(new URL('../../app/utils/navigation.ts', import.meta.url), 'utf8')
export const navigationRoutes = [...source.matchAll(/href: '([^']+)'/g)].flatMap((match) => match[1] ?? [])
export const routes = [...navigationRoutes, '/transitions/project']

/** The components of a folder of app/pages, without the layouts and the error pages of Meeko (`+…`). */
const pagesIn = (folder: string) =>
	readdirSync(new URL(`../../app/pages/${folder}`, import.meta.url), { recursive: true })
		.map((file) => String(file).replaceAll('\\', '/'))
		.filter((file) => file.endsWith('.meeko') && !/(^|\/)\+/.test(file))

const routeOf = (folder: string, file: string) => `/${folder}/${file.replace(/\.meeko$/, '').replace(/(^|\/)index$/, '')}`.replace(/\/$/, '')

/** The one that a screen whose route has an `[id]` opens, by its folder. */
const sampleIds: Readonly<Record<string, string>> = { clients: '1', orders: '1042', products: 'table' }

/** Every whole screen to copy, from the files of app/pages/demo. */
export const screens = pagesIn('demo').map((file) => routeOf('demo', file).replace(/([^/]+)\/\[id\]$/, (_, folder: string) => `${folder}/${sampleIds[folder]}`))

/** Each page of Screens, with how many files it shows. */
export const screenPages = pagesIn('screens').map((file) => ({
	route: routeOf('screens', file),
	files: readFileSync(new URL(`../../app/pages/screens/${file}`, import.meta.url), 'utf8').match(/<DocsFile\b/g)?.length ?? 0,
}))
