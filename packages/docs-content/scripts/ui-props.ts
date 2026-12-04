// Writes the props tables of the components of @meekojs/ui that the site generates (see src/content/ui-props.ts).
// A missing or outdated English description is a warning here, so that dev and build go on, and an error in
// tests/ui-props.test.ts.
//
//   pnpm -F meeko-docs-content ui-props
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { repositoryRoot } from '../src/content/repository'
import { documentedComponents, readUIPropTranslations, uiApiGuides, uiApiReference, uiApiReferenceBlock, uiPropsModule, uiPropsModulePath, uiPropsTranslationsPath, uiPropTables, withoutTablePadding, withUIApiReference } from '../src/content/ui-props'

const root = repositoryRoot()
const components = documentedComponents()
const { tables, missing, outdated, undeclared, members } = await uiPropTables(components, readUIPropTranslations())
writeFileSync(join(root, uiPropsModulePath), uiPropsModule(tables))
console.log(`${uiPropsModulePath}: ${components.length} componentes`)
// The reference of the guides, which git keeps: written only if it changed, and formatted as the repository asks.
const guides = Object.entries(uiApiGuides).filter(([locale, guide]) => {
	const path = join(root, guide)
	const before = readFileSync(path, 'utf8')
	const reference = uiApiReference(tables, members, locale as 'en' | 'es')
	// Prettier pads the tables: only a change of content rewrites the guide.
	if (withoutTablePadding(uiApiReferenceBlock(before)) === withoutTablePadding(reference)) return false
	const after = withUIApiReference(before, reference, guide)
	writeFileSync(path, after)
	return true
})
if (guides.length) {
	// On Windows pnpm is pnpm.cmd, which only a shell finds.
	execFileSync('pnpm', ['exec', 'prettier', '--write', ...guides.map(([, guide]) => guide)], { cwd: root, shell: process.platform === 'win32', stdio: 'ignore' })
	console.log(`${guides.map(([, guide]) => guide).join(', ')}: referencia de props regenerada`)
}
if (missing.length) console.warn(`Sin traducción en ${uiPropsTranslationsPath} (se muestra en español): ${missing.length} props`)
if (outdated.length) console.warn(`Traducción desactualizada en ${uiPropsTranslationsPath} (el JSDoc cambió): ${outdated.join(', ')}`)
if (undeclared.length) console.warn(`Variantes de la receta sin declarar en el types.ts de su componente (sin JSDoc): ${undeclared.join(', ')}`)
