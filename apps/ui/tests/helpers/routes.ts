import { readdirSync, readFileSync } from 'node:fs'

/**
 * Every page of the navigation, read from the literal that builds the sidebar, and the sample project of the
 * transitions: a page added there is tested without touching any test.
 */
const source = readFileSync(new URL('../../app/utils/navigation.ts', import.meta.url), 'utf8')
export const navigationRoutes = [...source.matchAll(/href: '([^']+)'/g)].flatMap((match) => match[1] ?? [])
export const routes = [...navigationRoutes, '/transitions/project']

/** Every whole screen to copy, from the files of app/pages/demo. */
export const screens = readdirSync(new URL('../../app/pages/demo', import.meta.url), { recursive: true })
	.map((file) => String(file).replaceAll('\\', '/'))
	.filter((file) => file.endsWith('.meeko'))
	.map((file) => `/demo/${file.replace(/\.meeko$/, '').replace(/(^|\/)index$/, '')}`)
