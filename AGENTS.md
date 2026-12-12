# Repository Guidelines

## Estructura del proyecto

Meeko es un monorepo pnpm. Instala dependencias desde la raíz y conserva el único `pnpm-lock.yaml`.

- `packages/meeko/src/`: compilador, runtime SSR/hidratación, framework, CLI y servidor de lenguaje; pruebas en `packages/meeko/tests/`.
- `packages/ui/src/app/`: componentes `.meeko`, cada uno en su carpeta con su `theme.ts` y `types.ts`, y estilos CSS; `packages/i18n/`: internacionalización.
- Las herramientas viven en repositorios propios, fuera de este monorepo: `meekojs/eslint-plugin` (`@meekojs/eslint-plugin`), `meekojs/prettier-plugin` (`@meekojs/prettier-plugin`), `meekojs/vscode` (extensión de VS Code) y `meekojs/devtools` (extensión de Chrome). El núcleo les ofrece las subrutas `@meekojs/meeko/eslint`, `/prettier`, `/vscode` y `/devtools`. Este monorepo usa para su propio lint y formato las versiones publicadas de `@meekojs/eslint-plugin` y `@meekojs/prettier-plugin` (`catalog:`).
- `apps/meeko/`, `apps/ui/`, `apps/i18n/`: webs públicas del framework, UI e i18n; `packages/docs/` es su base documental privada compartida para UI e i18n.
- `packages/docs-content/`: las guías, la referencia, sus traducciones y los archivos del skill de agentes viven en PostgreSQL (migraciones, render, agente de mantenimiento); ya no hay `docs/**` con ese texto. `docs/`: sólo documentos operativos (publicación, deploy, rendimiento de CI, paquetes). `assets/brand/`, `scripts/`: recursos de marca y automatización.

## Dependencias

Prioriza siempre el catálogo de pnpm. Cada dependencia externa se declara como `"catalog:"` en su `package.json` y su versión vive una sola vez en `catalog` de `pnpm-workspace.yaml`. `catalogMode: strict` hace que `pnpm add` rechace versiones ajenas al catálogo y `catalogPrune` elimina las entradas sin uso.

- Para añadir o actualizar, cambia la versión en el catálogo, usa `"catalog:"` en cada consumidor y ejecuta `pnpm install`. Nunca escribas una versión literal en un `package.json`.
- Excepciones: paquetes internos con `workspace:*`; `peerDependencies` con rangos explícitos, porque son el contrato con los consumidores; y variantes deliberadas en catálogos con nombre, como `catalog:typescript6` (API de TypeScript 6 para ESLint y Prettier).
- `@types/node` sigue el mínimo de `engines.node`; no lo subas de versión mayor por `pnpm outdated`.
- En dependencias publicadas usa rangos (`^x.y.z`) salvo que la versión exacta sea necesaria: `pnpm pack` sustituye `catalog:` por ese valor en el paquete publicado.

## Comandos de desarrollo y validación

Requiere Node.js 24+ y pnpm 12.14.0. En Windows usa PowerShell 7.

- `pnpm install`: instala el workspace.
- `pnpm build`: construye el workspace. `pnpm build:packages` y `pnpm build:apps` seleccionan paquetes o apps.
- `pnpm dev`: inicia en paralelo los sitios del framework (4173), UI (4174), i18n (4175) y dashboard (4310) con Turbo; `pnpm dev:site`, `pnpm dev:ui`, `pnpm dev:i18n` y `pnpm dev:dashboard` inician cada uno por separado.
- Con el proxy de portless en marcha (`pnpm exec portless proxy start`), `pnpm dev` y `dev:site`, `dev:ui`, `dev:i18n` y `dev:dashboard` responden también por nombre (`https://ui.meeko.localhost`): cada app lo declara con `dev.portless` en su `meeko.config.ts`, así que no hace falta envolver el script ni mantener una lista de nombres. `PORTLESS=0` lo desactiva.
- `pnpm styles` escribe `.meeko/styles/main.css` de cada app sin arrancar el servidor, con el mismo contenido que `meeko dev`; `pnpm -F <app> exec meeko styles .` lo hace para una sola. Necesita los paquetes construidos. Ejecútalo antes de `prettier --check` en una copia limpia o en CI para que `meekoSortClasses: "stylesheet"` ordene como en local. `meeko check` también la escribe. La raíz no declara `@meekojs/meeko` a propósito: Turborepo metería el núcleo en la clave global y cualquier cambio suyo invalidaría la caché de todas las tareas.
- `pnpm dev:i18n`: inicia la web de i18n; `pnpm build --filter=meeko-i18n-site` genera su build Node.
- `pnpm check`: comprueba tipos de los cinco paquetes principales.
- `pnpm test`: ejecuta las pruebas del núcleo; `pnpm verify`: amplía la validación con ejemplos, compilación y DevTools.
- `pnpm test:changed`: ejecuta sólo las pruebas asociadas a los archivos editados (`--base <ref>` para una rama, `--list` para ver el plan, `--no-build`, `--timeout <s>`, `--max-transitive <n>`); nunca lanza `*.e2e.*` ni la suite completa.
- `pnpm lint` y `pnpm format:check`: revisan lint y formato.
- `pnpm ci:local`: ejecuta en local los jobs de `.github/workflows/ci.yml` y los gates de publicación (`--only package-gates`) sin detenerse en el primer fallo y resume al final los fallidos y los omitidos por falta de una herramienta (`pwsh`, `bun`, `deno`, Redis). Ejecútalo sólo cuando se pida, normalmente antes de una PR; `--only checks,core-tests`, `--skip performance`, `--no-build` y `--list` lo acotan.
- `pnpm package:smoke` y `pnpm package:workspace-smoke` son scripts de Node y no necesitan `pwsh`; los `.ps1` homónimos son envoltorios por compatibilidad.
- `pnpm -F <paquete> test`: ejecuta las pruebas del paquete seleccionado.

## Estilo y nombres

Usa TypeScript, identificadores en inglés y JSDoc público en español. Prettier configura tabuladores, comillas simples, ausencia de punto y coma y un atributo por línea en plantillas. Respeta las excepciones locales.

La configuración raíz usa `defineEslint`, Perfectionist y unused-imports. Los imports relativos del código TypeScript fuente no llevan `.js`; el build añade las extensiones ESM. Edita componentes `.meeko` originales y regenera los artefactos necesarios. No edites `dist/` manualmente ni apliques autofix global sobre cambios ajenos.

## Pruebas

Predomina `node:test`, con `tsx` para TypeScript; las reglas ESLint también usan RuleTester. Nombra pruebas unitarias `*.test.ts` o `*.test.mjs`; los escenarios de navegador usan `*.e2e.ts`.

Añade regresiones de comportamiento. Para cambios del compilador, cubre SSR, hidratación, actualizaciones y liberación de recursos cuando corresponda. No hay un umbral numérico de cobertura configurado.

Ejecuta sólo las pruebas de lo que editaste: los archivos de prueba que tocaste o añadiste y los que cubren directamente el código modificado. `pnpm test:changed` las elige y las ejecuta; a mano, `node --import tsx --test tests/<archivo>.test.ts`. No ejecutes la suite completa de un paquete, `pnpm test`, `pnpm verify`, `pnpm e2e` ni `pnpm ci:local` salvo que se pida explícitamente; si un cambio puede afectar a algo que no probaste, dilo en el resumen en vez de ejecutarlo todo.

## Skill para agentes

`plugins/meeko/skills/meeko/` es el skill que enseña Meeko a los agentes de los proyectos que lo usan: si se queda atrás, escriben componentes a mano, añaden dependencias externas o inventan una API. Va en inglés.

- Los archivos escritos a mano (`SKILL.md` y `references/*.md`) viven en la base de documentación (documentos de tipo `skill`) y los mantienen el agente de documentación o una persona desde el dashboard. Los archivos de la carpeta son una exportación: no los edites a mano. El primer release los siembra en la base desde el repositorio (`docs:seed-skill`) y nunca los actualiza después.
- `pnpm skill:build` (necesita `DATABASE_URL`) exporta la base a la carpeta antes de un release; `pnpm skill:build --check` dice si la copia del repositorio está desactualizada, y `--out <carpeta>` cambia el destino. Nunca borra archivos ni toca `references/ui-components.md`.
- Un cambio de API pública, de sintaxis, de CLI o de diagnósticos ya no tiene que actualizar el skill en el mismo commit: el agente lo propone después de integrar el cambio (los diagnósticos y los comandos de la CLI son parte de los hechos del código que le avisan).
- `references/ui-components.md` se genera: no lo edites. Al añadir, quitar o cambiar las props, snippets, eventos o modelos de un componente de `@meekojs/ui`, ejecuta `pnpm skill:catalog`; un componente nuevo necesita además su grupo y su resumen de una línea en `packages/docs-content/src/content/ui-catalog.json`.
- `pnpm skill:check` (incluido en `pnpm verify`) no usa la base: comprueba los archivos del repositorio y falla si el catálogo no está regenerado, si la versión de `plugins/meeko/.claude-plugin/plugin.json` o la que declaran las referencias no es la del núcleo, o si un código `MEEK` del código fuente no aparece en el skill. Ejecútalo tras tocar `packages/ui`, los diagnósticos o una versión; si falla por una versión o un código, exporta primero con `pnpm skill:build` por si el agente ya lo corrigió en la base.
- Para mantener al día una copia instalada fuera del repositorio (por ejemplo, la de Windows desde WSL): `git config --add meeko.skillDir <carpeta>/meeko` y `sh scripts/hooks/sync-skill.sh --install`, que la copia tras cada commit o fusión en `main`; `pnpm skill:sync` la copia en el momento. La configuración es local y no se versiona.

## Trabajo con varios agentes

Claude Code y Codex leen este archivo. Una sola sesión coordina: reparte tareas, integra, revisa el diff final y resuelve conflictos. Los agentes trabajadores no hacen commit ni push y no lanzan otros agentes salvo que la tarea lo indique.

- En Claude Code, delega con subagentes como indica `CLAUDE.md` (modelo y esfuerzo explícitos, `isolation: worktree`). Para Codex, o para combinar agentes de ambos, lanza trabajadores con `hc` (herdr) en segundo plano: `hc run --bg --name <tarea> --cwd <worktree> <plantilla> "<tarea>"`. Espera con `hc wait --children all`, nunca con `sleep`; lee resultados con `hc read <tarea>` y, al aceptarlos, cierra con `hc kill` y `hc rm`.
- Elige la plantilla por complejidad: `*-quick` para cambios acotados y mecánicos; `*-impl` para features y bugs normales; `claude-impl` para compilador, runtime, hidratación o cambios entre paquetes; `*-review` para revisión independiente de sólo lectura. Revisa con el agente contrario al que implementó. Codex se lanza siempre con `--no-daemon` y su sandbox no puede usar `hc send`: recoge su informe con `hc read` cuando `hc wait` indique `done`.
- Usa un worktree por tarea, siempre bajo `.claude/worktrees/<tarea>`. Claude los crea solo (`claude -w <tarea>` o subagentes con `isolation: worktree`); para Codex u otros, `git worktree add .claude/worktrees/<tarea> --no-track -b <rama> origin/main` y `node scripts/setup-worktree.mjs` dentro. Un worktree creado por un subagente puede partir de un commit anterior al de la rama de trabajo: indícale el commit base y que haga `git reset --hard <commit>` antes de empezar. Nunca asignes los mismos archivos a dos agentes y elimina el worktree con `git worktree remove` al integrar.
- `scripts/setup-worktree.mjs` (`pnpm worktree:setup`) copia del checkout principal los archivos de `.worktreeinclude` que falten (los `.env` de las apps, sin sobrescribir) e instala las dependencias. Las sesiones de Claude Code lo ejecutan solas al empezar (hook `SessionStart`); un subagente con `isolation: worktree` debe ejecutarlo si le falta `node_modules`. No compila: `pnpm build:packages` reutiliza la caché de Turbo del checkout principal.
- En un worktree no uses Serena: está ligada al checkout principal y editaría `main`. Las plantillas de `hc` ya la desactivan.
- Hoy no hay especialistas definidos. Si se añaden, viven en `.codex/agents/*.toml`, que es la fuente única: `pnpm agents:sync` genera `.claude/agents/*.md` y `pnpm agents:check` (incluido en `pnpm verify`) detecta desajustes; no edites los archivos generados.

### Git y recursos seguros

Los hooks de `.claude/settings.json` (`.claude/hooks/`) aplican parte de estas reglas en Claude Code; Codex debe cumplirlas por su cuenta.

- No uses `--ignored`, `-x` ni `-X` con `git status`, `ls-files` o `clean` en la raíz ni sobre carpetas con `node_modules`: recorren los enlaces de pnpm durante minutos. Usa `git check-ignore -v <ruta>` o limita la orden a un subdirectorio.
- En lecturas automáticas usa `git --no-optional-locks ...`. No interrumpas un git que escribe (`add`, `commit`, `checkout`, `stash`, `worktree` o `status` sin `--no-optional-locks`).
- Si aparece `.git/index.lock`, no lo borres: avisa al coordinador, que comprueba que no queda ningún `git.exe` escritor vivo antes de quitarlo.
- No cambies el cwd ni ejecutes herramientas que escanean el disco (Tailwind/oxide, Vite, `find`, git con `--ignored`) fuera de la raíz del proyecto o de un directorio temporal propio: un `process.chdir('D:/')` hizo que el escáner nativo de Tailwind recorriera todo el disco y llegara a 97 GB.
- Todo proceso `node` de pruebas, build o servidor lleva un timeout y `NODE_OPTIONS=--max-old-space-size=8192`, salvo que el script ya lo fije. Ese límite solo cubre el heap de V8, no la memoria nativa; el hook `memory-guard` bloquea órdenes nuevas de Node si la memoria comprometida libre baja del 10 % y lista los procesos que más ocupan.
- Cierra los servidores de desarrollo al terminar y no dejes procesos huérfanos. El coordinador no tiene más de tres agentes ejecutando suites pesadas o e2e a la vez.

## Incidencias y backlog

Los errores, las mejoras y las propuestas viven en [GitHub Issues](https://github.com/meekojs/meeko/issues) y se planifican en el GitHub Project «MeekoJS» de la organización; el plan con fechas sigue en `docs/roadmap.md`. No hay ningún archivo de ideas en el repositorio: no crees uno. El procedimiento completo y las órdenes están en el skill global `meeko-feedback` (`mf` abajo es su CLI, `scripts/meeko-feedback.mjs`); `docs/issues-and-project.md` describe el tablero.

- Lo que detectes al trabajar aquí o en un proyecto que usa Meeko se reporta con `mf report`, que busca duplicados antes de crear. Nunca con un commit. Las vulnerabilidades van por el informe privado (`SECURITY.md`).
- Antes de empezar una tarea del backlog: localiza su incidencia (`mf search`, `mf status <n>`) y resérvala con `mf claim <n> --branch <rama>`. Si la orden sale con código 5, otro agente la tiene: elige otra tarea. El estado «In Progress» informa, pero la reserva es el comentario de `claim`: gana el más antiguo que siga vigente. Libérala con `mf unclaim <n>` si la dejas.
- Nombra la rama `tipo/<n>-descripcion` y enlaza el trabajo: `Refs #<n>` en los commits y `Closes #<n>` en la PR, para que la fusión cierre la incidencia. Un error corregido lleva su prueba de regresión.
- Los estados reflejan hechos, no intenciones: «In Progress» al reservar, «In Review» con la PR abierta y las pruebas afectadas en verde, «Done» cuando la PR está fusionada en `main` (lo pone el tablero al cerrarse la incidencia). «Released» sólo lo pone `mf release <versión>` después de publicar: comprueba que la versión existe en npm y que contiene el commit de la fusión, y anota «Released Version». Fusionado no es publicado.
- Fija «Target Version» al planificar una incidencia para una versión; `docs/releasing.md` indica cuándo ejecutar `mf release`.

## Commits y pull requests

El historial usa prefijos como `feat(scope):`, `fix:` y `chore(release):`; `CONTRIBUTING.md` pide descripciones concretas en español e imperativo.

Trabaja en local. No hagas `git push`, no abras ni actualices una PR y no lances CI hasta que se pida explícitamente; una petición anterior no autoriza las siguientes. No propongas abrir una PR al terminar cada tarea.

Haz un commit al terminar cada tarea, en cuanto sus pruebas afectadas pasen, sin esperar a que se pida: un commit por tarea, sólo con los archivos de esa tarea.

Mantén cada cambio enfocado. Cuando se pida una PR, explica problema, comportamiento resultante, pruebas ejecutadas e incidencias relacionadas. Añade capturas para cambios visuales. Conserva cambios ajenos y excluye secretos, cachés y artefactos locales.
