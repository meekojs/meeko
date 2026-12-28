# Arquitectura del monorepo

Mapa de paquetes y apps, y de qué puede depender cada uno. Los paquetes opcionales están en [otros repositorios](#paquetes-opcionales-en-su-propio-repositorio). El detalle de cada pieza está en su `AGENTS.md` y en su `README.md`; el contrato público de los paquetes, en [packages.md](packages.md).

## Paquetes

| Carpeta                 | Nombre               | npm     | Qué es                                                                                                                   |
| ----------------------- | -------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------ |
| `packages/meeko`        | `@meekojs/meeko`     | Público | Compilador, runtime SSR e hidratación, framework, CLI y servidor de lenguaje.                                            |
| `packages/create-meeko` | `create-meeko`       | Público | `npm create meeko`: incrusta la plantilla de `meeko init-framework`, sin dependencias en ejecución.                      |
| `packages/utils`        | `@meekojs/utils`     | Privado | Utilidades genéricas; sólo `./server` depende del núcleo. Se consume como TypeScript, sin build.                         |
| `packages/docs`         | `meeko-docs`         | Privado | Shell y componentes `Docs*` compartidos por las webs.                                                                    |
| `packages/docs-content` | `meeko-docs-content` | Privado | Datos y render de la documentación: migraciones de PostgreSQL, snapshots, moderación, métricas, agente de mantenimiento. |

## Apps

| Carpeta          | Filtro (`--filter`) | Puerto | Qué es                                                       |
| ---------------- | ------------------- | ------ | ------------------------------------------------------------ |
| `apps/meeko`     | `meeko-site`        | 4173   | Web y documentación del framework. Sirve el snapshot activo. |
| `apps/ui`        | `meeko-ui-site`     | 4174   | Documentación de `@meekojs/ui`.                              |
| `apps/i18n`      | `meeko-i18n-site`   | 4175   | Documentación de `@meekojs/i18n`.                            |
| `apps/dashboard` | `meeko-dashboard`   | 4310   | Administración privada de la documentación y de los errores. |

## Dependencias entre piezas

- Los paquetes opcionales dependen del núcleo (`peerDependencies`). El núcleo no depende en ejecución de ninguno de ellos.
- `create-meeko` no depende del núcleo en ejecución: su build empaqueta `packages/meeko/src/framework/init.ts`, con su plantilla (`starter.ts`), y `deploy-docker.ts`, así que esos módulos sólo pueden importar `node:*` y módulos del núcleo que se puedan empaquetar.
- Dentro del núcleo, las capas de `packages/meeko/src` sólo importan hacia abajo: véase [packages/meeko/AGENTS.md](../packages/meeko/AGENTS.md).
- Las apps no definen diseño: si falta un color, un tamaño o un componente, se añade a `@meekojs/ui`, en su repositorio.
- Un texto de la documentación del framework se cambia en la base de datos, no en el repositorio. Las guías, la referencia, sus traducciones y los archivos del skill viven en PostgreSQL; `docs/` sólo guarda documentos operativos.

## Paquetes opcionales en su propio repositorio

| Repositorio      | Paquete           | Qué es                                                                 | Quién lo usa aquí                                                                          |
| ---------------- | ----------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `meekojs/ui`     | `@meekojs/ui`     | Componentes `.meeko`, temas y tokens. Única fuente de diseño.          | Las cuatro apps, `packages/docs`, `packages/docs-content` y una prueba de `packages/utils` |
| `meekojs/editor` | `@meekojs/editor` | Editor de Markdown, sobre Crepe y CodeMirror.                          | `apps/ui`, `apps/dashboard` y `packages/docs-content`                                      |
| `meekojs/i18n`   | `@meekojs/i18n`   | Catálogos tipados, runtime y módulo de traducción.                     | Las cuatro apps y `packages/docs`                                                          |
| `meekojs/icon`   | `@meekojs/icon`   | Iconos de Iconify y SVG propios, resueltos al compilar.                | `apps/ui`                                                                                  |
| `meekojs/ai`     | `@meekojs/ai`     | Chat con Claude: cliente de servidor y `useChat`. En desarrollo (0.x). | Nadie                                                                                      |

Las webs los instalan de npm, con la versión del catálogo del `package.json` raíz, y su dependencia par `@meekojs/meeko` resuelve al núcleo del workspace: las webs prueban el núcleo de hoy con los paquetes publicados. De cada uno sólo puede haber una instancia, porque dos rompen el contexto y la hidratación:

- Bun crea una copia de un paquete por cada combinación distinta de sus dependencias pares, también las indirectas. Mientras UI 3 lleve Crepe como par opcional, eso incluye el `typescript` que pide `vue`: por eso `packages/docs` lo declara, aunque sólo lo use para comprobar sus tipos.
- `@meekojs/editor` pesa 100 MB instalado. Lo declaran `apps/ui` y `apps/dashboard`, y `packages/docs-content` en `devDependencies`, porque lee su `api.json`.
- `ls -d node_modules/.bun/@meekojs+ui@*` debe dar una sola carpeta tras cambiar una versión, en una instalación limpia: Bun no borra las copias que ya no usa.

`packages/docs-content` lee de los paquetes instalados las props, los tipos y el catálogo de `@meekojs/ui` y `@meekojs/editor`, en un solo módulo: `src/content/ui-package.ts`. Las traducciones de sus descripciones están en `apps/ui/translations/props`. Cómo se publica cada paquete y cómo llega aquí su versión nueva está en [releasing.md](releasing.md#núcleo-y-paquetes-opcionales).

Para construir un paquete con un módulo está `meeko build-module` (`packages/meeko/src/framework/build-module.ts`). Estos repositorios aún llevan sus propios scripts, que la orden sustituye cuando suban al núcleo que la trae.

## Herramientas fuera del monorepo

`meekojs/eslint-plugin`, `meekojs/prettier-plugin`, `meekojs/vscode` y `meekojs/devtools` son repositorios propios. El núcleo les ofrece las subrutas `@meekojs/meeko/eslint`, `/prettier`, `/vscode` y `/devtools`, y a la extensión de VS Code además `/grammar` (la gramática TextMate de `.meeko`, de la que también lee `packages/docs-content`) y `/package.json` (la versión del núcleo). Este monorepo usa para su propio lint y formato las versiones publicadas de los dos plugins (`catalog:`).

## Otras carpetas

- `assets/brand/`: recursos de marca. `meeko-logo.svg` es la fuente de todos los logos: tras editarlo, `bun run brand:assets` regenera los iconos PNG y las copias del paquete. `meeko-logo.png` es el dibujo original y nada lo usa.
- `scripts/`: automatización del monorepo.
- `deploy/`: despliegue de las webs ([deploy-meekojs.md](deploy-meekojs.md)).
- `plugins/meeko/`: plugin con el skill para agentes ([agent-skill.md](agent-skill.md)).
