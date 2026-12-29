# Incidencias y tablero

Los errores, las mejoras y las propuestas de Meeko se registran en GitHub Issues, cada uno en el repositorio donde se corrige, y se planifican todos en el GitHub Project [**MeekoJS**](https://github.com/orgs/meekojs/projects/1) de la organización `meekojs` (privado). Sustituyen al antiguo `IDEAS.md`, que provocaba conflictos entre ramas, worktrees y agentes: una incidencia se crea con una llamada a la API, sin commits.

| Dónde se corrige                                                                                        | Repositorio de la incidencia              |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `ui`, `editor`, `icon`, `i18n`, `ai`, `utils`, `eslint-plugin`, `prettier-plugin`, `vscode`, `devtools` | `meekojs/<nombre>`                        |
| El núcleo, `create-meeko`, las webs, la documentación, el despliegue y todo lo demás                    | `meekojs/meeko`                           |
| Un proyecto que usa Meeko                                                                               | El de ese proyecto, fuera de este tablero |

El tablero es uno solo y el campo Component dice de qué paquete es cada una. Hasta #1205 todas se abrían en `meekojs/meeko`: las cerradas antes siguen ahí, y las abiertas se transfirieron con `gh issue transfer`. GitHub lleva del número antiguo al nuevo, y `mf` también. Al transferir una incidencia, GitHub la saca del tablero: hay que añadirla otra vez y reponer sus campos.

Los agentes usan el skill `meeko-feedback`, que vive en `.claude/skills/meeko-feedback`, y su CLI (`scripts/meeko-feedback.ts`, abajo `mf`), que sólo necesita `gh` autenticado con los scopes `repo` y `project`. No depende del estado de este repositorio ni de que exista una copia local.

## Flujo

1. **Detección** en un proyecto que usa Meeko, o en este repositorio.
2. **Verificación**: es de Meeko y no de la configuración del proyecto; versión instalada; no está resuelto en una versión posterior.
3. **Deduplicación**: `mf search` y la huella que `mf report` guarda en el cuerpo.
4. **Incidencia**: `mf report` la crea en el repositorio de su `--component`, con sus etiquetas, y la añade al tablero en «Backlog».
5. **Implementación**: `mf claim`, rama `tipo/<n>-descripcion`, PR con `Closes #<n>`. Si la PR está en otro repositorio que la incidencia, la PR y los commits llevan el nombre completo: `Closes meekojs/ui#<n>` y `Refs meekojs/ui#<n>`. Un `#<n>` a secas apuntaría al repositorio de la PR; con el nombre completo, GitHub la enlaza y la cierra al fusionar la PR en la rama principal.
6. **Fusión**: la incidencia se cierra y pasa a «Done».
7. **Publicación**: tras publicar en npm, `mf release <versión>` la pasa a «Released». Sin paquete es la versión del núcleo; para otro paquete se indica cuál (`mf release @meekojs/ui 2.8.0`) y sólo pasan a «Released» las incidencias de su repositorio. `vscode` y `devtools` no salen en npm y se quedan en «Done».
8. **Actualización del proyecto**: `mf fixed-in <n>` dice en qué versión está disponible.

## Etiquetas

| Grupo     | Etiquetas                                                                           |
| --------- | ----------------------------------------------------------------------------------- |
| Tipo      | `bug`, `regression`, `feature`, `enhancement`, `performance`, `dx`, `documentation` |
| Prioridad | `priority:critical`, `priority:high`, `priority:medium`, `priority:low`             |
| Estado    | `needs-triage`, `needs-reproduction`, `duplicate`, `wontfix`, `invalid`, `question` |
| Otras     | `breaking-change`, `accessibility`, `good first issue`, `help wanted`               |

Son las mismas en todos los repositorios: se crean en `meekojs/meeko` y `mf project-setup` copia las que falten a los demás.

`needs-triage` se quita al revisar la incidencia y pasarla a «Ready».

## Tablero

| Estado      | Significado                                       | Quién lo pone                         |
| ----------- | ------------------------------------------------- | ------------------------------------- |
| Backlog     | Incidencia nueva, sin revisar.                    | Automático al entrar en el tablero.   |
| Ready       | Revisada, con prioridad y lista para implementar. | Quien hace el triaje.                 |
| In Progress | Hay una reserva vigente y trabajo en una rama.    | `mf claim`.                           |
| In Review   | PR abierta con las pruebas afectadas en verde.    | `mf set-status <n> "In Review"`.      |
| Done        | PR fusionada en `main`; solución verificada.      | Automático al cerrarse la incidencia. |
| Released    | La versión que la contiene está en npm.           | Sólo `mf release <versión>`.          |

Campos: **Priority**, **Component** y **Effort** (selección), **Target Version** y **Released Version** (texto). No hay campos para lo que GitHub ya da: responsable, etiquetas, hito, repositorio y PR enlazadas. Tampoco un campo de tipo: lo dan las etiquetas (`bug`, `feature`…), y GitHub reserva el nombre «Type».

`mf project-setup` crea el tablero, los estados y los campos; es idempotente.

### Vistas

La API de GitHub no permite crear ni configurar vistas. Se crean una vez a mano, en el tablero, con «New view»:

| Vista           | Disposición | Filtro                                       | Agrupar u ordenar                         |
| --------------- | ----------- | -------------------------------------------- | ----------------------------------------- |
| Board           | Board       | `is:issue`                                   | Columnas por Status                       |
| Backlog         | Table       | `status:Backlog,Ready`                       | Agrupar por Priority                      |
| Bugs            | Table       | `label:bug,regression -status:Released`      | Ordenar por Priority                      |
| Features        | Table       | `label:feature,enhancement -status:Released` | Ordenar por Priority                      |
| Roadmap         | Table       | `-status:Released has:target-version`        | Agrupar por Target Version                |
| Current Release | Board       | `target-version:<versión siguiente>`         | Columnas por Status                       |
| Released        | Table       | `status:Released`                            | Agrupar por Released Version, descendente |

La vista «Current Release» lleva la versión en el filtro: cámbiala al empezar cada versión.

### Automatizaciones

Son los flujos integrados del tablero (menú «⋯» → «Workflows»); tampoco se configuran por API:

- **Auto-add to project**: repositorio `meekojs/meeko`, filtro `is:issue`. Añade las incidencias nuevas del núcleo aunque no se creen con `mf`. En los demás repositorios, una incidencia abierta a mano entra en el tablero con `mf set-status <n> Backlog`.
- **Item added to project** → Status «Backlog».
- **Item closed** → Status «Done». **Item reopened** → Status «In Progress».
- **Pull request merged** → Status «Done».
- **Auto-archive items**: desactivado, para que «Released» conserve el historial.

No hay un flujo integrado para «Released» ni se usa GitHub Actions para ello: el `GITHUB_TOKEN` de un workflow no puede escribir en un Project de organización, y un token personal guardado como secreto sería un riesgo innecesario. `mf release` se ejecuta en local con la sesión de `gh`.

## Reservas entre agentes

Todos los agentes usan la misma cuenta de GitHub, así que ni el responsable ni el estado «In Progress» distinguen a uno de otro. `mf claim <n>` publica un comentario con un marcador y vuelve a leer los comentarios: gana la reserva vigente más antigua, según el orden que asigna GitHub. Quien pierde borra su comentario y sale con código 5. Una reserva caduca a las 24 horas o con `mf unclaim`.

## Duplicados

Buscar antes de crear no es atómico: dos agentes pueden no ver la incidencia del otro. `mf report` guarda en el cuerpo una huella determinista del título normalizado y el componente y, después de crear, vuelve a listar las incidencias con esa huella: si hay más de una, se queda la de número más bajo y las demás se cierran como duplicadas con un enlace a ella. Las parecidas sin la misma huella las decide quien reporta: `mf report` se detiene y las lista.

## Roadmap y página de seguimiento

El plan con fechas es [roadmap.md](roadmap.md) y cada punto es el número de una incidencia (`- #123`): el estado, el título y la prioridad salen de GitHub, no de un texto del archivo. `bun run tracking:data` genera la página de seguimiento (`scripts/tracking`) leyendo las incidencias con `gh` o de un JSON exportado (`--issues`), y distingue la incidencia abierta de la fusionada y de la publicada (su PR está en una etiqueta de versión). `bun run tracking:data --check` falla si el roadmap cita una incidencia que no existe.

## Privacidad

El repositorio es público. `mf report` y `mf comment` rechazan el texto que parezca contener un secreto y sustituyen las rutas personales. El proyecto de origen sólo se incluye si se pasa `--source`. Las vulnerabilidades van por el informe privado de [SECURITY.md](../SECURITY.md).
