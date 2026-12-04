---
source-hash: a48ba340c22dfeaa7a16364c5cdcf9a2675b84ee0e8ce61c52ab6c93e25fcb17
---

# Layouts

A layout keeps shared structure alive while the page changes. It renders its content with `<MeekoOutlet />`. For navigation examples, see [Navigation](routing-navigation.md).

## Named layouts

Create `app/layouts/dashboard.meeko` and select it with `definePage({ layout: 'dashboard' })`. Without that option, the inherited layout or `default` is used. `layout: false` removes the named layout; `app/app.meeko` and folder `+layout.meeko` files remain.

The order is `app/app.meeko` → named layout → nested `+layout.meeko` → page. Shared layouts keep their state during navigation. [See naming, precedence and diagnostics](routing-layouts-reference.md#named-layouts).

### The layout declares its pages: `defineLayout`

Since `1.15`, to apply a layout to many pages, declare them in the layout itself, without touching each page:

```html
<!-- app/layouts/dashboard.meeko -->
<script lang="ts">
	defineLayout({ pages: ['(dashboard)/**', 'settings/**', '!settings/public'] })
</script>
<template>
	<aside>…</aside>
	<MeekoOutlet />
</template>
```

Each pattern is matched against the page's path inside `app/pages`, without `.meeko`; `**` spans subfolders and `!` excludes. The page and its `+group.ts` files can choose another layout. [See patterns, precedence and errors](routing-layouts-reference.md#the-layout-declares-its-pages-definelayout).

### Per-folder options: `+group.ts`

A group also applies a layout to its pages without adding a URL segment. Use it when the folder also needs `layoutProps` or `middleware`:

```ts
// app/pages/(dashboard)/+group.ts
export default defineGroup({ layout: 'dashboard' })
```

The page can choose another layout. [See inheritance and migration](routing-layouts-reference.md#per-folder-options-groupts).

### Layouts from layers and modules

Layers and modules can also provide named layouts. When names collide, Meeko applies a defined precedence. [See the full order](routing-layouts-reference.md#layouts-from-layers-and-modules).

## Layout props from the page

Declare layout props with `defineProps` and pass them through `definePage({ layoutProps })`; Meeko checks their types. A layout that stays mounted can update its props with `useLayout().set(...)`. [See examples and lifecycle](routing-layouts-reference.md#layout-props-from-the-page).
