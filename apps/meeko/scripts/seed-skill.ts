// Store the hand-written files of the agent skill (plugins/meeko/skills/meeko: SKILL.md and
// references/*.md, not the generated ui-components.md) as documents of the database, when they have
// none. An existing document is never updated: from the first run on the database wins, and the
// documentation agent and the dashboard maintain the skill. Idempotent.
import { withContent } from './content.mjs'

await withContent(async (load) => {
	const { seedSkillDocuments } = await load('meeko-docs-content/db')
	const result = await seedSkillDocuments()
	console.log(`Skill documents: ${result.created.length} created, ${result.skipped.length} already in the database (kept)${result.ignored.length ? `, ${result.ignored.length} not hand-written (${result.ignored.join(', ')})` : ''}`)
})
