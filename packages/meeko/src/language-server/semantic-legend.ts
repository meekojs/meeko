/**
 * Leyenda de los tokens semánticos del servidor de lenguaje, sin sus dependencias: la usan el servidor
 * y la extensión de VS Code (`@meekojs/meeko/vscode`), que declara los mismos tipos y modificadores.
 */
import type { SemanticTokensLegend } from 'vscode-languageserver/node'

export const semanticTypes = ['class', 'enum', 'interface', 'namespace', 'typeParameter', 'type', 'parameter', 'variable', 'enumMember', 'property', 'function', 'method']
/**
 * The first five modifiers are TypeScript's, in its bit order. `modification` (LSP) marks a write of
 * `.value` or a call that reloads a resource; `signal`, `computed` and `resource` mark a reactive
 * declaration and its uses; `reactive` marks the tokens of a template expression that reads one.
 */
export const semanticModifiers = ['declaration', 'static', 'async', 'readonly', 'defaultLibrary', 'modification', 'signal', 'computed', 'resource', 'reactive']

/** Leyenda de tokens semánticos que anuncia el servidor. */
export const semanticTokensLegend: SemanticTokensLegend = { tokenTypes: semanticTypes, tokenModifiers: semanticModifiers }
