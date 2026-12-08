# Cambios de ESLint para Meeko

## 1.16.0 — 2026-12-08

- Publicación coordinada con `@meekojs/meeko` 1.16.0, sin cambios funcionales en este paquete.

## 1.15.0 — 2026-12-04

- **Regla nueva `meeko/ui-color-tokens`, optativa.** Avisa en recetas `.ts` y plantillas `.meeko` de los nombres de color retirados del sistema contextual de UI (con autofix cuando la correspondencia es única), de los pasos de paleta usados para pintar y de los colores literales. Admite `allow`, `allowPatterns` y `checks`. Véase [su documentación](docs/rules/ui-color-tokens.md).

## 1.14.0 — 2026-11-29

- `attributes-order` trata `load:lazy` (Meeko 1.14) como un atributo sin expresión: lo reordena con `--fix` en vez de dejarlo sólo como sugerencia.

## 1.13.0 — 2026-11-29

- Publicación coordinada con `@meekojs/meeko` 1.13.0, sin cambios funcionales en este paquete.

## 1.12.0 — 2026-11-28

- Publicación coordinada con `@meekojs/meeko` 1.12.0, sin cambios funcionales en este paquete.

## 1.11.0 — 2026-11-25

- Publicación coordinada con `@meekojs/ui` 1.11.0, sin cambios funcionales en este paquete.

## 1.10.2 — 2026-11-24

- Publicación coordinada con `@meekojs/ui` y `@meekojs/icon` 1.10.2, sin cambios funcionales en este paquete.

## 1.10.1 — 2026-11-23

- Publicación coordinada con `@meekojs/meeko` 1.10.1, sin cambios funcionales en este paquete.

## 1.10.0 — 2026-11-23

- `meeko/rules-of-composables` ya no marca los composables posteriores a un `await useApi()` o `await useRpcQuery()` de nivel superior en un `.meeko`, el patrón que documenta el framework para cargar varios datos y usar el resultado. Los `await` de navegador y los de un composable propio siguen contando como suspensión.
- El parser evalúa la lista de `each:of` antes de declarar `each:as`, como el código fuente: `no-useless-assignment` ya no marca como inútil una constante leída sólo por un `each:of` que aparece después de un `&&`, `||` o ternario de la plantilla.

## 1.9.0 — 2026-11-05

- Publicación coordinada con `@meekojs/meeko` 1.9.0, sin cambios funcionales en este paquete.

## 1.8.0 — 2026-11-04

- Añade la regla optativa `meeko/prefer-ui-components`: avisa de `<button>`, `<input>` (salvo `type="hidden"`), `<textarea>`, `<select>`, `<dialog>` y `<table>` escritos a mano donde hay un componente de `@meekojs/ui`, y dice cuál. No se activa en `recommended` ni en `defineEslint`, porque usar UI no es obligatorio. `allow` lista las etiquetas que un proyecto admite.

- `defineEslint` ordena con Perfectionist en orden natural ascendente, con autofix y nivel `warn`. Sin la opción, sólo los imports: `sort-imports` y `sort-named-imports`, que emitirán `error` desde 2.0. `perfectionist: true` añade el resto de `recommended-natural` (exports, objetos, interfaces, tipos, enums, `switch`, `Set`, `Map` y demás) en `.js`, `.ts` y el `<script>` de un `.meeko`, salvo `sort-classes` y `sort-modules`, cuyo `--fix` produce `ReferenceError` y `NaN` en código válido; se pueden activar en `rules` y heredan el orden natural. `perfectionist: false` no registra el plugin. Con `true`, `--fix` reordena también donde el orden se observa (`Object.keys`, `Map`, el orden de un `each:of`): la [guía](https://meekojs.com/docs/eslint#revisa-el-diff-de---fix) lista esos casos.

- Añade la regla optativa `meeko/attributes-order`, con `ref:` y `each:*` al principio, atributos planos separados de los `bind:` y eventos al final antes del contenido. Incluye grupos configurables y orden alfabético. No se activa en la configuración recomendada.
- `meeko/attributes-order` ya no deja avisos sin salida con `bind="objeto"`: el autofix ordena también con spread, `class` y `style` si las expresiones que cambian de orden no tienen efectos (identificadores, lecturas como `signal.value`, literales, ternarios, operadores o funciones sin ejecutar), porque el orden no decide qué clave gana. Si una de ellas puede tenerlos (una llamada, `new`, `delete`, una asignación), `--fix` no la toca y el aviso ofrece una sugerencia para aplicarla con Quick Fix. Siguen sin corregirse las colisiones de un nombre y su variante `bind:`.
- Añade la regla optativa `meeko/html-self-closing`, al estilo de `vue/html-self-closing`: cierra con `/>` los elementos y componentes sin ningún nodo hijo (`<div></div>` pasa a `<div />` y `<AppButton></AppButton>`, a `<AppButton />`). Admite `'always'`, `'never'` o `'any'` por categoría (`html.normal`, `html.void`, `component`, `svg` y `math`; por defecto, todo `'always'`) e `ignoreWhitespace` (por defecto `false`) para tratar como vacío el contenido de sólo saltos de línea y sangría, que en Meeko es texto que se pinta. El autofix conserva los atributos y su formato, es idempotente y converge con `attributes-order`, `prefer-static-bindings` y Prettier. No se activa en `recommended` ni en `defineEslint` en `1.x`, para no generar diffs en proyectos existentes.
