// Writes what is generated from the sources of @meekojs/ui: the catalog of components of the agent skill
// (plugins/meeko/skills/meeko/references/ui-components.md, see src/content/ui-catalog.ts) and the version that added
// each symbol (packages/ui/since.json, see src/content/ui-since.ts), which needs the tags of the repository.
//
//   pnpm skill:catalog                  writes both files
//   pnpm skill:catalog --json           prints the catalog it would write and why since.json is out of date, without
//                                       the tags (scripts/skill-check.mjs compares them with the files)
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { repositoryRoot } from '../src/content/repository'
import { generateUIReferences, uiCatalogPath } from '../src/content/ui-catalog'
import { generateUISince, storedUISinceProblems, uiSincePath, uiSinceText } from '../src/content/ui-since'

const { catalog, symbols } = await generateUIReferences()
if (process.argv.includes('--json')) process.stdout.write(JSON.stringify({ catalog, since: storedUISinceProblems(symbols) }))
else {
	writeFileSync(join(repositoryRoot(), uiCatalogPath), catalog)
	console.log(`${uiCatalogPath}: ${catalog.split('\n').filter((line) => line.startsWith('- `UI')).length} componentes, ${catalog.length} bytes`)
	const since = uiSinceText(generateUISince(symbols))
	writeFileSync(join(repositoryRoot(), uiSincePath), since)
	console.log(`${uiSincePath}: ${symbols.exports.length} exports, ${since.length} bytes`)
}
