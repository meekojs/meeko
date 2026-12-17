// The review of the pages that no change of the code brings back: after the daily run, another one
// takes a few of them, those that readers found unhelpful and those that nobody reviewed for longest,
// checks them against the code and improves them. Once all are reviewed the cycle starts again. It
// spends money every day, so it is off unless `DOCS_AGENT_REVIEW_TOKENS` gives it a daily budget.

/** The variable with the tokens, weighted by their price, that the reviews may spend in a day. Without it nothing is reviewed. */
export const reviewTokensVariable = 'DOCS_AGENT_REVIEW_TOKENS'

/** The trigger of a review, as the history shows it. */
export const reviewTrigger = 'review'

/** Pages that one review takes: each with its translation, they fit in what the gate publishes in a run. */
export const reviewedPagesPerRun = 4

/** Of those, the ones chosen by the votes of the readers at most, so that votes never stop the cycle. */
const maxVotedPages = reviewedPagesPerRun / 2

/** A Spanish original that a review may take. */
export interface ReviewCandidate {
	readonly file: string
	/** When a review last covered it, or `null`. */
	readonly reviewedAt: Date | null
	/** When its current text was published, or `null` for the text it was imported with. */
	readonly changedAt: Date | null
	/** "Not helpful" votes since the last review. */
	readonly unhelpful: number
}

const byAge = (a: Date | null, b: Date | null): number => (a?.getTime() ?? 0) - (b?.getTime() ?? 0)

/** The pages of the next review: the most voted as unhelpful, then those reviewed longest ago (never, first), the oldest text first. */
export function choosePages(candidates: readonly ReviewCandidate[]): ReviewCandidate[] {
	const voted = candidates
		.filter((page) => page.unhelpful > 0)
		.sort((a, b) => b.unhelpful - a.unhelpful)
		.slice(0, maxVotedPages)
	const oldest = candidates.filter((page) => !voted.includes(page)).sort((a, b) => byAge(a.reviewedAt, b.reviewedAt) || byAge(a.changedAt, b.changedAt) || (a.file < b.file ? -1 : 1))
	return [...voted, ...oldest].slice(0, reviewedPagesPerRun)
}
