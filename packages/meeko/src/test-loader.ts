/**
 * Cargador de módulos para ejecutar con `node:test` o con Bun el código de un proyecto Meeko:
 * `node --import @meekojs/meeko/test-loader --test tests/*.test.ts`, o como `preload` en
 * `bunfig.toml`. Resuelve los imports sin
 * extensión (`./brain`), los de directorio (`./brain` hacia `./brain/index.ts`) y los alias del
 * proyecto (`#shared/*`, `#server/*`, `~/`, `@/` y los de `meeko.config.ts`), que Node no entiende.
 * Desde `2.11`, los módulos TypeScript de `app/`, `server/` y `shared/` tienen también los
 * autoimports que les da la aplicación en el servidor; los archivos de prueba no, y un componente
 * `.meeko` tampoco. `api`, `rpc`, `socket` y los de los módulos necesitan los archivos de `.meeko/`,
 * que escriben `meeko dev`, `meeko check` y `meeko build`.
 *
 * No transpila: el TypeScript lo ejecuta el soporte de tipos de Node, `tsx` o Bun.
 *
 * En Bun se registra como plugin: el `preload` de la raíz de `bunfig.toml` vale para los scripts y
 * el de `[test]`, para `bun test`.
 *
 * @since 2.0.0
 * @example
 * ```sh
 * node --import @meekojs/meeko/test-loader --test "tests/*.test.ts"
 * ```
 * @example
 * ```toml
 * # bunfig.toml
 * preload = ["@meekojs/meeko/test-loader"]
 *
 * [test]
 * preload = ["@meekojs/meeko/test-loader"]
 * ```
 */
import { register } from 'node:module'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'

// Bun accepts `register` and ignores it: there the same work is a plugin of its runtime.
if (process.versions['bun']) await import('./test-loader/bun')
// The hooks sit next to this file with its extension: `.ts` from the sources, `.js` from the package.
else register(`./test-loader/hooks${extname(fileURLToPath(import.meta.url))}`, import.meta.url)
