// Make the database the only source of the guides and the reference of the site (docs/** and
// their translations in docs/en): docs:import stops updating them from Git. It runs once by hand,
// never in the release; it is idempotent, and it changes no text and no revision.
import { withContent } from './content.mjs'

await withContent(async (load) => {
	const { adoptDocumentation } = await load('meeko-docs-content/db')
	const adopted = await adoptDocumentation()
	console.log(adopted ? `Adopted ${adopted} documentation sources: the database owns them and docs:import leaves them alone` : 'No documentation source to adopt: the database already owns all of docs/')
})
