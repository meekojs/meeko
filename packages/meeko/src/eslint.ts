/**
 * API de Meeko para `@meekojs/eslint-plugin`: el análisis de componentes `.meeko` que usan su parser y sus
 * reglas. Nunca ejecuta configuración del proyecto.
 */
export { attributeValueStart, decodeTemplateText, isCustomElementTag, isSelfClosableElement, locate, MeekoCompileError, parseSfc, parseTemplate, scanInterpolations } from './parse'
export type { CompileDiagnostic, InterpolationScan, InterpolationSegment, SfcDocument, SfcSection, SourceLocation, TemplateAttribute, TemplateNode } from './parse'
