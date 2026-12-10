/**
 * API de Meeko para la extensión de VS Code: las regiones de un componente que decide qué fragmentos
 * ofrecer, la parte del servidor de lenguaje que la extensión refleja y el puente con el servidor de
 * desarrollo. El servidor de lenguaje es el bin `meeko-language-server` de este paquete.
 */
export { endsInLiteralOrComment, scanInterpolations } from './compiler/parser/interpolation'
export { sectionAt, tagAt } from './language-server/regions'
export type { SectionAt, TagContext } from './language-server/regions'
export { semanticTokensLegend } from './language-server/semantic-legend'
export { classProviderActive } from './language-server/class-provider'
export type { ClassSettings } from './language-server/class-provider'
export { editorBridgeFile, startEditorBridge } from './framework/editor-bridge'
export type { EditorBridge, EditorBridgeHotChannel, EditorBridgeHotClient, EditorBridgeOptions } from './framework/editor-bridge'
export type { DevelopmentServerRecord, EditorBridgeDescriptor, EditorBridgeEvent, EditorCommandResult, EditorLiveAlias, EditorLiveSignal } from './shared/devtools-bridge-protocol'
