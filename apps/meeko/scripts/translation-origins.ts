// Store, for each outdated translation of a document of the database, the version of its original it
// was translated from when the database does not have it: a translation adopted from Git was made
// from a version older than the one the original was adopted with. The version is read from the
// history of Git, so run it from a checkout with the whole history (the images of the agent and the
// dashboard have none). Idempotent: run it again and it only looks up what is still missing.
import { withContent } from './content.mjs'

await withContent(async (load) => {
	const { recordTranslationOrigins } = await load('meeko-docs-content/db')
	const result = await recordTranslationOrigins()
	console.log(`Translation origins: ${result.recorded.length} recorded, ${result.known} already known, ${result.missing.length} not in Git${result.missing.length ? ` (${result.missing.join(', ')})` : ''}`)
})
