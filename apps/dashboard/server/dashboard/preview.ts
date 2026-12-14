// Previews of a draft, rendered in a worker process (scripts/preview-worker.mjs). While one renders, a
// newer request replaces the one that waits, since only the last text of the editor matters.
import type { Preview } from '../../shared/schemas/dashboard'
import type { WorkerRunnerOptions } from './worker-runner'

import { WorkerRunner } from './worker-runner'

/** What the worker renders: a guide or a written reference page with the draft's Markdown, against the documents of the database. */
export interface PreviewRequest {
	readonly file: string
	readonly kind: 'guide' | 'reference' | 'skill'
	readonly markdown: string
}

/** Renders previews in one worker process at a time. */
export class PreviewRunner extends WorkerRunner<PreviewRequest, Preview> {
	constructor(options: WorkerRunnerOptions) {
		super(options, { code: 'PREVIEW', waiting: 'latest' })
	}

	/**
	 * Renders a preview. A request that waits behind a running one is replaced by a newer request
	 * and fails with `409 PREVIEW_SUPERSEDED`; the editor ignores that failure.
	 */
	render(request: PreviewRequest): Promise<Preview> {
		return this.send(request)
	}
}
