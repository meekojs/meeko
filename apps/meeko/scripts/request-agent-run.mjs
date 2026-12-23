// Requests a run of the documentation agent for this release, if it changed the public API that the
// agent last reviewed (meeko-docs-content `agent/release`). It only stores the request: the job that
// has the key of the Claude API serves it. Does nothing without DOCS_AGENT_RELEASE_TOKENS, the tokens
// (weighted by their price) that the runs of the releases may spend in a day.
//
//   bun run --filter meeko-site docs:agent-request
import { withContent } from './content.mjs'

const reasons = {
	'already-requested': 'this code was already requested',
	'no-baseline': 'the agent has not completed a run yet',
	'open-request': 'a run is already requested',
	'over-budget': 'the budget of the day is spent',
	unchanged: 'the public API did not change since its last completed run',
}

await withContent(async (load) => {
	const { releaseTokens, releaseTokensVariable, requestReleaseRun } = await load('meeko-docs-content/agent/release')
	const dailyTokens = releaseTokens(process.env)
	if (dailyTokens === null) {
		console.log(`${releaseTokensVariable} is not set: this release requests no run of the documentation agent.`)
		return
	}
	const { database, renderDocuments } = await load('meeko-docs-content/db')
	const { currentCodeFacts } = await load('meeko-docs-content/agent/facts')
	const db = database()
	const { documents } = await renderDocuments(db)
	const result = await requestReleaseRun(db, { facts: await currentCodeFacts(documents), dailyTokens })
	console.log(result.status === 'requested' ? `Requested a run of the documentation agent: ${result.changedFacts} facts of the public API changed; it may spend ${result.tokenBudget} tokens.` : `No run of the documentation agent is requested: ${reasons[result.status]}.`)
})
