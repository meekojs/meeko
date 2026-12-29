---
name: meeko-feedback
description: Reporta errores, mejoras y propuestas de Meeko (`@meekojs/*`) como GitHub Issues del repositorio donde se corrigen (meekojs/ui, meekojs/editor…; el núcleo, en meekojs/meeko) y consulta su estado, la versión que las corrige y el tablero MeekoJS. Úsala desde cualquier proyecto cuando detectes un fallo, una limitación, una API incómoda o algo que le falta a Meeko, cuando quieras saber si un problema ya está reportado o resuelto, y dentro del repo de Meeko antes de empezar una tarea del backlog. Sustituye a IDEAS.md, nunca escribas ideas en un archivo del repo de Meeko.
---

# meeko-feedback

Cada incidencia vive en el repositorio donde se corrige y todas se planifican en el GitHub Project «MeekoJS»: las de `ui`, `editor`, `icon`, `i18n`, `ai`, `utils`, `eslint-plugin`, `prettier-plugin`, `vscode` y `devtools`, en `meekojs/<nombre>`; las demás, en `meekojs/meeko`. Lo que es de un proyecto y no de Meeko va en el repositorio de ese proyecto. Todo se hace con el CLI de este skill, que llama a `gh`: no hace falta el repo local de Meeko, ni commits, pulls o pushes.

```bash
node ~/.claude/skills/meeko-feedback/scripts/meeko-feedback.ts <orden> [opciones]
```

Abajo, `mf` es esa orden. `--json` da salida para máquinas. `mf doctor` comprueba `gh`, los scopes (`repo` para incidencias, `project` para el tablero), la versión instalada de Meeko y la última publicada.

## Qué incidencia es

El número se repite entre repositorios. En todas las órdenes, `<n>` es `12` (núcleo), `ui#12`, `meekojs/ui#12` o la URL. Un número antiguo del núcleo que se movió a su repositorio sigue sirviendo: el CLI lo encuentra y muestra el nuevo.

## Reglas

- Nunca edites el repo de Meeko desde otro proyecto: ni `IDEAS.md` ni ningún archivo de notas, ni su código, salvo que el usuario lo autorice expresamente.
- Las incidencias son públicas. No incluyas tokens, variables de entorno, datos o nombres de clientes, código propietario ni rutas personales. El nombre del proyecto de origen sólo va con `--source` y si el usuario lo autoriza. El CLI rechaza lo que parece un secreto (código 4): quita el dato, no lo esquives.
- Una vulnerabilidad nunca va en una incidencia: informe privado en https://github.com/meekojs/meeko/security/advisories/new. Díselo al usuario.
- Incidencias en español, como el resto del repo.
- No crees incidencias de prueba. Para ensayar, `--dry-run`.
- Reportar no interrumpe la tarea: resuélvelo en el proyecto de forma nativa y aislada si hace falta, reporta, da la URL al usuario y sigue.

## Reportar

1. **¿Es de Meeko?** Descarta la configuración del proyecto (`meeko.config.ts`, versiones mezcladas de `@meekojs/*`, caché) y comprueba la API en el skill `meeko`, no de memoria.
2. **Versión.** `mf doctor` da la instalada y la última. Si hay una posterior, mira su CHANGELOG y `mf search`: puede estar resuelto; entonces lo que toca es actualizar, no reportar.
3. **Reproducción mínima** cuando se pueda: el `.meeko` o fragmento más pequeño, sin código del proyecto.
4. **Busca**, abiertas y cerradas y en todos los repositorios de Meeko, por síntoma y por símbolo: `mf search "UIModal anidado"`.
5. **Si ya existe**, no crees otra. Añade sólo lo nuevo (otra versión afectada, otra reproducción): `mf comment <n> --body-file nota.md --key "<versión>-<síntoma>"`. Con la misma `--key` no se repite el comentario.
6. **Si no existe**, escribe el cuerpo en un archivo y repórtalo:

   ```bash
   mf report --type bug --component ui --priority medium \
     --title "\`UIModal\` anidado en \`useModal\` no cierra con Escape" \
     --body-file cuerpo.md
   ```

   `--component` decide el repositorio: elige dónde se corrige, no dónde se nota. Un fallo del compilador que se ve en `UIModal` es `compiler`.

   Tipos: `bug`, `regression`, `feature`, `enhancement`, `performance`, `dx`, `docs`. Prioridades: `critical`, `high`, `medium`, `low`. Componentes: `compiler`, `runtime`, `server`, `router`, `forms`, `auth`, `rpc`, `ui`, `editor`, `icon`, `i18n`, `ai`, `utils`, `cli`, `eslint-plugin`, `prettier-plugin`, `vscode`, `devtools`, `docs`, `skill`, `deploy`, `ci`, `dashboard`, `other`. La versión se detecta sola (`--version` la fija).
7. **Código 3** significa que hay incidencias parecidas: léelas. Si alguna es la misma, paso 5; si no, repite con `--force-new`.
8. Da al usuario la URL y si quedó en el tablero (`inProject`). Si falta el scope `project`, la incidencia se crea igual y el tablero la recoge con su flujo «Auto-add».

### Cuerpo

Sólo los apartados que tengan contenido; el CLI añade versión, componente, prioridad y origen.

```markdown
## Descripción
## Comportamiento actual
## Comportamiento esperado
## Pasos de reproducción
## Reproducción mínima
## Entorno
Runtime y versión, sistema operativo, navegador, adaptador.
## Evidencias
Código MEEK, salida de `meeko check`, traza.
## Impacto
## Posible solución
```

Para una funcionalidad o mejora: `## Qué falta`, `## Por qué`, `## Comportamiento esperado` (nombre, firma tipada y ejemplo de uso si es una utilidad o un componente) y `## Posible solución`.

## Consultar

| Quiero saber                                   | Orden                         |
| ---------------------------------------------- | ----------------------------- |
| Si algo ya está reportado                      | `mf search <términos>`        |
| Estado, PR, reserva y campos de una incidencia | `mf status <n>`               |
| En qué versión está corregida y si está en npm | `mf fixed-in <n>`             |
| Qué hay en el tablero                          | `mf board [--status "Ready"]` |

`fixed-in` distingue implementada (PR abierta), fusionada, publicada (etiqueta que contiene la fusión o, si es anterior a ella, todos los commits de la PR que nombran la incidencia) y disponible (esa versión está en npm). Las etiquetas y el paquete de npm son los del repositorio de la incidencia; en una del núcleo anterior al reparto, los de su componente. `vscode` y `devtools` no se publican en npm. Sólo «disponible» permite actualizar el proyecto y quitar el apaño local.

## Dentro de un repo de Meeko

Manda su `AGENTS.md`. Para una tarea del backlog:

1. `mf board --status Ready` o `mf search` para elegirla; `mf status <n>` para ver dependencias y si está reservada.
2. `mf claim <n> --branch <rama>` antes de tocar nada. Código 5: la tiene otro agente, elige otra. «In Progress» no es un bloqueo; la reserva sí.
3. Rama `tipo/<n>-descripcion`, `Refs #<n>` en los commits, `Closes #<n>` en la PR, prueba de regresión si es un error. Si la PR está en otro repositorio que la incidencia, con el nombre completo: `Closes meekojs/ui#<n>`.
4. `mf set-status <n> "In Review"` con la PR abierta y las pruebas en verde. «Done» lo pone el tablero al fusionar.
5. `mf unclaim <n>` si la dejas sin terminar.
6. Tras publicar una versión en npm: `mf release <versión>` para el núcleo o `mf release @meekojs/ui <versión>` para un paquete con repositorio propio (`--dry-run` primero). Es lo único que pone «Released».

`mf project-setup` crea o repara el tablero, sus estados y sus campos, lo enlaza a cada repositorio y copia a cada uno las etiquetas del núcleo que le falten. Las vistas y los flujos integrados se configuran a mano: `docs/issues-and-project.md` del repo.

## Códigos de salida

`0` correcto · `1` error · `2` uso incorrecto · `3` posibles duplicados · `4` bloqueado por seguridad o privacidad · `5` reservada por otro agente.
