import { readFileSync } from 'node:fs'

/**
 * Every page of the navigation, read from the literal that builds the sidebar, and the sample project of the
 * transitions: a page added there is tested without touching any test.
 */
const source = readFileSync(new URL('../../app/utils/navigation.ts', import.meta.url), 'utf8')
export const navigationRoutes = [...source.matchAll(/href: '([^']+)'/g)].flatMap((match) => match[1] ?? [])
export const routes = [...navigationRoutes, '/transitions/project']
