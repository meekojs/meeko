import type { RouteId } from '@meekojs/meeko/framework'

/** A link of <DocsText>: a route of the app, the same with an anchor, an anchor of the page or a URL. */
export type DocsTextLink = RouteId | `${RouteId}#${string}` | `#${string}` | `https://${string}`
