/**
 * Lo único del formateador que depende del paquete que lo publica.
 *
 * Esta carpeta es la fuente única del formateador de Prettier para `.meeko`: la usan
 * `@meekojs/meeko/prettier` y el servidor de lenguaje (`editor.ts`). `@meekojs/prettier-plugin` (repositorio
 * `meekojs/prettier-plugin`) reexporta `@meekojs/meeko/prettier`.
 */
export { compile } from '../../compiler'
export { scanInterpolations } from '../../compiler/parser/interpolation'
export { locate, maskComponentTags, MeekoCompileError, parseSfc } from '../../compiler/parser/sfc'
export type { SfcSection } from '../../compiler/parser/sfc'
export { isCustomElementTag } from '../../compiler/parser/template'
export { isBlockElement } from '../../compiler/transforms/whitespace'

/** Marca del printer `estree` de Meeko, para no delegar en sí mismo ni en otra copia de Meeko cargada. */
export const ownPrinterMarker = Symbol.for('meeko.prettier.estree')

/** Marcas de otros printers de Meeko en los que tampoco delega: ninguna en el núcleo. */
export const foreignPrinterMarkers: readonly symbol[] = []
