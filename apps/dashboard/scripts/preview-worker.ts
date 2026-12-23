// The preview worker of the dashboard: it renders one source with the text of a draft
// (meeko-docs-content/preview) for each message. Each render has a source context of its own, so
// nothing of one draft reaches the next, and runs against the documents of the database: the
// repository has no `docs/` pages to read.
import type { PreviewInput } from 'meeko-docs-content/preview'

import { serveWorker } from './worker.ts'

await serveWorker<Pick<PreviewInput, 'file' | 'kind' | 'markdown'>>(async ({ load, openDatabase }) => {
	const { renderSourcePreview } = await load('meeko-docs-content/preview')
	const { renderDocuments } = await load('meeko-docs-content/db')
	const db = await openDatabase()
	return async ({ file, kind, markdown }) => {
		const { documents } = await renderDocuments(db)
		return renderSourcePreview({ file, kind, markdown, documents })
	}
})
