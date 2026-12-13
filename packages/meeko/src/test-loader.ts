/**
 * Resolvedor de módulos para ejecutar con `node:test` el código de un proyecto Meeko:
 * `node --import @meekojs/meeko/test-loader --test tests/*.test.ts`. Resuelve los imports sin
 * extensión (`./brain`), los de directorio (`./brain` hacia `./brain/index.ts`) y los alias del
 * proyecto (`#shared/*`, `#server/*`, `~/`, `@/` y los de `meeko.config.ts`), que Node no entiende.
 * No transpila: el TypeScript lo ejecuta el soporte de tipos de Node o `tsx`.
 *
 * @since 2.0.0
 * @example
 * ```sh
 * node --import @meekojs/meeko/test-loader --test "tests/*.test.ts"
 * ```
 */
import { register } from 'node:module'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'

// The hooks sit next to this file with its extension: `.ts` from the sources, `.js` from the package.
register(`./test-loader/hooks${extname(fileURLToPath(import.meta.url))}`, import.meta.url)
