---
title: load:lazy
group: syntax
since: 1.14.0
description: Loads a child component only in the browser, in a chunk of its own, when the parent mounts, when the browser is idle, when it enters the viewport or on the first interaction.
symbols:
  - "syntax:load-lazy"
related:
  - "syntax:component-tag"
  - "syntax:ref"
  - "@meekojs/meeko#ComponentRegistry"
  - docs/api.md#etiquetas-de-componente-appbutton-
source-hash: 4348efe76b31c623cbab4ec99adedcf64d69c2469a935a480d3b1b93ff3bf943
---

`load:lazy` on a component tag loads it **only in the browser and only when needed**. The compiler writes a direct `import()` of its module, so the build puts it in a chunk of its own: it does not enter the page's JavaScript nor go through the [`resolveComponent`](../components/componentregistry.md) registry. The server does not render it; it leaves its slot empty and the browser mounts it when the mode is met.

It is meant for what is heavy and not visible on arrival: a dialog, an editor, comments at the end of the page. Once mounted it is a child like any other: its props, events, models and snippets are checked by `meeko check` and react the same way.

## Usage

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

`CommentList` is autoimported from `app/components/`; its module is only downloaded when the comments section enters the viewport.

## Attributes

| Attribute                 | Type     | Default | Description                                                                                                                         |
| ------------------------- | -------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `load:lazy`               | no value | none    | Mounts the component as soon as the parent hydrates or mounts in the browser. Its module downloads then, in parallel with the rest. |
| `load:lazy="idle"`        | word     |         | When the browser is idle, with `requestIdleCallback`. In a browser without that API, 200 ms later.                                  |
| `load:lazy="visible"`     | word     |         | When the element that holds the slot enters the viewport, with `IntersectionObserver`. Without that API, when the parent mounts.    |
| `load:lazy="interaction"` | word     |         | On the first `pointerdown`, `focusin` or `keydown` inside the element that holds the slot: a click, a tap, focus or a key.          |

The value is a word, not an expression: it does not admit `{…}` and does not change at run time. The other attributes of the tag are the usual ones: static props, `bind:`, `bind`, `on:`, `model`, the snippets between the tags, `if:when` and `each:of`.

**The element that holds the slot** is the nearest HTML element around the tag in the document: the `<section class="comments">` of the example. `visible` observes it and `interaction` listens inside it, so it is best to wrap the component in an element of its own, with the size it will have.

## Result

In the server HTML, only the slot: the markers of an empty condition, with no element and no content.

```html
<section class="comments"><!--mi1--><!--/m--></section>
```

Hydration finds that same empty slot, so no mismatch is possible. When the mode is met, the browser loads the module, renders the component in the slot and hydrates it like a normal child. In the client build, the component and what only it uses go in its chunk, which the page loads with `import()`.

## Examples

### A dialog that does not delay the page

```html
<script lang="ts">
const open = signal(false);
</script>

<template>
  <button type="button" on:click="() => open.value = true">Nueva dirección</button>
  <AddressDialog load:lazy="idle" bind:open="open.value" on:close="() => open.value = false" />
</template>
```

The dialog downloads when the browser is idle, before the user asks for it. While it has not arrived, `open` may change: the dialog receives the current value when it mounts and later changes afterwards, in the same instance.

### Comments on scroll, without a layout shift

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

The slot is empty until the component arrives: the minimum height of the element that holds it keeps the page from jumping (CLS), and it is what `IntersectionObserver` sees entering the viewport. The `empty` snippet belongs to the child, as on any tag.

### An editor that loads on the first touch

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

A click, a tap, keyboard focus or a key inside `.composer` loads the editor. The event that triggers it is not replayed inside the editor: if it must take focus when it mounts, it should do so in its `onMounted`.

### One per row of a list

```html
<template>
  <li each:of="props.orders" each:as="order" each:key="order.id">
    {order.number}
    <OrderChart load:lazy="visible" bind:order="order" />
  </li>
</template>
```

Each row has its own slot and instance; the module downloads once and each chart mounts when its row enters the viewport.

## Common mistakes

### A value that is not a mode

```html bad
<AppDialog load:lazy="hover" />
```

`meeko check` gives `MEEK142: load:lazy no admite "hover": escribe load:lazy (al montar el padre), load:lazy="idle", load:lazy="visible" o load:lazy="interaction". El valor es una palabra, no una expresión`. The same with an expression, such as `load:lazy="{mode}"`, and with another `load:` directive, such as `load:eager` (`Directiva desconocida`).

```html good
<AppDialog load:lazy="interaction" />
```

### `load:lazy` on something that is not a project component

```html bad
<div load:lazy>…</div>
<component is="views[mode.value]" load:lazy />
<MeekoLink to="/" load:lazy>Inicio</MeekoLink>
```

Each gives `MEEK142`: `load:lazy sólo se usa en la etiqueta de un componente, como <AppDialog load:lazy />: <div> no es un componente`; on `<component is>`, that its component is chosen at run time and loads with `resolveComponent`; on `<MeekoLink>` and Meeko's other own tags, that they travel with the component that uses them.

```html good
<AppDialog load:lazy />
```

### `ref:` on a component that does not exist yet

```html bad
<AppDialog load:lazy ref:dialog />
```

`meeko check` gives `MEEK142: load:lazy no admite ref:, porque el componente no existe hasta que se carga en el navegador. Expón lo que necesites con un evento (on:ready) o quita load:lazy`. Let the child announce with an event when it is ready:

```html good
<AppDialog load:lazy on:ready="(api) => dialog.value = api" />
```

### A name that the script declares another way

```html bad
<script lang="ts">
import { AppDialog } from "./kit";
</script>
<template><AppDialog load:lazy /></template>
```

`meeko check` gives `MEEK142: load:lazy carga el módulo de <AppDialog> con import(), pero AppDialog es un valor del script, no el import de un componente: impórtalo con import * as AppDialog from "./AppDialog.meeko", o no lo declares para que se autoimporte`.

```html good
<script lang="ts">
import * as AppDialog from "./AppDialog.meeko";
</script>
<template><AppDialog load:lazy /></template>
```

## Notes

- **SSR and hydration.** The server never renders a component with `load:lazy`, nor runs its script: its content is not in the HTML, so do not use it for what a search engine must read or what must show without JavaScript. Hydration cannot mismatch, because the slot is empty on the server and in the browser.
- **No fallback content.** The slot stays empty until the component mounts. Reserve its space on the element that holds it (`min-height`, `aspect-ratio`) to avoid layout shifts, and put there what should show in the meantime.
- **A chunk of its own.** The `import()` moves the module to its own chunk only if nothing else imports it statically. The compiler itself removes an `import * as AppDialog` that only tags with `load:lazy` read, so the chunk is split just the same with `verbatimModuleSyntax` in `tsconfig.json`. If this component also uses its tag without `load:lazy`, or the script or a template expression reads its import, the import stays and its code travels with the component that uses it: it still mounts late, but saves no bytes.
- **Data.** A navigation does not wait for the data of a child with `load:lazy`. If it has a top-level `await useApi`, it requests it when it mounts, like a child that appears after its page.
- **Release.** If the parent unmounts before the component loads, the timer, the observer or the listeners are cancelled, and a module that arrives late mounts nothing. When it unmounts later, the child is released like any other.
- **Errors.** If the module cannot load (a new deployment, the network), the error goes to the nearest error handler, like that of a failing `onMounted`, and the slot stays empty.
- **Types.** `meeko check` and the editor check the tag as if it had no `load:lazy`: the same props, events, models and snippets, with errors in the same places.
- **Components loaded by name.** `load:lazy` works for a component that the compiler knows: an autoimport or an `import * as` of the script. For one chosen at run time by its name, use [`resolveComponent`](../components/componentregistry.md) with `<component is>`.
