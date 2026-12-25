// Fills an empty database with small fixture documents and publishes them, for the browser tests of
// the public site: they read, or copy into a schema of their own, the active snapshot of
// DATABASE_URL. CI runs it on its own PostgreSQL; a database that already has documents is refused.
import { migrate } from '../../src/db/migrations'
import { createDatabase } from '../../src/db/pool'
import { publishDocumentation } from '../../src/publish'
import { databaseUrl, fixtureSources, insertDocuments, reference, referencePage, translation } from './database'

/** A guide with what the tests use of one: the length of a real page, an index with several entries, code to copy and text to search. */
function guideText(title: string, sections: readonly string[], paragraph: string): string {
	const body = sections.map((section, index) => `## ${section}\n\n${`${paragraph} `.repeat(80).trim()}\n\n\`\`\`ts\nconst count${index} = signal(${index})\n\`\`\`\n`)
	return `# ${title}\n\n${paragraph}\n\n${body.join('\n')}`
}

const spanishSections = ['Crear el proyecto', 'Leer un valor', 'Escribir un valor', 'Publicar']
const englishSections = ['Create the project', 'Read a value', 'Write a value', 'Publish']
const english = guideText('Fixture guide', englishSections, 'A signal notifies the component that reads it.')

if (!databaseUrl) throw new Error('DATABASE_URL is required')
const db = createDatabase({ connectionString: databaseUrl })
try {
	await migrate(db)
	const { rows } = await db.query<{ used: boolean }>('SELECT EXISTS (SELECT 1 FROM docs_sources) OR EXISTS (SELECT 1 FROM docs_snapshots) AS used')
	if (rows[0]?.used) throw new Error('The database already has documentation: this seed is only for an empty one')

	const spanish = (title: string) => guideText(title, spanishSections, 'Una señal avisa al componente que la lee.')
	const sources = fixtureSources({ 'docs/framework.md': spanish('Framework full-stack') })
	const translatedFiles = ['docs/framework.md', 'docs/testing.md']
	const translated = sources.filter((entry) => translatedFiles.includes(entry.file ?? '')).map((entry) => translation(entry, english))
	await insertDocuments(db, ...sources, ...translated)
	// A written page of the reference with a body long enough to travel once in the document.
	const body = `## Uso\n\n${'Texto de uso de la página. '.repeat(80).trim()}\n`
	await insertDocuments(db, reference('syntax', 'html', referencePage({ slug: 'html', group: 'syntax', symbol: 'syntax:html', body })))
	const { snapshotId, pages } = await publishDocumentation(db, { publishedBy: 'e2e' })
	console.log(`Published ${pages} fixture pages as snapshot ${snapshotId}`)
} finally {
	await db.end()
}
