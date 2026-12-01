// Writes the props tables of the components of @meekojs/ui that the site generates (see src/content/ui-props.ts).
//
//   pnpm -F meeko-docs-content ui-props
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { repositoryRoot } from '../src/content/repository'
import { documentedComponents, uiPropRows, uiPropsModule, uiPropsModulePath } from '../src/content/ui-props'

writeFileSync(join(repositoryRoot(), uiPropsModulePath), uiPropsModule(await uiPropRows(documentedComponents)))
console.log(`${uiPropsModulePath}: ${documentedComponents.join(', ')}`)
