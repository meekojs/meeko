// Writes the two catalogs that an agent reads: the one of the components of @meekojs/ui
// (src/content/ui-components.md, see src/content/ui-catalog.ts), from the installed package, and the manifest of
// @meekojs/meeko with a line per module (packages/meeko/catalog.json, see src/content/package-catalog.ts), which needs
// the tags of the repository.
//
//   bun run skill:catalog                  writes both files
//   bun run skill:catalog --json           prints the catalog of components it would write and why the manifest is out of
//                                       date, without the tags (scripts/skill-check.mjs compares them with the files)
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { catalogPath, catalogText, generatePackageCatalog, storedCatalogProblems } from '../src/content/package-catalog'
import { repositoryRoot } from '../src/content/repository'
import { generateUICatalog, uiCatalogPath } from '../src/content/ui-catalog'

const catalog = generateUICatalog()
if (process.argv.includes('--json')) process.stdout.write(JSON.stringify({ catalog, manifest: storedCatalogProblems() }))
else {
	writeFileSync(join(repositoryRoot(), uiCatalogPath), catalog)
	console.log(`${uiCatalogPath}: ${catalog.split('\n').filter((line) => line.startsWith('- `UI')).length} componentes, ${catalog.length} bytes`)
	const manifest = generatePackageCatalog({ tags: true })
	const text = catalogText(manifest)
	writeFileSync(join(repositoryRoot(), catalogPath), text)
	console.log(`${catalogPath}: ${manifest.pieces.length} piezas, ${text.length} bytes`)
}
