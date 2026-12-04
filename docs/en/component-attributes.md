---
source-hash: b5f6d4fdd0a00a8a091e8723aca8cc31aebef6d67056e7571fc358edce92e99b
---

# Attributes and static props

## Attributes by tag

In a `<component is>` with tags, Meeko writes each attribute only while the current tag accepts it according to its HTML data, without ternaries: `bind:href`, `target` and `rel` only on `<a>`, `bind:type` and `disabled` only on `<button>`. Global attributes (`class`, `id`, `style`, `title`, `hidden`, `tabindex`, `role`, `lang`, `dir`, `aria-*`, `data-*`…) and `on:` events are always written; `aria-disabled` is global, so it is valid for a disabled link. `type` does not count as an attribute of `<a>` or `<area>`, where it is only a MIME type hint. Nothing changes on ordinary elements.

`meeko check` and the editor give error `MEEK112` on an attribute accepted by **none** of the possible tags (`bind:colspan` on `'a' | 'button'`): Meeko would never write it. Since `1.8`, with component names in `is`, the rule applies to all branches: `'MeekoLink'` is an `<a>` without `href`, and a component accepts its props (see [Component names in `is`](component-dynamic.md#component-names-in-is)). When `is` writes its tags as literals, the editor completes their attributes and indicates which tags each applies to, and the `component` hover shows the possible elements.

## Attribute values

Since `1.8`, Meeko knows the values the HTML standard allows for each attribute from its HTML data (generated from WHATWG, WAI-ARIA and `@mdn/browser-compat-data`): `<button>`'s `type` is `"submit" | "reset" | "button"`, `hidden` is `"" | "hidden" | "until-found"`, `<dialog>`'s `closedby` is `"any" | "closerequest" | "none"` and `aria-pressed` is `"true" | "false" | "mixed" | "undefined"`.

- **Types.** `AttributeValues<Tag, Name>` is the union of those values (`never` for a free-text, ID, hint or space-separated token attribute, such as `href`, `popovertarget`, `rel` or `class`). `AttributeValueOf<Tag, Name>` is that union plus any attribute value (`string`, `number`, `boolean`, `null`, `undefined`), so the editor suggests values without rejecting others; it is the type of each `ElementAttributes<Tag>` key, which retains its keys. Since `1.10`, `StrictAttributeValueOf<Tag, Name>` is the type by the attribute's semantics: only its values for a closed set (`"toggle" | "show" | "hide"` for `popovertargetaction`), `boolean`, `""` or its own name for a boolean attribute and, for the rest, the same as `AttributeValueOf`. In all of them, `null` and `undefined` leave the attribute out.
- **Warning `MEEK122`.** `meeko check`, `meeko build` and the editor warn when the value is a text literal not among the standard's values, compared case-insensitively as in HTML: `<button type="sumbit">`, `bind:type="'sumbit'"` or an expression whose type is a literal union. Since `1.10` each literal of the union is checked on its own and the message names the invalid ones: `"show" | "shwo" | null` for `popovertargetaction` warns about `"shwo"`, and `"show" | null` does not warn. It also warns about an empty ID or one with spaces in an attribute that names an element (`popovertarget=""`, `commandfor`, `interestfor`) and about a text other than `""` or the attribute's own name in a boolean attribute (`disabled="false"`). A `string` value, number, boolean or attribute without a closed value set never warns. This applies to HTML and SVG elements and `<component is>` with tags, with values from any of them; not custom elements. It is a warning: it does not fail `meeko check` or change generated code. In `2.0`, it becomes an error (see [Deprecated APIs](stability.md#deprecated-apis)).
- **Strict mode.** Since `1.10`, `check: { attributeValues: "strict" }` in `meeko.config.ts` makes `meeko check`, `meeko build` and the editor also report the error `MEEK122` when an attribute with a closed set of values receives a wide type, such as `string | null` in `bind:popovertargetaction`, instead of a union of its values (`StrictAttributeValueOf`). `null` and `undefined` remain valid, and an invalid literal is still a warning. The option is read without running the configuration, so it must be a literal; the default is `"warn"`. `checkSource` also takes `attributeValues`.
- **SVG.** Since `1.10`, the data include SVG elements, their attributes and their values (from `@mdn/browser-compat-data` and the SVG, Filter Effects and CSS Masking specifications), with their case: `viewBox`, `gradientUnits="userSpaceOnUse"`. Inside `<svg>`, the editor completes those attributes and values, and `ElementAttributes<"linearGradient">` types them; the four names HTML and SVG share (`a`, `script`, `style`, `title`) take the `svg:` prefix (`ElementAttributes<"svg:a">`). An SVG element still accepts any other attribute name, and the values of a presentation attribute (`fill`, `stroke-linecap`) are suggestions, since it also takes any CSS value.
- **`hidden`.** No longer just boolean: `hidden="until-found"` and `bind:hidden="'until-found'"` write `hidden="until-found"`, hiding content until page search finds it. `bind:hidden` with `true` writes `hidden=""` and with `false`, `null`, `undefined`, `0` or `""` removes it, as before; only nonempty text changes: previously it wrote `hidden=""`.
- **Booleans.** Standard boolean attributes (`disabled`, `open`, `inert`, `itemscope`…) are written empty with a truthy value and removed with a falsy one, in SSR and the browser. Since `1.8`, the list comes from the same HTML data; additions since `1.7` are `alpha`, `headingreset`, `itemscope`, `scoped`, `seamless`, `typemustmatch` and `<template>`'s `shadowroot*`: with `bind:` and text, they now write the empty attribute instead of the text.
- **URLs.** Since `1.9`, in attributes that carry a URL (`href`, `xlink:href`, `src`, `action`, `formaction`, `poster`, `cite`, `background`, `data`, `ping`, `manifest`, `codebase`, `longdesc`, `classid`, `archive`, `profile`, `icon`, `lowsrc` and `dynsrc`), a dynamic value (`bind:`, `bind="obj"` or `<component is>`) with the `javascript:`, `vbscript:` or `data:` scheme is written as `about:invalid#meeko-unsafe-url`, in SSR, hydration and updates, and outside production the console warns once per attribute and scheme. The scheme is read as the browser reads it: case-insensitively, without leading spaces and control characters and without tabs or line breaks. `data:image/*` is still allowed in `src` and `poster`; `mailto:`, `tel:`, `blob:`, `https:`, relative paths, `#…` and `?…` do not change. The same applies to the URL of a dynamic `content` shaped like `<meta http-equiv="refresh">` (`0;url=…`). Since `1.10`, the same applies to the dynamic values of an SVG animation (`to`, `from`, `by` and each item of `values`, separated by `;`), which with `<animate attributeName="href">` or `<set attributeName="href">` change the URL of a link; as in `src`, they accept `data:image/*`. A static template attribute (`href="javascript:void 0"`) is written as is; to run code on click, use `on:click`, and to download generated data, a `blob:` URL from `URL.createObjectURL`.

```html
<script lang="ts">
	import type { AttributeValues } from '@meekojs/meeko'
	const props = defineProps<{ kind?: AttributeValues<'button', 'type'> }>()
</script>
<template>
	<button bind:type="props.kind ?? 'button'">Send</button>
	<details hidden="until-found">…</details>
</template>
```

## `class` and `style` alongside `bind:class` and `bind:style`

Since `1.8`, an element can carry both static `class` and `bind:class`, or `style` and `bind:style`, and Meeko writes a single attribute with both, identically in SSR, hydration and updates. Dynamic classes follow static ones, and dynamic `style` declarations follow static ones, so they win. If the dynamic value is `undefined`, `null`, `false` or an empty string, the static text remains as is. This also applies to a `<component is>` that can only be a tag; on a component, `class` and `bind:class` pass the same prop (`MEEK090`).

Since `1.10`, `bind:class` accepts the values of `clsx`: a text or a number, a `{ class: condition }` object that applies each key whose condition is true, and arrays, also nested, of any of them. Classes are joined with spaces in their order, without removing duplicates; `null`, `undefined`, `true`, `false` and empty texts are omitted. It works on HTML and SVG elements, on `<MeekoLink>`, on `<component is>` with tags and on the `class` key of `bind="obj"`, the same in SSR, on hydration and on update: if a signal the object reads changes, only the attribute is rewritten. `ClassValue`, exported by `@meekojs/meeko`, types that value; `meeko check` and the editor reject a function, a symbol or a signal without `.value` in the expression (`TS2345`). In a component, `class` is a prop: declare it as `class?: ClassValue` and pass it to its element with `bind:class`. Up to `1.9`, an object or an array was written as `class="[object Object]"` or with commas, and `true` as `class="true"`. Meeko does not merge conflicting utility classes (`p-2` and `p-4`): it writes them all.

`bind:style` also accepts an object. Keys may use camelCase (`backgroundColor`), kebab-case (`font-size`) or CSS custom-property syntax (`--accent`); `false`, `null` and `undefined` values are omitted, and numbers are written without adding units. `StyleValue`, exported by `@meekojs/meeko`, types an object stored or passed between components.

```html
<article
	class="card"
	bind:class="{ 'is-open': open.value }"
	bind:style="{ backgroundColor: open.value ? 'white' : undefined, '--space': 8 }"
>
	...
</article>
```

Since `1.15`, SSR still writes `style` as one attribute and hydration compares it as text, but afterwards Meeko applies `bind:style`, and the `style` key of `bind="obj"`, property by property through CSSOM, as Vue does: on each change it compares the previous declarations with the new ones, removes the ones that disappear with `removeProperty` and writes the ones that change with `setProperty`, keeping their `!important`. A property that other code writes on the same element (`element.style.setProperty('--offset', '8px')`) survives a change of the value unless the expression writes that same property; when no inline declaration is left, the attribute goes away. Under a strict CSP (`style-src` without `'unsafe-inline'`), the browser keeps the SSR attribute without applying it: on hydration, if the element has no declarations, Meeko applies those of the value through CSSOM, which the CSP does not block, so dynamic styles work as soon as the page hydrates. Static declarations written beside `bind:style` are part of the same value and are applied too; a static `style` without `bind:style` stays blocked. Up to `1.14`, each change rewrote the whole attribute: it erased the properties written through CSSOM and a strict CSP blocked it.

Before `1.8`, SSR wrote `class` twice (`class="card" class="is-open"`): the browser kept the first and hydration failed with a mismatch.

## Bulk attributes with `bind`

Since `1.5`, `bind="obj"` writes an object's keys as attributes of an element, of `<component is>` or, on a component tag, as its props:

```html
<script lang="ts">
	import { computed } from '@meekojs/meeko'
	import type { ElementAttributes } from '@meekojs/meeko'
	const props = defineProps<{ busy: boolean; id: string }>()
	const attrs = computed((): ElementAttributes<'section'> => ({ id: props.id, 'aria-busy': props.busy, hidden: false }))
</script>
<template>
	<section
		class="panel"
		bind="attrs.value"
	>
		...
	</section>
</template>
```

- **Types.** The object is checked against the tag's attributes (or those of any `<component is>` tag), or the component's props: a key that is not one produces `MEEK113`. If `is` can be both, a key that either of them accepts is valid. `ElementAttributes<Tag>` types the object. On a custom element (`<x-card bind="...">`), `bind` remains an HTML attribute, like `html` and `model`.
- **A list with one component per row.** If `is` and `bind` read the same object (`is="option.component" bind="option.props"`), each entry is checked against its own component, and wrong props produce `MEEK113` on `bind`. With other expressions, TypeScript cannot relate them and the object must be valid for every possible component. See [the `<component is>` list](reference/components/component-tag.md#a-list-with-one-component-per-row).
- **Values.** Keys with `undefined`, `null` or `false` are not written, as with `bind:x`; `true` writes the empty attribute. On a component, an `undefined` key is an absent prop.
- **Order.** An explicit `bind:x` or static attribute wins over the same object key. `class` and `style` are **combined** in any order, including `class`, `bind:class` and `bind` together: explicit and object classes are joined, and the object's `style` declarations precede explicit ones, which win. On a component they are not combined: the explicit prop wins.
- **The same attribute as text and with `bind:`.** Except for `class` and `style`, `id="a" bind:id="b"` produces the `MEEK133` warning: only `bind:id` applies, in any order, and the text is ignored. Keep one of the two.
- **No handlers.** A key starting with `on` is a type error (`MEEK113`) and a runtime `TypeError`: event handlers are not created from data; use `on:evento`. `data-meeko*` keys, reserved for Meeko, are not allowed either. As in HTML, names are compared case-insensitively: `Data-Meeko` is also rejected, and an `ID` key alongside `bind:id` does not write a second `id`. Since `1.9`, neither are `srcdoc` or `http-equiv`, which throw `TypeError` at runtime (`MEEK113`): a document or a header are not created from data; if you need them, write them with `bind:srcdoc` or `http-equiv`. Since `1.10`, `meeko check` and the editor warn with `MEEK107` when the value of `bind:srcdoc` on an `<iframe>` is a `string` without the `TrustedHtml` brand, as with `html`: build it yourself or sanitize it and brand it with `trustHtml(…)`, and if it is not trusted, use `sandbox` without `allow-scripts` or `allow-same-origin`. `formaction` does pass, with its URL checked like that of `action`.
- **Reactive.** If the object changes, Meeko writes the new attributes and removes those no longer present; a component receives new props in place. `bind=""` or valueless `bind` produces `MEEK113`, as does using it on `<template>`.

## Static props

Since `1.1`, an unprefixed attribute on a component tag or `<component is>` passes a static prop, as on an HTML element:

```html
<AppButton
	variant="primary"
	disabled
	bind:label="title.value"
/>
```

- **Value.** Attribute text arrives as a text literal (`"primary"`, with its literal type) and a valueless attribute arrives as `true`. Both are type-checked against child props, like `bind:`: `variant="tertiary"` against `variant: "primary" | "secondary"` is an error on the attribute.
- **Reserved names.** `is`, `ref` and `html` are not static props, nor is `bind`, which passes bulk props since `1.5` (see [Bulk attributes with `bind`](#bulk-attributes-with-bind)), nor hyphenated names other than `aria-*` and `data-*` (`x-label`) or names containing `:` without being a directive (`bind:`, `on:`, `model:`, `ref:`, `if:when`, `each:*`): all produce `MEEK032`. To pass a prop named `ref`, use `bind:ref`.
- **`aria-*` and `data-*`.** Since `1.8`, `aria-label="Cerrar"`, `data-state="open"` and their `bind:aria-busy="saving.value"` and `bind:data-count="n"` forms pass a prop with that name, on component tags and `<component is>` with a component; previously they produced `MEEK032`. The child declares them like any prop, for example with `defineProps<Props & ElementAttributes<'button'>>()`, and writes them on its element with `bind` (see [A button that is a route, link or button](component-dynamic.md#a-button-that-is-a-route-link-or-button)); if not declared, `meeko check` produces `TS2353` on the attribute. They are lowercase, as in HTML (`Aria-Label` produces `MEEK032`), and `data-meeko*` is reserved. On a `<component is>` that can be a tag or component, they remain tag attributes (see [HTML tags in `<component is>`](component-dynamic.md#html-tags-in-component-is)).
- **Conflicts.** The same prop as static text and with `bind:` or `on:` (`variant="primary" bind:variant="x"`) produces `MEEK090`. `on:save` alongside `bind:onSave` remains `MEEK048`.
