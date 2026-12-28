// Writes the module with the props tables, snippets and events of the components of @meekojs/ui that the site of UI uses
// (see src/content/ui-props.ts). A missing or outdated translation is a warning here, so that dev and build go on, and an
// error in tests/ui-props.test.ts.
//
//   bun run --filter meeko-docs-content ui-props
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { repositoryRoot } from '../src/content/repository'
import { uiComponentNames } from '../src/content/ui-package'
import { readUIPropTranslations, uiPropsModule, uiPropsModulePath, uiPropsTranslationsPath, uiPropTables } from '../src/content/ui-props'

const root = repositoryRoot()
const components = uiComponentNames()
const { tables, members, missing, outdated } = uiPropTables(components, readUIPropTranslations())
writeFileSync(join(root, uiPropsModulePath), uiPropsModule({ tables, members }))
console.log(`${uiPropsModulePath}: ${components.length} componentes`)
if (missing.length) console.warn(`Sin traducción en ${uiPropsTranslationsPath} (se muestra en el idioma del paquete): ${missing.join(', ')}`)
if (outdated.length) console.warn(`Traducción desactualizada en ${uiPropsTranslationsPath} (el JSDoc cambió): ${outdated.join(', ')}`)
