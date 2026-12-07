// Writes the catalog of components of the agent skill (plugins/meeko/skills/meeko/references/ui-components.md) from the
// sources of @meekojs/ui (see src/content/ui-catalog.ts).
//
//   pnpm skill:catalog                  writes the file
//   pnpm skill:catalog --stdout         prints what it would write (scripts/skill-check.mjs compares it with the file)
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { repositoryRoot } from '../src/content/repository'
import { generateUICatalog, uiCatalogPath } from '../src/content/ui-catalog'

const catalog = await generateUICatalog()
if (process.argv.includes('--stdout')) process.stdout.write(catalog)
else {
	writeFileSync(join(repositoryRoot(), uiCatalogPath), catalog)
	console.log(`${uiCatalogPath}: ${catalog.split('\n').filter((line) => line.startsWith('- `UI')).length} componentes, ${catalog.length} bytes`)
}
