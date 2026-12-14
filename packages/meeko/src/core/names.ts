/**
 * Macros del compilador: llamadas que el compilador reemplaza en el `<script>` de un componente y
 * que no se importan. Es la única fuente de estos nombres para el compilador, el servidor de lenguaje
 * y `@meekojs/meeko/eslint`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { compilerMacros } from "@meekojs/meeko/eslint";
 *
 * compilerMacros.includes("defineProps"); // true
 * ```
 */
export const compilerMacros = ['defineProps', 'defineEmits', 'defineModel', 'defineSnippets', 'defineLayout', 'useElementRef', 'defineExpose'] as const

/**
 * Componentes globales de Meeko: etiquetas de la plantilla que no se importan. Es la única fuente de
 * estos nombres para el compilador y `@meekojs/meeko/eslint`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { builtinComponents } from "@meekojs/meeko/eslint";
 *
 * builtinComponents.includes("MeekoLink"); // true
 * ```
 */
export const builtinComponents = ['MeekoLink', 'MeekoOutlet', 'MeekoAwait', 'MeekoBoundary', 'MeekoTeleport'] as const

/** Nombre de una macro del compilador. */
export type CompilerMacro = (typeof compilerMacros)[number]
