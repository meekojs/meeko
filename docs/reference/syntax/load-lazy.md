---
title: load:lazy
group: syntax
since: 1.14.0
description: Carga un componente hijo sólo en el navegador, en un chunk propio, al montarse el padre, cuando el navegador queda libre, cuando entra en la ventana o con la primera interacción.
symbols:
  - "syntax:load-lazy"
related:
  - "syntax:component-tag"
  - "syntax:ref"
  - "@meekojs/meeko#ComponentRegistry"
  - docs/api.md#etiquetas-de-componente-appbutton-
---

`load:lazy` en la etiqueta de un componente lo carga **sólo en el navegador y cuando hace falta**. El compilador escribe un `import()` directo de su módulo, así que el build lo deja en un chunk propio: no entra en el JavaScript de la página ni pasa por el registro de [`resolveComponent`](../components/componentregistry.md). El servidor no lo renderiza; deja su hueco vacío y el navegador lo monta cuando se cumple el modo.

Sirve para lo que pesa y no se ve al llegar: un diálogo, un editor, unos comentarios al final de la página. Una vez montado es un hijo como cualquier otro: sus props, eventos, modelos y snippets se comprueban con `meeko check` y reaccionan igual.

## Uso

```html
<!-- app/pages/posts/[id].meeko -->
<script lang="ts">
const props = defineProps<{ params: { id: string } }>();
</script>

<template>
  <article>
    <h1>Entrada {props.params.id}</h1>
    <section class="comments">
      <CommentList load:lazy="visible" bind:postId="props.params.id" />
    </section>
  </article>
</template>
```

`CommentList` se autoimporta desde `app/components/`; su módulo sólo se descarga cuando la sección de comentarios entra en la ventana.

## Atributos

| Atributo                  | Tipo      | Por defecto | Descripción                                                                                                                             |
| ------------------------- | --------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `load:lazy`               | sin valor | ninguno     | Monta el componente en cuanto el padre se hidrata o se monta en el navegador. Su módulo se descarga entonces, en paralelo con el resto. |
| `load:lazy="idle"`        | palabra   |             | Cuando el navegador queda libre, con `requestIdleCallback`. En un navegador sin esa API, 200 ms después.                                |
| `load:lazy="visible"`     | palabra   |             | Cuando el elemento que contiene el hueco entra en la ventana, con `IntersectionObserver`. Sin esa API, al montarse el padre.            |
| `load:lazy="interaction"` | palabra   |             | Con el primer `pointerdown`, `focusin` o `keydown` dentro del elemento que contiene el hueco: un clic, un toque, el foco o una tecla.   |

El valor es una palabra, no una expresión: no admite `{…}` ni cambia en ejecución. El resto de atributos de la etiqueta son los de siempre: props estáticas, `bind:`, `bind`, `on:`, `model`, los snippets entre las etiquetas, `if:when` y `each:of`.

**El elemento que contiene el hueco** es el elemento HTML más cercano que rodea la etiqueta en el documento: la `<section class="comments">` del ejemplo. `visible` lo observa a él e `interaction` escucha dentro de él, así que conviene envolver el componente en un elemento propio, del tamaño que tendrá.

## Resultado

En el HTML del servidor, sólo el hueco: los marcadores de una condición vacía, sin elemento ni contenido.

```html
<section class="comments"><!--mi1--><!--/m--></section>
```

La hidratación encuentra ese mismo hueco vacío, así que no hay desajuste posible. Cuando se cumple el modo, el navegador carga el módulo, renderiza el componente en el hueco y lo hidrata como a un hijo normal. En el build de cliente, el componente y lo que sólo él usa van en su chunk, que la página carga con `import()`.

## Ejemplos

### Un diálogo que no retrasa la página

```html
<script lang="ts">
const open = signal(false);
</script>

<template>
  <button type="button" on:click="() => open.value = true">Nueva dirección</button>
  <AddressDialog load:lazy="idle" bind:open="open.value" on:close="() => open.value = false" />
</template>
```

El diálogo se descarga cuando el navegador queda libre, antes de que el usuario lo pida. Mientras no ha llegado, `open` puede cambiar: el diálogo recibe el valor del momento al montarse y los cambios siguientes después, en la misma instancia.

### Comentarios al hacer scroll, sin salto de altura

```html
<template>
  <section class="comments">
    <CommentList load:lazy="visible" bind:postId="props.postId">
      <snippet name="empty"><p>Todavía no hay comentarios.</p></snippet>
    </CommentList>
  </section>
</template>

<style scoped>
.comments {
  min-height: 24rem;
}
</style>
```

El hueco está vacío hasta que el componente llega: la altura mínima del elemento que lo contiene evita que la página salte (CLS) y es lo que `IntersectionObserver` ve entrar en la ventana. El snippet `empty` es del hijo, como en cualquier etiqueta.

### Un editor que se carga al primer toque

```html
<script lang="ts">
const text = signal("");
</script>

<template>
  <div class="composer">
    <p class="hint">Escribe tu respuesta</p>
    <RichEditor load:lazy="interaction" model="text" />
  </div>
</template>
```

Un clic, un toque, el foco con el teclado o una tecla dentro de `.composer` cargan el editor. El evento que lo dispara no se repite dentro del editor: si debe tomar el foco al montarse, que lo haga en su `onMounted`.

### Una fila por elemento de una lista

```html
<template>
  <li each:of="props.orders" each:as="order" each:key="order.id">
    {order.number}
    <OrderChart load:lazy="visible" bind:order="order" />
  </li>
</template>
```

Cada fila tiene su hueco y su instancia; el módulo se descarga una sola vez y cada gráfico se monta cuando su fila entra en la ventana.

## Errores comunes

### Un valor que no es un modo

```html bad
<AppDialog load:lazy="hover" />
```

`meeko check` da `MEEK142: load:lazy no admite "hover": escribe load:lazy (al montar el padre), load:lazy="idle", load:lazy="visible" o load:lazy="interaction". El valor es una palabra, no una expresión`. Lo mismo con una expresión, como `load:lazy="{mode}"`, y con otra directiva `load:`, como `load:eager` (`Directiva desconocida`).

```html good
<AppDialog load:lazy="interaction" />
```

### `load:lazy` en algo que no es un componente del proyecto

```html bad
<div load:lazy>…</div>
<component is="views[mode.value]" load:lazy />
<MeekoLink to="/" load:lazy>Inicio</MeekoLink>
```

Cada uno da `MEEK142`: `load:lazy sólo se usa en la etiqueta de un componente, como <AppDialog load:lazy />: <div> no es un componente`; en `<component is>`, que su componente se elige en ejecución y se carga con `resolveComponent`; en `<MeekoLink>` y las demás etiquetas propias de Meeko, que viajan con el componente que las usa.

```html good
<AppDialog load:lazy />
```

### `ref:` en un componente que todavía no existe

```html bad
<AppDialog load:lazy ref:dialog />
```

`meeko check` da `MEEK142: load:lazy no admite ref:, porque el componente no existe hasta que se carga en el navegador. Expón lo que necesites con un evento (on:ready) o quita load:lazy`. Que el hijo avise con un evento cuando esté listo:

```html good
<AppDialog load:lazy on:ready="(api) => dialog.value = api" />
```

### Un nombre que el script declara de otra forma

```html bad
<script lang="ts">
import { AppDialog } from "./kit";
</script>
<template><AppDialog load:lazy /></template>
```

`meeko check` da `MEEK142: load:lazy carga el módulo de <AppDialog> con import(), pero AppDialog es un valor del script, no el import de un componente: impórtalo con import * as AppDialog from "./AppDialog.meeko", o no lo declares para que se autoimporte`.

```html good
<script lang="ts">
import * as AppDialog from "./AppDialog.meeko";
</script>
<template><AppDialog load:lazy /></template>
```

## Notas

- **SSR e hidratación.** El servidor nunca renderiza un componente con `load:lazy`, ni ejecuta su script: su contenido no está en el HTML, así que no lo uses para lo que deba leer un buscador o verse sin JavaScript. La hidratación no puede desajustarse, porque el hueco está vacío en el servidor y en el navegador.
- **Sin contenido de reserva.** El hueco queda vacío hasta que el componente se monta. Reserva su sitio en el elemento que lo contiene (`min-height`, `aspect-ratio`) para evitar saltos de altura, y pon ahí lo que deba verse mientras tanto.
- **Chunk propio.** El `import()` lleva el módulo a su chunk sólo si nada más lo importa de forma estática. Un `import * as AppDialog` que sólo leen etiquetas con `load:lazy` lo quita el propio compilador, así que el chunk sale igual con `verbatimModuleSyntax` en el `tsconfig.json`. Si el mismo componente usa también su etiqueta sin `load:lazy` en este componente, o el script o una expresión de la plantilla leen su import, el import se queda y su código viaja con el componente que lo usa: sigue montándose tarde, pero no ahorra bytes.
- **Datos.** Una navegación no espera los datos de un hijo con `load:lazy`. Si tiene un `await useApi` en el nivel superior, los pide al montarse, como un hijo que aparece después de su página.
- **Liberación.** Si el padre se desmonta antes de que el componente se cargue, se cancelan el temporizador, el observador o las escuchas, y un módulo que llegue tarde no monta nada. Al desmontarse después, el hijo se libera como cualquier otro.
- **Errores.** Si el módulo no se puede cargar (un despliegue nuevo, la red), el error va al manejador de errores más cercano, como el de un `onMounted` que falla, y el hueco sigue vacío.
- **Tipos.** `meeko check` y el editor comprueban la etiqueta como si no llevara `load:lazy`: las mismas props, eventos, modelos y snippets, con los errores en los mismos sitios.
- **Componentes cargados por nombre.** `load:lazy` vale para un componente que el compilador conoce: un autoimport o un `import * as` del script. Para uno que se elige en ejecución por su nombre, usa [`resolveComponent`](../components/componentregistry.md) con `<component is>`.
