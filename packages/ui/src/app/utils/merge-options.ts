/**
 * Los nombres del proyecto que el Tailwind Merge de UI registra junto a los suyos: sus tamaños de texto, interletrados,
 * pesos y radios, los de `ui.merge` más los que el módulo lee del `@theme` de la hoja de la aplicación. Vacíos en el
 * paquete: el módulo sustituye este archivo por los de `meeko.config.ts` al compilar la aplicación, en el
 * servidor y en el cliente. Es una constante del módulo y no una opción de un plugin porque cada receta compila su
 * fusión al importarse, antes de que se instale ningún plugin.
 *
 * @since 1.18.0
 */
export const projectTextSizes: readonly string[] = []

/** Los interletrados del proyecto (`--tracking-*`); véase {@link projectTextSizes}. @since 2.0.0 */
export const projectTrackings: readonly string[] = []

/** Los pesos de fuente del proyecto (`--font-weight-*`); véase {@link projectTextSizes}. @since 2.0.0 */
export const projectFontWeights: readonly string[] = []

/** Los radios del proyecto (`--radius-*`); véase {@link projectTextSizes}. @since 2.0.0 */
export const projectRadii: readonly string[] = []
