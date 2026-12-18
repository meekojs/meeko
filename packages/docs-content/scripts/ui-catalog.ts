// Writes what is generated from the sources of @meekojs/ui: the catalog of components for agents
// (src/content/ui-components.md, see src/content/ui-catalog.ts) and the version that added
// each symbol (packages/ui/since.json, see src/content/ui-since.ts), which needs the tags of the repository, and the
// manifest of each published package with a line per module and component (packages/meeko/catalog.json and
// packages/ui/catalog.json, see src/content/package-catalog.ts), which needs the tags too.
//
//   pnpm skill:catalog                  writes the four files
//   pnpm skill:catalog --json           prints the catalog it would write, why since.json is out of date and why each manifest
//                                       is, without the tags (scripts/skill-check.mjs compares them with the files)
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { catalogPathOf, catalogText, cataloguedPackages, generatePackageCatalog, storedCatalogProblems } from '../src/content/package-catalog'
import { repositoryRoot } from '../src/content/repository'
import { generateUIReferences, readUICatalogMetadata, uiCatalogPath } from '../src/content/ui-catalog'
import { generateUISince, storedUISinceProblems, uiSincePath, uiSinceText } from '../src/content/ui-since'

const { catalog, symbols } = await generateUIReferences()
const components = readUICatalogMetadata()
if (process.argv.includes('--json')) process.stdout.write(JSON.stringify({ catalog, since: storedUISinceProblems(symbols), manifests: storedCatalogProblems(components) }))
else {
	writeFileSync(join(repositoryRoot(), uiCatalogPath), catalog)
	console.log(`${uiCatalogPath}: ${catalog.split('\n').filter((line) => line.startsWith('- `UI')).length} componentes, ${catalog.length} bytes`)
	const sinceIndex = generateUISince(symbols)
	const since = uiSinceText(sinceIndex)
	writeFileSync(join(repositoryRoot(), uiSincePath), since)
	console.log(`${uiSincePath}: ${symbols.exports.length} exports, ${since.length} bytes`)
	for (const target of cataloguedPackages) {
		const manifest = generatePackageCatalog(target, { components, since: sinceIndex, tags: true })
		const text = catalogText(manifest)
		writeFileSync(join(repositoryRoot(), catalogPathOf(target)), text)
		console.log(`${catalogPathOf(target)}: ${manifest.pieces.length} piezas, ${text.length} bytes`)
	}
}
