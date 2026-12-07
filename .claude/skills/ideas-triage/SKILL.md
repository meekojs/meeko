---
name: ideas-triage
description: Triaje de IDEAS.md del repositorio de Meeko. Comprueba contra el código qué ideas ya están resueltas, fusiona las duplicadas, corrige las referencias caducadas, resuelve las de prioridad baja que son mecánicas y resume las que necesitan una decisión. Úsala cuando se pida revisar, limpiar o hacer el triaje de IDEAS.md, o desde una tarea programada. Con el argumento `--dry-run` sólo informa.
---

# Triaje de IDEAS.md

`IDEAS.md` sólo crece: cada tarea añade ideas y nadie las retira. Este triaje lo mantiene corto y fiable. Mandan `AGENTS.md` y `CLAUDE.md`: commits locales, sin `git push`, sin PR y sólo las pruebas afectadas, salvo que quien lanza el triaje diga otra cosa de forma explícita.

## Modos

- Sin argumentos: clasifica, limpia `IDEAS.md` y resuelve las ideas triviales.
- `--dry-run`: clasifica e informa. No edita archivos ni hace commits.

## 1. Preparar

1. Parte de `main` al día en un worktree propio (`.claude/worktrees/ideas-triage-<fecha>`, rama `chore/ideas-triage-<fecha>`). Si ya estás en un worktree limpio creado para esto, úsalo.
2. Si queda una rama `chore/ideas-triage-*` anterior sin fusionar, continúa en ella en vez de crear otra: actualízala con `main` y clasifica sólo lo que no tocó. El triaje puede ejecutarse a diario y no debe acumular ramas ni PR.
3. Si `IDEAS.md` no cambió desde el último triaje (`git log` de la rama anterior o de `main`) y no hay código nuevo que pueda haber resuelto ideas, termina con un informe de una línea, sin rama ni commits.
4. Lee `IDEAS.md` entero. Cada `###` es una idea; el `##` que la contiene da la fecha y el contexto.

## 2. Clasificar

Asigna a cada idea una sola categoría. Comprueba siempre contra el código actual, no contra lo que dice la entrada: abre los archivos que cita y, si no basta, mira `git log` desde la fecha de la idea.

| Categoría | Criterio | Acción |
| --- | --- | --- |
| Resuelta | El código, la documentación o el CHANGELOG ya hacen lo que pide. Necesita una prueba concreta: archivo y línea, o commit. | Borrar la entrada. |
| Resuelta en parte | Una parte ya existe y otra sigue faltando. | Reescribir la entrada para que pida sólo lo que falta, citando lo que ya hay. |
| Duplicada | Otra entrada pide lo mismo o es un caso particular de ella. | Fusionar en la más completa y conservar la fecha más antigua. |
| Caducada | Cita rutas, símbolos o versiones que ya no existen, pero el problema sigue. | Actualizar las referencias. Si el problema ya no aplica, tratarla como resuelta. |
| Trivial | Cumple todo lo de «Qué cuenta como trivial». | Resolverla (paso 4). |
| Necesita decisión | Hay una pregunta abierta: la entrada dice «falta decidir» o hay varias salidas razonables. | Dejarla y llevar la pregunta al informe. |
| Pendiente | Trabajo real ya definido (aunque añada API pública), que no es trivial. | Dejarla. Corregir la prioridad sólo si el código muestra que cambió. |

Ante la duda entre dos categorías, elige la que menos cambia: «Resuelta» sin prueba es «Pendiente»; «Trivial» con dudas es «Necesita decisión». Si no pudiste comprobar una idea (hace falta reproducir un fallo o compilar una app), queda «Pendiente» y el informe dice «no comprobada».

Con muchas ideas, reparte la comprobación en subagentes de sólo lectura (Haiku + low, uno por bloque `##`) que devuelvan por idea: categoría, prueba (archivo y línea o commit) y una frase. Revisa su veredicto antes de borrar nada.

### Qué cuenta como trivial

Todo a la vez:

- Prioridad baja, o media si es sólo documentación.
- Mecánica: errata, dato que falta en una tabla o en un documento, ejemplo incorrecto, JSDoc. La entrada ya dice qué hay que escribir.
- No cambia API pública, sintaxis, CLI, diagnósticos, versiones ni dependencias, y no toca `docs/roadmap.md`.
- Cabe en un commit pequeño (orientativo: hasta cinco archivos) y se comprueba con las pruebas afectadas o con `pnpm skill:check`.

Máximo cinco ideas triviales por ejecución, empezando por las más antiguas. El resto queda para la siguiente.

## 3. Limpiar IDEAS.md

Aplica las acciones de resueltas, resueltas en parte, duplicadas y caducadas. Borra los bloques `##` que queden vacíos y no cambies el formato de las entradas que no tocas. Un solo commit: `docs(ideas): retira las ideas resueltas y fusiona las duplicadas` (ajusta la descripción a lo que hiciste), con la prueba de cada retirada en el cuerpo del commit.

## 4. Resolver las triviales

Una por una, cada una en su commit:

1. Haz el cambio siguiendo `AGENTS.md`: si la referencia se genera, corrige el generador o el origen y regenera; si hay versión en inglés y en español, cambia las dos.
2. Ejecuta sólo lo afectado (`pnpm test:changed`, `pnpm skill:check` si tocaste el skill o la documentación que comprueba).
3. Borra la entrada de `IDEAS.md` en el mismo commit que la resuelve.
4. Si al hacerla resulta no ser trivial, descarta el cambio, déjala en `IDEAS.md` y pásala a «Necesita decisión» con lo que encontraste.

## 5. Informar

Cierra con un informe corto, en este orden:

1. Recuento: ideas antes y después, y cuántas por categoría.
2. Retiradas, con su prueba en una línea cada una.
3. Resueltas en esta ejecución, con su commit.
4. Decisiones pendientes: una línea por idea con la pregunta concreta y la opción recomendada, de mayor a menor prioridad.
5. Rama y worktree donde quedó el trabajo y qué falta para integrarlo.

En `--dry-run`, los puntos 2 y 3 son lo que se haría.

Si quien lanza el triaje autoriza el push (la tarea programada en la nube lo hace), sube la rama y mantén una única PR abierta: créala si no existe, con el informe como descripción, o actualiza la descripción de la que ya hay. No la fusiones ni actives la fusión automática.

## Límites

- No borres una idea porque parezca poco útil o antigua: sólo si está resuelta, duplicada o ya no aplica.
- No añadas ideas nuevas durante el triaje salvo las que salgan de fusionar. Si detectas algo nuevo, va al informe.
- `IDEAS.md` es público: sin nombres de clientes ni de proyectos internos, sin datos y sin secretos.
- No hagas `git push`, no abras PR y no toques `main` directamente salvo petición explícita de quien lanza el triaje.
