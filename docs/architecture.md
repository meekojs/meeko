# Arquitectura del monorepo

Mapa de paquetes y apps, y de qué puede depender cada uno. El detalle de cada pieza está en su `AGENTS.md` y en su `README.md`; el contrato público de los paquetes, en [packages.md](packages.md).

## Paquetes

| Carpeta                 | Nombre               | npm     | Qué es                                                                                                                   |
| ----------------------- | -------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------ |
| `packages/meeko`        | `@meekojs/meeko`     | Público | Compilador, runtime SSR e hidratación, framework, CLI y servidor de lenguaje.                                            |
| `packages/ui`           | `@meekojs/ui`        | Público | Componentes `.meeko`, temas y tokens. Única fuente de diseño.                                                            |
| `packages/i18n`         | `@meekojs/i18n`      | Público | Catálogos tipados, runtime y módulo de traducción.                                                                       |
| `packages/icon`         | `@meekojs/icon`      | Público | Iconos de Iconify y SVG propios, resueltos al compilar.                                                                  |
| `packages/create-meeko` | `create-meeko`       | Público | `npm create meeko`: incrusta la plantilla de `meeko init-framework`, sin dependencias en ejecución.                      |
| `packages/ai`           | `@meekojs/ai`        | Privado | Chat con Claude: cliente de servidor y `useChat`. En desarrollo (0.x).                                                   |
| `packages/utils`        | `@meekojs/utils`     | Privado | Utilidades genéricas; sólo `./server` depende del núcleo. Se consume como TypeScript, sin build.                         |
| `packages/docs`         | `meeko-docs`         | Privado | Shell y componentes `Docs*` compartidos por las webs.                                                                    |
| `packages/docs-content` | `meeko-docs-content` | Privado | Datos y render de la documentación: migraciones de PostgreSQL, snapshots, moderación, métricas, agente de mantenimiento. |

## Apps

| Carpeta          | Filtro de pnpm    | Puerto | Qué es                                                       |
| ---------------- | ----------------- | ------ | ------------------------------------------------------------ |
| `apps/meeko`     | `meeko-site`      | 4173   | Web y documentación del framework. Sirve el snapshot activo. |
| `apps/ui`        | `meeko-ui-site`   | 4174   | Documentación de `@meekojs/ui`.                              |
| `apps/i18n`      | `meeko-i18n-site` | 4175   | Documentación de `@meekojs/i18n`.                            |
| `apps/dashboard` | `meeko-dashboard` | 4310   | Administración privada de la documentación y de los errores. |

## Dependencias entre piezas

- Los paquetes opcionales dependen del núcleo. El núcleo no depende en ejecución de ninguno de ellos.
- `create-meeko` no depende del núcleo en ejecución: su build empaqueta `packages/meeko/src/framework/init.ts` y `deploy-docker.ts`, así que esos módulos sólo pueden importar `node:*` y módulos del núcleo que se puedan empaquetar.
- Dentro del núcleo, las capas de `packages/meeko/src` sólo importan hacia abajo: véase [packages/meeko/AGENTS.md](../packages/meeko/AGENTS.md).
- Las apps no definen diseño: si falta un color, un tamaño o un componente, se añade a `packages/ui`.
- Un texto de la documentación del framework se cambia en la base de datos, no en el repositorio. Las guías, la referencia, sus traducciones y los archivos del skill viven en PostgreSQL; `docs/` sólo guarda documentos operativos.

## Herramientas fuera del monorepo

`meekojs/eslint-plugin`, `meekojs/prettier-plugin`, `meekojs/vscode` y `meekojs/devtools` son repositorios propios. El núcleo les ofrece las subrutas `@meekojs/meeko/eslint`, `/prettier`, `/vscode` y `/devtools`, y a la extensión de VS Code además `/grammar` (la gramática TextMate de `.meeko`, de la que también lee `packages/docs-content`) y `/package.json` (la versión del núcleo). Este monorepo usa para su propio lint y formato las versiones publicadas de los dos plugins (`catalog:`).

## Otras carpetas

- `assets/brand/`: recursos de marca. `meeko-logo.svg` es la fuente de todos los logos: tras editarlo, `pnpm brand:assets` regenera los iconos PNG y las copias del paquete. `meeko-logo.png` es el dibujo original y nada lo usa.
- `scripts/`: automatización del monorepo.
- `deploy/`: despliegue de las webs ([deploy-meekojs.md](deploy-meekojs.md)).
- `plugins/meeko/`: plugin con el skill para agentes ([agent-skill.md](agent-skill.md)).
