// Writes the props tables of the components of @meekojs/ui that the site generates (see src/content/ui-props.ts).
// A missing or outdated English description is a warning here, so that dev and build go on, and an error in
// tests/ui-props.test.ts.
//
//   pnpm -F meeko-docs-content ui-props
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { UIPropTranslations } from '../src/content/ui-props'

import { repositoryRoot } from '../src/content/repository'
import { documentedComponents, uiPropsModule, uiPropsModulePath, uiPropsTranslationsPath, uiPropTables } from '../src/content/ui-props'

const root = repositoryRoot()
const translations = JSON.parse(readFileSync(join(root, uiPropsTranslationsPath), 'utf8')) as UIPropTranslations
const { tables, missing, outdated } = await uiPropTables(documentedComponents, translations)
writeFileSync(join(root, uiPropsModulePath), uiPropsModule(tables))
console.log(`${uiPropsModulePath}: ${documentedComponents.join(', ')}`)
if (missing.length) console.warn(`Sin traducción en ${uiPropsTranslationsPath} (se muestra en español): ${missing.join(', ')}`)
if (outdated.length) console.warn(`Traducción desactualizada en ${uiPropsTranslationsPath} (el JSDoc cambió): ${outdated.join(', ')}`)
