# Repository Guidelines

Meeko es un monorepo de Bun con el framework, `create-meeko` y sus webs. Los paquetes opcionales (`@meekojs/ui`, `editor`, `i18n`, `icon` y `ai`) tienen su propio repositorio. Aquí está lo que aplica siempre; cada carpeta de `packages/` y `apps/` tiene su propio `AGENTS.md`, y los temas transversales están en `docs/`.

## Antes de editar

1. Lee el `AGENTS.md` de cada paquete o app que vayas a tocar. Si tu herramienta no lo carga sola, ábrelo.
2. Lee el documento del tema cuando la tarea lo toque:

| Documento                                                    | Cuándo                                                                                  |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| [docs/architecture.md](docs/architecture.md)                 | Ubicar código, crear un paquete o cambiar dependencias entre piezas.                    |
| [docs/conventions.md](docs/conventions.md)                   | Añadir o actualizar una dependencia, generar estilos, usar portless o preparar una PR.  |
| [docs/testing.md](docs/testing.md)                           | Escribir o ejecutar pruebas.                                                            |
| [docs/security.md](docs/security.md)                         | Tocar autenticación, rutas, RPC, entradas externas, SQL, HTML o secretos.               |
| [docs/agent-skill.md](docs/agent-skill.md)                   | Cambiar `plugins/meeko`, la versión de UI, un diagnóstico `MEEK`, la CLI o una versión. |
| [docs/multi-agent.md](docs/multi-agent.md)                   | Coordinar agentes, crear worktrees o usar `hc`.                                         |
| [docs/issues-and-project.md](docs/issues-and-project.md)     | Trabajar con incidencias y el tablero.                                                  |
| [docs/releasing.md](docs/releasing.md)                       | Publicar una versión.                                                                   |
| [docs/technology-detection.md](docs/technology-detection.md) | Cambiar `poweredBy` o registrar Meeko en Wappalyzer, BuiltWith y similares.             |
| [docs/clarity-review.md](docs/clarity-review.md)             | Revisar Clarity o cambiar el agente que propone mejoras con sus datos.                  |

Si cambias algo que estos archivos describen, actualízalos en el mismo commit. Cada regla vive en un solo sitio: enlázala, no la copies.

## Mapa

- `packages/`: `meeko` (núcleo) y `create-meeko` (la orden `npm create meeko`) se publican en npm; `docs` y `docs-content` son privados.
- `@meekojs/ui`, `@meekojs/editor`, `@meekojs/i18n` y `@meekojs/icon` llegan de npm por el catálogo: su código se cambia en `meekojs/ui`, `meekojs/editor`, `meekojs/i18n` y `meekojs/icon` ([docs/architecture.md](docs/architecture.md#paquetes-opcionales-en-su-propio-repositorio)).
- `apps/`: `meeko`, `ui` e `i18n` son las webs públicas; `dashboard`, la administración.
- `docs/`: sólo documentos operativos. El texto de la documentación pública y el del skill viven en PostgreSQL.
- `assets/brand/`, `scripts/`, `deploy/`, `plugins/meeko/`: marca, automatización, despliegue y plugin para agentes.

## Comandos

Requiere Bun 1.5.0 y Node.js 24+. En Windows usa PowerShell 7. Ejecuta desde la raíz.

- `bun install`: instala el workspace.
- `bun run build`: construye todo; `bun run build:packages` y `bun run build:apps` seleccionan.
- `bun run dev`: las cuatro apps en paralelo; `bun run dev:site`, `dev:ui`, `dev:i18n` y `dev:dashboard`, una sola.
- `bun run check`: tipos de los paquetes públicos. Para otro, `bun run --filter <paquete> check`. Usa `bun check` si Bun está instalado ([docs/conventions.md](docs/conventions.md#desarrollo-local)).
- `bun run test:changed`: sólo las pruebas asociadas a los archivos editados.
- `bun run lint` y `bun run format:check`: lint y formato.

## Reglas básicas

- TypeScript, identificadores en inglés y JSDoc público en español. Los imports relativos no llevan `.js`.
- No edites a mano `dist/` ni archivos generados: cambia su fuente y regenera.
- Las dependencias externas van siempre por el catálogo del `package.json` raíz (`"catalog:"`), nunca con una versión literal.
- Ejecuta sólo las pruebas de lo que editaste. No lances la suite completa de un paquete, `bun run test`, `bun run verify`, `bun run e2e` ni `bun run ci:local` salvo que se pida; si algo que no probaste puede verse afectado, dilo.
- Al subir `@meekojs/ui` o `@meekojs/editor` en el catálogo o cambiar las entradas públicas del núcleo ejecuta `bun run skill:catalog`; tras eso, un diagnóstico o una versión, `bun run skill:check`.

## Git y recursos seguros

Los hooks de `.claude/settings.json` (`.claude/hooks/`) aplican parte de estas reglas en Claude Code; Codex debe cumplirlas por su cuenta.

- No uses `--ignored`, `-x` ni `-X` con `git status`, `ls-files` o `clean` en la raíz ni sobre carpetas con `node_modules`: recorren los enlaces de `node_modules` durante minutos. Usa `git check-ignore -v <ruta>` o limita la orden a un subdirectorio.
- En lecturas automáticas usa `git --no-optional-locks ...`. No interrumpas un git que escribe (`add`, `commit`, `checkout`, `stash`, `worktree` o `status` sin `--no-optional-locks`).
- Si aparece `.git/index.lock`, no lo borres: avisa al coordinador, que comprueba que no queda ningún `git.exe` escritor vivo antes de quitarlo.
- No cambies el cwd ni ejecutes herramientas que escanean el disco (Tailwind/oxide, Vite, `find`, git con `--ignored`) fuera de la raíz del proyecto o de un directorio temporal propio: un `process.chdir('D:/')` hizo que el escáner nativo de Tailwind recorriera todo el disco y llegara a 97 GB.
- Todo proceso `node` de pruebas, build o servidor lleva un timeout y `NODE_OPTIONS=--max-old-space-size=8192`, salvo que el script ya lo fije. Ese límite solo cubre el heap de V8, no la memoria nativa; el hook `memory-guard` bloquea órdenes nuevas de Node si la memoria comprometida libre baja del 10 % y lista los procesos que más ocupan.
- Cierra los servidores de desarrollo al terminar y no dejes procesos huérfanos. El coordinador no tiene más de tres agentes ejecutando suites pesadas o e2e a la vez.

## Incidencias y backlog

Los errores, las mejoras y las propuestas viven en GitHub Issues, cada uno en el repositorio donde se corrige (uno de `@meekojs/ui`, en `meekojs/ui`; los del núcleo y las webs, aquí), y se planifican todos en el GitHub Project «MeekoJS» de la organización; el plan con fechas sigue en `docs/roadmap.md`. No hay ningún archivo de ideas en el repositorio: no crees uno. El procedimiento completo y las órdenes están en el skill `meeko-feedback`, en `.claude/skills/` (`mf` abajo es su CLI, `scripts/meeko-feedback.ts`); `docs/issues-and-project.md` describe el tablero.

- Lo que detectes al trabajar aquí o en un proyecto que usa Meeko se reporta con `mf report`, que busca duplicados antes de crear. Nunca con un commit. Las vulnerabilidades van por el informe privado (`SECURITY.md`).
- Antes de empezar una tarea del backlog: localiza su incidencia (`mf search`, `mf status <n>`) y resérvala con `mf claim <n> --branch <rama>`. Si la orden sale con código 5, otro agente la tiene: elige otra tarea. El estado «In Progress» informa, pero la reserva es el comentario de `claim`: gana el más antiguo que siga vigente. Libérala con `mf unclaim <n>` si la dejas.
- Nombra la rama `tipo/<n>-descripcion` y enlaza el trabajo: `Refs #<n>` en los commits y `Closes #<n>` en la PR, para que la fusión cierre la incidencia. Un error corregido lleva su prueba de regresión.
- Los estados reflejan hechos, no intenciones: «In Progress» al reservar, «In Review» con la PR abierta y las pruebas afectadas en verde, «Done» cuando la PR está fusionada en `main` (lo pone el tablero al cerrarse la incidencia). «Released» sólo lo pone `mf release <versión>` después de publicar: comprueba que la versión existe en npm y que contiene el commit de la fusión, y anota «Released Version». Fusionado no es publicado.
- Fija «Target Version» al planificar una incidencia para una versión; `docs/releasing.md` indica cuándo ejecutar `mf release`.

## Commits y pull requests

El historial usa prefijos como `feat(scope):`, `fix:` y `chore(release):`; `CONTRIBUTING.md` pide descripciones concretas en español e imperativo.

Cada tarea termina en una PR lista para fusionar. Haz todos sus pasos seguidos, sin pedir permiso para el commit, la subida, la PR ni el paso siguiente, y avisa una sola vez, al final.

- Una rama y una PR por tarea, con commits enfocados y sólo con sus archivos. Sube con las pruebas afectadas en verde: la CI pasa el resto, y cada subida la lanza entera, así que agrupa los cambios.
- La PR explica el problema, el resultado, las decisiones tomadas, las pruebas y lo que no se pudo comprobar, con `Closes #<n>` y capturas si el cambio es visual.
- Está lista sin conflictos con `main` y con todos los checks en verde. Si `main` avanza, intégralo con un merge; no reescribas una rama ya subida. Si un check falla, corrige la causa; no lo relances a ciegas, no lo desactives ni debilites una prueba. Si el fallo es ajeno, arréglalo en su propia PR.
- Al abrir una PR desde la cuenta de Diego, activa su fusión automática con `gh pr merge <n> --auto --merge`: GitHub la fusiona cuando pasan los checks obligatorios, y eso despliega las webs. Si sus checks ya están en verde, la orden la fusiona en el acto: úsala sólo con la tarea terminada. No la actives en un borrador, en una PR de otra persona ni si Diego pide revisarla antes, y nunca te saltes los checks con `--admin`.
- No crees etiquetas de versión ni apruebes la publicación en npm sin su autorización.

Mantén cada cambio enfocado. Conserva cambios ajenos y excluye secretos, cachés y artefactos locales.
