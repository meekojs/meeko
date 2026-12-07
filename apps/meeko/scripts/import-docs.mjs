// Store what the repository still owns as base sources of the dashboard: the changelog of the
// package and the pages of apps/ui and apps/i18n. The guides, the reference and the translations of
// the site are documents of the database: they are edited in the dashboard or by the agent, and
// this import never creates, changes or removes them. Revisions are never changed.
import { withContent } from './content.mjs'

await withContent(async (load) => {
	const { countTranslations, importRepositorySources, listTranslations } = await load('meeko-docs-content/db')
	const result = await importRepositorySources()
	console.log(`Imported documentation sources: ${result.inserted} new, ${result.updated} updated, ${result.unchanged} unchanged, ${result.removed} removed, ${result.restored} restored, ${result.skipped} skipped (owned by the database)`)
	const english = countTranslations(await listTranslations(undefined, { locale: 'en' }))
	console.log(`English translations: ${english.translated} translated, ${english.outdated} outdated, ${english.missing} missing of ${english.total}`)
})
